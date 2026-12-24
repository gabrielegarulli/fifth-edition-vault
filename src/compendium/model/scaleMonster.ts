// Pure on-the-fly monster Challenge Rating scaler over `StatblockFence` (MYDND-301).
//
// Scales HP & hit dice (+ CON), AC, attack bonuses & save DCs (+ STR/DEX/casting
// stat), damage dice & averages, saves, skills, passive Perception, initiative,
// XP and proficiency bonus following the 5e CR progression table and 5e.tools'
// scaling pipeline. Never mutates the input fence and never throws on unusual
// stat blocks (non-numeric AC/HP or malformed dice degrade gracefully).

import { abilityMod, fmtMod } from '@vault/derive/dnd5e.js'

import { initiativePassiveShift } from './monsterInitiative'
import type { StatblockFence } from './monsters'
import {
  ABILITY_INDEX,
  CR_DAMAGE_MOD_RANGES,
  CR_DPR_RANGES,
  CR_HP_RANGES,
  SKILL_TO_ABILITY,
  crToIdealAc,
  crToIdealAtk,
  crToIdealDc,
  crToPb,
  crToString,
  crToXp,
  isScalableCr,
  type AbilityKey,
} from './scaleMonsterTables'
import {
  calcNewAbility,
  detectCastingAbility,
  diceExprAverage,
  formatDiceExpr,
  getAbilBeingScaled,
  getEnchantmentBonus,
  interpAndTranslate,
  parsePlainInt,
  parseSignedInt,
  parseSimpleDice,
  pickMostFrequent,
  rangeMean,
  scaleDprVal,
  scaledToRatio,
  solveDamageDice,
  solveHpDice,
} from './scaleMonsterMath'

export interface ScaledStatblock {
  fence: StatblockFence
  cr: number
  xp: number
  pb: number
  scaled: boolean
}

interface StatblockEntry {
  name?: string
  desc?: string
  [k: string]: unknown
}

const ENTRY_LIST_KEYS = ['traits', 'actions', 'bonus_actions', 'reactions', 'legendary_actions', 'mythic_actions'] as const
type EntryListKey = (typeof ENTRY_LIST_KEYS)[number]

const DAMAGE_TYPE_WORDS =
  '(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)'

