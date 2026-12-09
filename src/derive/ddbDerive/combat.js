// @ts-check
// D&D Beyond v5 combat and core-stat derivations: level, proficiency bonus,
// abilities, saves, skills, passives, speed, initiative, senses, HP, and AC.
// Re-exported by name from `../ddbDerive.js`.

import { abilityMod } from '../dnd5e.js'
import {
  SCORE_SLUG,
  STAT_IDS,
  STAT_ORDER,
  classRows,
  flattenModifiers,
  listOf,
  modifiersInForce,
} from './modifiers.js'

/**
 * @typedef {import('./modifiers.js').DdbModifier} DdbModifier
 * @typedef {import('./modifiers.js').PayloadArg} PayloadArg
 */

/**
 * @param {PayloadArg} payload
 * @returns {number}
 */
export function proficiencyBonus(payload) {
  const p = payload?.proficiencyBonus
  if (typeof p === 'number') return p
  const lvl = totalCharacterLevel(payload)
  return Math.ceil(Math.max(lvl, 1) / 4) + 1
}

/**
 * @param {PayloadArg} payload
 * @returns {number}
 */
export function totalCharacterLevel(payload) {
  let n = typeof payload?.level === 'number' ? payload.level : 0
  if (n > 0) return n
  const cls = listOf(payload?.classes)
  for (const c of cls) {
    const lv = typeof c?.level === 'number' ? c.level : 0
    n += lv
  }
  return Math.max(n, 1)
}

/**
 * @param {PayloadArg} payload
 * @param {number} statId
 * @returns {number}
 */
export function getAbilityScore(payload, statId) {
  const stats = listOf(payload?.stats)
  const row = stats.find((s) => s?.id === statId)
  let v = typeof row?.value === 'number' ? row.value : 10

  const bonus = listOf(payload?.bonusStats).find((s) => s?.id === statId)
  if (bonus && typeof bonus.value === 'number') v += bonus.value

  const slug = SCORE_SLUG[statId]
  if (slug) {
    for (const m of flattenModifiers(payload)) {
      if (m?.subType !== slug) continue
      const t = String(m.type ?? '').toLowerCase()
      if (t === 'bonus' && typeof m.value === 'number') v += m.value
      if (t === 'set' && typeof m.value === 'number') v = Math.max(v, m.value)
    }
  }

  const ov = listOf(payload?.overrideStats).find((s) => s?.id === statId)
  if (typeof ov?.value === 'number') return ov.value

  return Math.max(v, 0)
}

/**
 * @param {unknown} score
 * @returns {number}
 */
export function getAbilityModifier(score) {
  return abilityMod(Number(score))
}

/** @param {number} statId */
function saveSlugForStat(statId) {
  /** @type {Record<number, string>} */
  const map = {
    [STAT_IDS.STR]: 'strength-saving-throws',
    [STAT_IDS.DEX]: 'dexterity-saving-throws',
    [STAT_IDS.CON]: 'constitution-saving-throws',
    [STAT_IDS.INT]: 'intelligence-saving-throws',
    [STAT_IDS.WIS]: 'wisdom-saving-throws',
    [STAT_IDS.CHA]: 'charisma-saving-throws',
  }
  return map[statId] ?? ''
}

/**
 * @param {readonly (DdbModifier | null)[]} mods
 * @param {string} slug
 */
function saveProficiencyLevel(mods, slug) {
  let best = 0
  for (const m of mods) {
    if (!m || m.subType !== slug) continue
    const t = String(m.type ?? '').toLowerCase()
    if (t === 'expertise') best = Math.max(best, 2)
    else if (t === 'proficiency' || t === 'half-proficiency') best = Math.max(best, 1)
  }
  return best
}