// 2024 (`*Melee Attack Roll:* +4`) and 2014 (`*Melee Weapon Attack:* +10 to hit`).
const RE_ATTACK_LINE = /(\*[A-Za-z ]*Attack(?: Roll)?:\*\s*)([+-]\s*\d+)/g
// Spell attacks inside parenthetical headers: `(+8 to hit, spell save DC 16)`.
const RE_SPELL_ATTACK = /(\([^()]*?)([+-]\s*\d+)(\s+to\s+hit\b)/gi
// Any save DC: `*Wisdom Saving Throw:* DC 15`, `(escape DC 14)`, `(spell save DC 13)`.
const RE_DC = /\b(DC\s+)(\d+)\b/g
// Flat damage without dice parens: `*Hit:* 1 Slashing damage`.
const RE_FLAT_DAMAGE = new RegExp(
  `(\\*(?:Hit|Hit or Miss|Miss):\\*\\s*)(\\d+)(\\s+(?:magic(?:al)?\\s+)?${DAMAGE_TYPE_WORDS}(?:\\s+or\\s+${DAMAGE_TYPE_WORDS})?\\s+damage\\b)`,
  'gi',
)
// Parenthesized damage dice with leading average, allowing soft newlines in prose.
const RE_DICE_DAMAGE =
  /(\d+)(\s*\(\s*)(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?)(\s*\))(\s*(?:magic(?:al)?\s+)?(?:[a-z]+(?:\r?\n[a-z]+)?(?:\s+or\s+[a-z]+)?\s+)?damage\b)/gi

function cloneEntryLists(fence: StatblockFence): Record<EntryListKey, StatblockEntry[] | undefined> {
  const out = {} as Record<EntryListKey, StatblockEntry[] | undefined>
  for (const key of ENTRY_LIST_KEYS) {
    const raw = fence[key]
    if (Array.isArray(raw)) {
      out[key] = raw.map(item =>
        item && typeof item === 'object' ? { ...(item as StatblockEntry) } : (item as StatblockEntry),
      )
    }
  }
  return out
}

function cloneBonusList(list: Array<Record<string, number>> | undefined): Array<Record<string, number>> | undefined {
  if (!Array.isArray(list)) return undefined
  return list.map(entry => (entry && typeof entry === 'object' ? { ...entry } : entry))
}

/**
 * Scale a monster's `statblock` fence from `crIn` to `crOut`.
 *
 * Returns the original fence untouched (`scaled: false`) when `crIn === crOut`
 * or either CR is outside the 34 standard values (`0`–`30`).
 */
export function scaleStatblock(
  fence: StatblockFence,
  crIn: number,
  crOut: number,
): ScaledStatblock {
  if (!isScalableCr(crIn) || !isScalableCr(crOut) || crIn === crOut) {
    return {
      fence,
      cr: crIn,
      xp: crToXp(crIn) ?? 0,
      pb: crToPb(crIn),
      scaled: false,
    }
  }

  const pbIn = crToPb(crIn)
  const pbOut = crToPb(crOut)
  const pbDelta = pbOut - pbIn

  const origStats =
    Array.isArray(fence.stats) && fence.stats.length === 6 && fence.stats.every(n => typeof n === 'number')
      ? [...fence.stats]
      : null
  const stats = origStats ? [...origStats] : null
  const modifiedAbilities = new Set<AbilityKey>()
  const tempMods: Partial<Record<'str' | 'dex', number>> = {}
  const candidateMods: Record<'str' | 'dex', number[]> = { str: [], dex: [] }

  const saves = cloneBonusList(fence.saves)
  const skillsaves = cloneBonusList(fence.skillsaves)
  const lists = cloneEntryLists(fence)
  let passive = typeof fence.passive === 'number' ? fence.passive : fence.passive

  // Detect 2024 initiative proficiency (0×, 1×, or 2× PB) before mutating stats.
  const origInitMod = parseSignedInt(fence.initiative)
  let initPbMult = 0
  let initFlatBonus = 0
  if (origInitMod !== null && origStats) {
    const extra = origInitMod - abilityMod(origStats[1])
    if (extra === pbIn * 2) initPbMult = 2
    else if (extra === pbIn) initPbMult = 1
    initFlatBonus = extra - initPbMult * pbIn
  }

  const forEachEntry = (fn: (entry: StatblockEntry, listKey: EntryListKey, idx: number) => void): void => {
    for (const key of ENTRY_LIST_KEYS) {
      const arr = lists[key]
      if (!arr) continue
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] && typeof arr[i].desc === 'string') fn(arr[i], key, i)
      }
    }
  }

  // 1. Apply PB delta to saves, skills, passive Perception, attacks, and DCs.
  if (pbDelta !== 0) {
    if (saves && origStats) {
      for (const entry of saves) {
        for (const [k, bonus] of Object.entries(entry)) {
          if (typeof bonus !== 'number') continue
          const idx = ABILITY_INDEX[k.toLowerCase()]
          if (idx == null) continue
          const fromAbil = abilityMod(origStats[idx])
          if (fromAbil === bonus) continue
          const expert = bonus - fromAbil === pbIn * 2
          entry[k] = bonus + (expert ? pbDelta * 2 : pbDelta)
        }
      }
    }

    if (skillsaves && origStats) {
      for (const entry of skillsaves) {
        for (const [k, bonus] of Object.entries(entry)) {
          if (typeof bonus !== 'number') continue
          const abil = SKILL_TO_ABILITY[k.toLowerCase()]
          if (!abil) continue
          const fromAbil = abilityMod(origStats[ABILITY_INDEX[abil]])
          if (fromAbil === bonus) continue
          const expert = bonus - fromAbil === pbIn * 2
          const next = bonus + (expert ? pbDelta * 2 : pbDelta)
          entry[k] = next
          if (k.toLowerCase() === 'perception' && typeof passive === 'number') {
            passive = 10 + next
          }
        }
      }
    }

    forEachEntry(entry => {
      let desc = entry.desc ?? ''
      desc = desc.replace(RE_ATTACK_LINE, (_m, prefix: string, numStr: string) => {
        const next = Number(numStr.replace(/\s+/g, '')) + pbDelta
        return `${prefix}${fmtMod(next)}`
      })
      desc = desc.replace(RE_SPELL_ATTACK, (m, pre: string, numStr: string, post: string) => {
        if (/attack:/i.test(pre)) return m
        const next = Number(numStr.replace(/\s+/g, '')) + pbDelta
        return `${pre}${fmtMod(next)}${post}`
      })
      desc = desc.replace(RE_DC, (_m, prefix: string, numStr: string) => {
        return `${prefix}${Number(numStr) + pbDelta}`
      })
      entry.desc = desc
    })
  }

  // 2. Scale HP, hit_dice, and CON.
  let hp: number | string | undefined = fence.hp
  let hitDice: string | undefined = fence.hit_dice
  const origHp = parsePlainInt(fence.hp)
  if (origHp !== null && origHp > 0) {
    const hpInAvg = rangeMean(CR_HP_RANGES[String(crIn)])
    const hpOutRange = CR_HP_RANGES[String(crOut)]
    const targetHpOut = Math.max(1, scaledToRatio(origHp, hpInAvg, rangeMean(hpOutRange)))
    const dev = (hpOutRange[1] - hpOutRange[0]) / 2
    const targetRange: readonly [number, number] = [
      Math.max(1, Math.floor(targetHpOut - dev)),
      Math.max(1, Math.ceil(targetHpOut + dev)),
    ]

    const parsedHd = typeof fence.hit_dice === 'string' ? parseSimpleDice(fence.hit_dice) : null
    if (!parsedHd) {
      hp = Math.max(1, Math.floor(targetHpOut))
    } else {
      const modPerHd = Math.floor(parsedHd.mod / parsedHd.numDice)
      const solved = solveHpDice({
        numHd: parsedHd.numDice,
        hdFaces: parsedHd.faces,
        modPerHd,
        crIn,
        crOut,
        targetHpOut,
        targetRange,
      })
      if (solved) {
        const { numHdOut, hpModOut } = solved
        const outModTotal = numHdOut * hpModOut
        hp = Math.max(1, Math.floor(numHdOut * ((parsedHd.faces + 1) / 2 + hpModOut)))
        hitDice = formatDiceExpr(numHdOut, parsedHd.faces, outModTotal)
        if (stats && hpModOut !== modPerHd) {
          const conOut = calcNewAbility(stats[2], hpModOut)
          if (conOut !== stats[2]) {
            const conDelta = abilityMod(conOut) - abilityMod(stats[2])
            if (saves) {
              for (const entry of saves) {
                for (const k of Object.keys(entry)) {
                  if (ABILITY_INDEX[k.toLowerCase()] === 2 && typeof entry[k] === 'number') {
                    entry[k] += conDelta
                  }
                }
              }
            }
            stats[2] = conOut
            modifiedAbilities.add('con')
          }
        }
      } else {
        hp = Math.max(1, Math.floor(targetHpOut))
      }
    }
  }

  // 3. Scale attack bonuses & save DCs (recording candidate STR/DEX/casting ability mods).
  const idealHitIn = crToIdealAtk(crIn)
  const idealHitOut = crToIdealAtk(crOut)
  const idealDcIn = crToIdealDc(crIn)
  const idealDcOut = crToIdealDc(crOut)
  const origStrMod = origStats ? abilityMod(origStats[0]) : 0
  const origDexMod = origStats ? abilityMod(origStats[1]) : 0

  const adjustHitBonus = (curToHit: number, entryName: string | undefined, content: string, isSpell: boolean): number => {
    const offsetEnchant = isSpell ? 0 : getEnchantmentBonus(entryName)
    let abil: 'str' | 'dex' | null = null
    let profMult = 1
    let modFromAbil = curToHit - (offsetEnchant + pbOut)

    if (!isSpell && origStats) {
      const m1 = curToHit - (offsetEnchant + pbOut)
      const m2 = curToHit - (offsetEnchant + pbOut * 2)
      const m0 = curToHit - offsetEnchant
      const a1 = getAbilBeingScaled({ strMod: origStrMod, dexMod: origDexMod, modFromAbil: m1, name: entryName, content })
      const a2 = getAbilBeingScaled({ strMod: origStrMod, dexMod: origDexMod, modFromAbil: m2, name: entryName, content })
      const a0 = getAbilBeingScaled({ strMod: origStrMod, dexMod: origDexMod, modFromAbil: m0, name: entryName, content })
      if (a1) {
        abil = a1
        profMult = 1
        modFromAbil = m1
      } else if (a2) {
        abil = a2
        profMult = 2
        modFromAbil = m2
      } else if (a0) {
        abil = a0
        profMult = 0
        modFromAbil = m0
      }
    }

    const pbInMult = profMult * pbIn
    const pbOutMult = profMult * pbOut
    const origToHitNoEnch = curToHit + (pbInMult - pbOutMult) - offsetEnchant
    const targetToHitNoEnch =
      crIn < crOut
        ? origToHitNoEnch + (idealHitOut - idealHitIn)
        : scaledToRatio(origToHitNoEnch, idealHitIn, idealHitOut)

    if (origToHitNoEnch === targetToHitNoEnch) return curToHit

    if (abil) {
      const modDiff = targetToHitNoEnch - pbOutMult - (origToHitNoEnch - pbInMult)
      candidateMods[abil].push(modFromAbil + modDiff)
    }

    return targetToHitNoEnch + offsetEnchant
  }

  forEachEntry(entry => {
    const castingAbility = detectCastingAbility(entry.desc ?? '')
    let desc = entry.desc ?? ''

    desc = desc.replace(RE_ATTACK_LINE, (_m, prefix: string, numStr: string) => {
      const cur = Number(numStr.replace(/\s+/g, ''))
      const next = adjustHitBonus(cur, entry.name, desc, false)
      return `${prefix}${fmtMod(next)}`
    })

    desc = desc.replace(RE_SPELL_ATTACK, (m, pre: string, numStr: string, post: string) => {
      if (/attack:/i.test(pre)) return m
      const cur = Number(numStr.replace(/\s+/g, ''))
      const next = adjustHitBonus(cur, undefined, desc, true)
      return `${pre}${fmtMod(next)}${post}`
    })

    desc = desc.replace(RE_DC, (_m, prefix: string, numStr: string) => {
      const curDc = Number(numStr)
      const origDc = curDc + pbIn - pbOut
      const outDc = Math.max(10, origDc + (idealDcOut - idealDcIn))
      if (outDc === curDc) return `${prefix}${numStr}`

      if (castingAbility && stats && !modifiedAbilities.has(castingAbility)) {
        const idx = ABILITY_INDEX[castingAbility]
        const dcDiff = outDc - origDc
        const curMod = abilityMod(stats[idx])
        stats[idx] = calcNewAbility(stats[idx], curMod + dcDiff + pbIn - pbOut)
        modifiedAbilities.add(castingAbility)
      }
      return `${prefix}${outDc}`
    })

    entry.desc = desc
  })

  for (const abil of ['str', 'dex'] as const) {
    const chosen = pickMostFrequent(candidateMods[abil])
    if (chosen !== null) tempMods[abil] = chosen
  }

  // 4. Scale DPR (flat hits + parenthesized damage dice), reconciling STR/DEX mods.
  const dprInAvg = rangeMean(CR_DPR_RANGES[String(crIn)])
  const dprOutRange = CR_DPR_RANGES[String(crOut)]
  const dprOutAvg = rangeMean(dprOutRange)
  const dprVariance = (dprOutRange[1] - dprOutRange[0]) / 2
  let dprMax = 0

  let finalDescriptions: Array<{ key: EntryListKey; idx: number; desc: string }> = []
  for (let pass = 0; pass < 99; pass++) {
    let allSucceeded = true
    const candidateDescs: Array<{ key: EntryListKey; idx: number; desc: string }> = []

    for (const key of ENTRY_LIST_KEYS) {
      const arr = lists[key]
      if (!arr || !allSucceeded) continue
      for (let i = 0; i < arr.length; i++) {
        const entry = arr[i]
        if (!entry || typeof entry.desc !== 'string') continue
        const original = entry.desc
        const offsetEnchant = getEnchantmentBonus(entry.name)

        // Flat damage first so dice expressions reduced to `1` are not re-scaled.
        let out = original.replace(RE_FLAT_DAMAGE, (_m, prefix: string, flatStr: string, suffix: string) => {
          const adj = Math.max(1, scaleDprVal(Number(flatStr), crIn, dprInAvg, dprOutAvg))
          return `${prefix}${adj}${suffix}`
        })

        out = out.replace(
          RE_DICE_DAMAGE,
          (m0, _avgStr: string, openParen: string, diceExp: string, closeParen: string, suffix: string) => {
            const parsed = parseSimpleDice(diceExp)
            if (!parsed) return m0

            const avgDpr = diceExprAverage(parsed.numDice, parsed.faces, parsed.mod)
            const dprAdjusted = scaleDprVal(avgDpr, crIn, dprInAvg, dprOutAvg)
            const targetRange: readonly [number, number] = [
              Math.max(0, Math.floor(dprAdjusted - dprVariance)),
              Math.ceil(Math.max(1, dprAdjusted + dprVariance)),
            ]
            const modFromAbil = parsed.hasMod ? parsed.mod - offsetEnchant : null

            const abil = origStats
              ? getAbilBeingScaled({
                  strMod: origStrMod,
                  dexMod: origDexMod,
                  modFromAbil,
                  name: entry.name,
                  content: original,
                })
              : null

            let modOut: number
            if (abil === 'str' && tempMods.str != null) {
              modOut = tempMods.str
            } else if (abil === 'dex' && tempMods.dex != null) {
              modOut = tempMods.dex
            } else if (modFromAbil == null) {
              modOut = -offsetEnchant
            } else {
              modOut = interpAndTranslate(
                modFromAbil,
                CR_DAMAGE_MOD_RANGES[String(crIn)],
                CR_DAMAGE_MOD_RANGES[String(crOut)],
              )
            }

            const solved = solveDamageDice({
              numDice: parsed.numDice,
              faces: parsed.faces,
              modOut,
              dprAdjusted,
              targetRange,
              allowModAdjust: modFromAbil != null,
            })

            if (abil != null) {
              if (tempMods[abil] != null && tempMods[abil] !== solved.modOut) {
                if (dprMax < dprAdjusted) {
                  tempMods[abil] = solved.modOut
                  dprMax = dprAdjusted
                  allSucceeded = false
                }
              } else {
                dprMax = Math.max(dprMax, dprAdjusted)
                tempMods[abil] = solved.modOut
              }
            }

            const finalMod = solved.modOut + offsetEnchant
            const exprOut = formatDiceExpr(solved.numDiceOut, solved.facesOut, finalMod)
            const avgOut = Math.floor(diceExprAverage(solved.numDiceOut, solved.facesOut, finalMod))
            if (avgOut <= 0 || exprOut === '1') {
              return `1 ${suffix.trimStart()}`
            }
            const cleanOpen = openParen.replace(/\s+/g, ' ').replace(/\( /, '(')
            const cleanClose = closeParen.replace(/\s+/g, '')
            return `${avgOut}${cleanOpen}${exprOut}${cleanClose}${suffix}`
          },
        )

        if (!allSucceeded) break
        if (out !== original) candidateDescs.push({ key, idx: i, desc: out })
      }
    }

    if (allSucceeded) {
      finalDescriptions = candidateDescs
      break
    }
  }

  for (const item of finalDescriptions) {
    const arr = lists[item.key]
    if (arr?.[item.idx]) arr[item.idx].desc = item.desc
  }

  if (stats) {
    for (const abil of ['str', 'dex'] as const) {
      const mod = tempMods[abil]
      if (mod == null) continue
      const idx = ABILITY_INDEX[abil]
      stats[idx] = calcNewAbility(stats[idx], mod)
      modifiedAbilities.add(abil)
    }
  }

  // 5. Scale AC (after DPR so DEX priority stays with attacks/damage).
  let ac: number | string | undefined = fence.ac
  const acNoted = typeof fence.ac === 'string' ? /^\s*(\d+)\s*(\([^()]+\))\s*$/.exec(fence.ac) : null
  const origAc = acNoted ? Number(acNoted[1]) : parsePlainInt(fence.ac)
  const acNote = acNoted ? acNoted[2] : null
  if (origAc !== null) {
    const idealAcIn = crToIdealAc(crIn)
    const idealAcOut = crToIdealAc(crOut)
    const targetAc = Math.max(1, scaledToRatio(origAc, idealAcIn, idealAcOut))
    if (stats && origStats && !modifiedAbilities.has('dex') && acNote === null) {
      const origDex = abilityMod(origStats[1])
      // Only shift DEX for AC on unarmored creatures (`10 + DEX`) so armored
      // monsters do not gain spurious Dexterity from plate or natural armor.
      if (origAc === 10 + origDex) {
        const dexMismatch = targetAc - origAc
        if (dexMismatch !== 0) {
          stats[1] = calcNewAbility(stats[1], origDex + dexMismatch)
          modifiedAbilities.add('dex')
        }
      }
    }
    ac = acNote ? `${targetAc} ${acNote}` : targetAc
  }

  // 6. Propagate ability modifier deltas (str, dex, int, wis, cha) to saves, skills, passive, and initiative.
  if (stats && origStats) {
    for (const abil of ['str', 'dex', 'int', 'wis', 'cha'] as const) {
      if (!modifiedAbilities.has(abil)) continue
      const idx = ABILITY_INDEX[abil]
      const diff = abilityMod(stats[idx]) - abilityMod(origStats[idx])
      if (diff === 0) continue

      if (saves) {
        for (const entry of saves) {
          for (const k of Object.keys(entry)) {
            if (ABILITY_INDEX[k.toLowerCase()] === idx && typeof entry[k] === 'number') {
              entry[k] += diff
            }
          }
        }
      }

      if (skillsaves) {
        for (const entry of skillsaves) {
          for (const k of Object.keys(entry)) {
            if (SKILL_TO_ABILITY[k.toLowerCase()] === abil && typeof entry[k] === 'number') {
              entry[k] += diff
            }
          }
        }
      }

      if (abil === 'wis' && typeof passive === 'number') {
        passive += diff
      }
    }
  }

  let initiative = fence.initiative
  if (origInitMod !== null && stats) {
    const nextInitMod = abilityMod(stats[1]) + initPbMult * pbOut + initFlatBonus
    // Advantage on Initiative is the 5 it adds to the passive score, so it is
    // carried across, or a scaled creature would lose it (MYDND-404).
    initiative = `${fmtMod(nextInitMod)} (${10 + nextInitMod + initiativePassiveShift(fence.initiative)})`
  }

  const nextFence: StatblockFence = {
    ...fence,
    cr: crToString(crOut),
    ...(ac !== undefined ? { ac } : {}),
    ...(hp !== undefined ? { hp } : {}),
    ...(hitDice !== undefined ? { hit_dice: hitDice } : {}),
    ...(stats ? { stats } : {}),
    ...(saves ? { saves } : {}),
    ...(skillsaves ? { skillsaves } : {}),
    ...(passive !== undefined ? { passive } : {}),
    ...(initiative !== undefined ? { initiative } : {}),
    ...(lists.traits ? { traits: lists.traits } : {}),
    ...(lists.actions ? { actions: lists.actions } : {}),
    ...(lists.bonus_actions ? { bonus_actions: lists.bonus_actions } : {}),
    ...(lists.reactions ? { reactions: lists.reactions } : {}),
    ...(lists.legendary_actions ? { legendary_actions: lists.legendary_actions } : {}),
    ...(lists.mythic_actions ? { mythic_actions: lists.mythic_actions } : {}),
  }

  return {
    fence: nextFence,
    cr: crOut,
    xp: crToXp(crOut) ?? 0,
    pb: pbOut,
    scaled: true,
  }
}