/** @param {PayloadArg} payload */
export function getSaves(payload) {
  const pb = proficiencyBonus(payload)
  const mods = flattenModifiers(payload)
  return STAT_ORDER.map((label) => {
    const id = STAT_IDS[label]
    const score = getAbilityScore(payload, id)
    const mod = getAbilityModifier(score)
    const slug = saveSlugForStat(id)
    const prof = saveProficiencyLevel(mods, slug)
    const mult = prof === 2 ? 2 : prof === 1 ? 1 : 0
    const total = mod + mult * pb
    return { label, abilityMod: mod, proficient: mult > 0, expertise: prof === 2, total }
  })
}

const SKILL_DEFS = [
  { name: 'Acrobatics', statId: STAT_IDS.DEX, sub: 'acrobatics' },
  { name: 'Animal Handling', statId: STAT_IDS.WIS, sub: 'animal-handling' },
  { name: 'Arcana', statId: STAT_IDS.INT, sub: 'arcana' },
  { name: 'Athletics', statId: STAT_IDS.STR, sub: 'athletics' },
  { name: 'Deception', statId: STAT_IDS.CHA, sub: 'deception' },
  { name: 'History', statId: STAT_IDS.INT, sub: 'history' },
  { name: 'Insight', statId: STAT_IDS.WIS, sub: 'insight' },
  { name: 'Intimidation', statId: STAT_IDS.CHA, sub: 'intimidation' },
  { name: 'Investigation', statId: STAT_IDS.INT, sub: 'investigation' },
  { name: 'Medicine', statId: STAT_IDS.WIS, sub: 'medicine' },
  { name: 'Nature', statId: STAT_IDS.INT, sub: 'nature' },
  { name: 'Perception', statId: STAT_IDS.WIS, sub: 'perception' },
  { name: 'Performance', statId: STAT_IDS.CHA, sub: 'performance' },
  { name: 'Persuasion', statId: STAT_IDS.CHA, sub: 'persuasion' },
  { name: 'Religion', statId: STAT_IDS.INT, sub: 'religion' },
  { name: 'Sleight of Hand', statId: STAT_IDS.DEX, sub: 'sleight-of-hand' },
  { name: 'Stealth', statId: STAT_IDS.DEX, sub: 'stealth' },
  { name: 'Survival', statId: STAT_IDS.WIS, sub: 'survival' },
]

/**
 * @param {readonly (DdbModifier | null)[]} mods
 * @param {string} sub
 */
function skillProficiencyLevel(mods, sub) {
  let best = 0
  for (const m of mods) {
    if (!m || m.subType !== sub) continue
    const t = String(m.type ?? '').toLowerCase()
    if (t === 'expertise') best = Math.max(best, 2)
    else if (t === 'proficiency' || t === 'half-proficiency') best = Math.max(best, 1)
  }
  return best
}

/**
 * If DDB exposes a flat skills object, prefer it; else derive from modifiers.
 *
 * @param {PayloadArg} payload
 */
export function getSkills(payload) {
  const skillsObj = payload?.skills
  if (skillsObj && typeof skillsObj === 'object' && !Array.isArray(skillsObj)) {
    return SKILL_DEFS.map(({ name, statId, sub }) => {
      const raw = skillsObj[name] ?? skillsObj[name.toLowerCase()]
      const fromObj =
        typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : null
      if (typeof fromObj === 'number' && Number.isFinite(fromObj))
        return { name, slug: sub, total: fromObj, derived: false, proficient: undefined, expertise: undefined }
      const pb = proficiencyBonus(payload)
      const mods = flattenModifiers(payload)
      const prof = skillProficiencyLevel(mods, sub)
      const mult = prof === 2 ? 2 : prof === 1 ? 1 : 0
      const ab = getAbilityModifier(getAbilityScore(payload, statId))
      return { name, slug: sub, total: ab + mult * pb, derived: true, proficient: mult > 0, expertise: prof === 2 }
    })
  }

  const pb = proficiencyBonus(payload)
  const mods = flattenModifiers(payload)
  return SKILL_DEFS.map(({ name, statId, sub }) => {
    const ab = getAbilityModifier(getAbilityScore(payload, statId))
    const prof = skillProficiencyLevel(mods, sub)
    const mult = prof === 2 ? 2 : prof === 1 ? 1 : 0
    const total = ab + mult * pb
    return { name, slug: sub, total, derived: true, proficient: mult > 0, expertise: prof === 2 }
  })
}

/** @param {PayloadArg} payload */
export function getPassives(payload) {
  const skills = getSkills(payload)
  /** @param {string} n */
  const find = (n) => skills.find((s) => s.name === n)?.total
  const perception = find('Perception') ?? getAbilityModifier(getAbilityScore(payload, STAT_IDS.WIS))
  const insight = find('Insight') ?? getAbilityModifier(getAbilityScore(payload, STAT_IDS.WIS))
  const investigation = find('Investigation') ?? getAbilityModifier(getAbilityScore(payload, STAT_IDS.INT))
  return {
    perception: 10 + (typeof perception === 'number' ? perception : 0),
    insight: 10 + (typeof insight === 'number' ? insight : 0),
    investigation: 10 + (typeof investigation === 'number' ? investigation : 0),
  }
}

/**
 * `race.weightSpeeds.normal.walk` is where D&D Beyond actually puts a walking
 * speed. None of the other four shapes this checks is present on any of the 21
 * live rows, so every DDB character's Speed read `null` and the sheet showed no
 * speed at all. The others are kept — they cost nothing and this schema is
 * unofficial — but the one that works is now among them.
 *
 * **Zero is not a walking speed** (VAULT-257). A `payload.speed` of 0 used to
 * stop the search and the sheet read 0 ft. with a real 30 one shape further on;
 * every candidate must now be positive to win, as in my-dnd-vault's reader.
 *
 * @param {PayloadArg} payload
 * @returns {number | null}
 */
export function getSpeed(payload) {
  const candidates = [
    payload?.speed,
    payload?.movement?.walk,
    payload?.race?.movement?.walk,
    payload?.race?.weightSpeeds?.normal?.walk,
    payload?.calculatedStats?.walkSpeed,
    payload?.calculatedStats?.speed,
  ]
  for (const c of candidates) if (typeof c === 'number' && c > 0) return c
  return null
}

/**
 * Temporary hit points as D&D Beyond reports them (VAULT-257). The sheet takes
 * them only when `vault_state` holds none of its own, so an import arrives with
 * the 18 a Bard had on D&D Beyond rather than with 0.
 *
 * @param {PayloadArg} payload
 * @returns {number}
 */
export function getTempHitPoints(payload) {
  const t = payload?.temporaryHitPoints
  return typeof t === 'number' && t > 0 ? t : 0
}

/**
 * Initiative: the DEX modifier plus every `bonus initiative` modifier in force
 * (VAULT-257) — Alert (2014), a Weapon of Warning. It was the DEX modifier alone.
 *
 * @param {PayloadArg} payload
 * @returns {number}
 */
export function getInitiative(payload) {
  let n = getAbilityModifier(getAbilityScore(payload, STAT_IDS.DEX))
  for (const m of flattenModifiers(payload)) {
    if (
      String(m?.subType ?? '').toLowerCase() === 'initiative' &&
      String(m?.type ?? '').toLowerCase() === 'bonus' &&
      typeof m?.value === 'number'
    ) n += m.value
  }
  return n
}

const SENSES = new Set(['blindsight', 'darkvision', 'tremorsense', 'truesight'])

/** @type {Readonly<Record<string, string>>} */
const BUCKET_LABEL = {
  race: 'Species', class: 'Class', background: 'Background', item: 'Item', feat: 'Feat', condition: 'Condition',
}

/**
 * Senses, in the `{ sense, range, source }` shape `vaultSenses` gives a Vault
 * character (VAULT-257). The DDB branch wrote `[]` for every character.
 *
 * They arrive two ways (measured by my-dnd-vault on two real payloads,
 * 2026-10-14): `set-base darkvision 60` from a species, and `sense darkvision 60`
 * from an item — beside a `set-base darkvision 1` that is a flag, not a range.
 * So the largest value over 1 wins. Read through `flattenModifiers`' gate, so
 * goggles in the bag grant nothing.
 *
 * @param {PayloadArg} payload
 * @returns {{ sense: string, range: number, source: string | null }[]}
 */
export function getSenses(payload) {
  /** @type {Map<string, { sense: string, range: number, source: string | null }>} */
  const best = new Map()
  for (const [bucket, m] of modifiersInForce(payload)) {
    const type = String(m?.type ?? '').toLowerCase()
    const sense = String(m?.subType ?? '').toLowerCase()
    const range = Number(m?.value)
    if ((type !== 'sense' && type !== 'set-base') || !SENSES.has(sense)) continue
    if (!Number.isFinite(range) || range <= 1) continue
    const prev = best.get(sense)
    if (!prev || range > prev.range) best.set(sense, { sense, range, source: BUCKET_LABEL[bucket ?? ''] ?? null })
  }
  return [...best.values()].sort((a, b) => a.sense.localeCompare(b.sense))
}

// `bonus hit-points-per-level` modifiers, times the levels each one counts
// (VAULT-259, the upstream half of my-dnd-vault's MYDND-106). Tough is +2 in the
// `feat` bucket, Dwarven Toughness +1 in `race`, Draconic Resilience +1 in
// `class`, and D&D Beyond folds none of them into `baseHitPoints`.
//
// **A class feature's bonus scales with its own class's level.** Duchesse,
// Paladin 8 / Sorcerer 5, reads 131 on D&D Beyond: Draconic Resilience adds 5,
// not 13. The modifier's `componentId` is the feature's `definition.id` in that
// class row's `classFeatures`. A class modifier no row owns, and every other
// source, counts the total level. Through `modifiersInForce`, so a stowed
// item's bonus does not count.
/**
 * @param {PayloadArg} payload
 * @returns {number}
 */
function hitPointsPerLevel(payload) {
  const total = totalCharacterLevel(payload)
  /**
   * @param {string | null} bucket
   * @param {DdbModifier} m
   */
  const levelsFor = (bucket, m) => {
    if (bucket !== 'class' || typeof m?.componentId !== 'number') return total
    const owner = classRows(payload).find(c =>
      listOf(c.classFeatures).some(f => f?.definition?.id === m.componentId))
    return typeof owner?.level === 'number' && owner.level > 0 ? owner.level : total
  }
  let sum = 0
  for (const [bucket, m] of modifiersInForce(payload)) {
    if (m?.type !== 'bonus' || m.subType !== 'hit-points-per-level' || typeof m.value !== 'number') continue
    sum += m.value * levelsFor(bucket, m)
  }
  return sum
}

/**
 * **`baseHitPoints` is the hit-dice total and does NOT include Constitution.**
 * D&D Beyond stores the two apart and adds the modifier per level when it
 * renders the sheet, so reading `baseHitPoints` as the maximum under-reports
 * every character by `CON modifier × total level` — 40 points on a level 15
 * Barbarian with CON 18, 60 on a level 15 character with a +4.
 *
 * Measured against the 21 live DDB rows this was wrong on all 21, and adding the
 * Constitution term makes it agree exactly with what `calcVaultMaxHp` derives for
 * the same character. That agreement is the check: two independent formulas over
 * the same character land on one number.
 *
 * It excludes the per-level bonuses too; see `hitPointsPerLevel`.
 *
 * `overrideHitPoints` is a maximum the player typed on D&D Beyond and so
 * already includes everything — it must not have Constitution added on top.
 * This read `overriddenHitPoints` until VAULT-259, a field no payload carries,
 * so every hand-set maximum was ignored (3 of 25 Disposable Heroes payloads).
 *
 * @param {PayloadArg} payload
 * @returns {{ current: number, max: number }}
 */
export function deriveHp(payload) {
  const removed = typeof payload?.removedHitPoints === 'number' ? payload.removedHitPoints : 0
  const overridden = typeof payload?.overrideHitPoints === 'number' ? payload.overrideHitPoints : null
  const base = typeof payload?.baseHitPoints === 'number' ? payload.baseHitPoints : 0
  const bonus = typeof payload?.bonusHitPoints === 'number' ? payload.bonusHitPoints : 0
  const fromCon = getAbilityModifier(getAbilityScore(payload, STAT_IDS.CON)) * totalCharacterLevel(payload)

  let max = overridden != null && overridden > 0
    ? overridden
    : base + bonus > 0 ? base + bonus + fromCon + hitPointsPerLevel(payload) : 10
  const calc = payload?.calculatedStats?.hitPoints
  if (typeof calc === 'number' && calc > 0) max = calc
  return { current: Math.max(0, max - removed), max }
}

/**
 * @param {PayloadArg} payload
 * @returns {number | null}
 */
export function deriveAc(payload) {
  // Manual override set by the user on DDB
  const override = payload?.overrideArmorClass
  if (typeof override === 'number' && override > 0) return override

  // Direct scalar (rare but present in some DDB snapshots)
  const direct = payload?.armorClass
  if (typeof direct === 'number' && direct > 0) return direct

  // calculatedStats (present in some DDB export formats)
  const cs = payload?.calculatedStats
  if (cs) {
    const cac = cs.totalArmorClass ?? cs.armorClass
    if (typeof cac === 'number' && cac > 0) return cac
  }

  // Derive from equipped armor in inventory (armorTypeId: 1=light 2=medium 3=heavy 4=shield)
  const inventory = listOf(payload?.inventory)
  const dexMod = getAbilityModifier(getAbilityScore(payload, STAT_IDS.DEX))

  const wornArmor = inventory.filter(
    (i) => i?.equipped && (i?.definition?.armorTypeId ?? 0) >= 1 && (i.definition?.armorTypeId ?? 0) <= 3,
  )
  const wornShields = inventory.filter(
    (i) => i?.equipped && i?.definition?.armorTypeId === 4,
  )

  const mods = flattenModifiers(payload)

  let ac = 10 + dexMod // unarmored baseline

  if (wornArmor.length === 0) {
    // Unarmored Defense: some class features (Barbarian = CON, Monk = WIS) add a second
    // ability modifier via an "unarmored-armor-class" modifier with a statId reference.
    for (const m of mods) {
      if (!m) continue
      if (String(m.subType ?? '').toLowerCase() === 'unarmored-armor-class' && typeof m.statId === 'number') {
        ac += getAbilityModifier(getAbilityScore(payload, m.statId))
      }
    }
  }

  if (wornArmor.length > 0) {
    const armor = wornArmor[wornArmor.length - 1]
    // The filter above kept only rows with a definition.
    const base = armor?.definition?.armorClass ?? 0
    const typeId = armor?.definition?.armorTypeId
    const dexBonus = typeId === 1 ? dexMod : typeId === 2 ? Math.min(dexMod, 2) : 0
    ac = base + dexBonus
  }

  for (const shield of wornShields) {
    ac += shield?.definition?.armorClass ?? 2
  }

  // Flat AC bonuses from modifiers (e.g. Defense fighting style, Mage Armor, Bracers of Defense)
  for (const m of mods) {
    if (!m) continue
    const sub = String(m.subType ?? '').toLowerCase()
    const t = String(m.type ?? '').toLowerCase()
    if (sub === 'armor-class' && t === 'bonus' && typeof m.value === 'number') ac += m.value
  }

  return ac > 0 ? ac : null
}

/** @param {PayloadArg} payload */
export function abilityBlock(payload) {
  return STAT_ORDER.map((label) => {
    const id = STAT_IDS[label]
    const score = getAbilityScore(payload, id)
    return { label, score, mod: getAbilityModifier(score) }
  })
}
