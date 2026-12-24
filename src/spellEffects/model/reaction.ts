// Reaction-AC detection, margin checks, and Shield visual geometry (MYDND-324).
// Pure: reads statblock / charsheet / vault-vitals / vault-character text in Node
// with no React or Obsidian imports.

import { extractVitalsFromNote, type SlotCount, slotCounts, slotTable, type Sheet } from '../../characterModel'
import { extractFence, fromYaml } from '../../platform'
import { compact, type Bolt, type BoltCircle, type Point, type SceneScale } from './beam'
import { atlasLook, effectKey, sceneEffectsOf } from './sceneEffect'

/**
 * Pure reaction-AC logic for Atlas combat automation (MYDND-324):
 * - Detects whether a target token's linked note can cast *Shield* (+5 AC) or
 *   use a self-targeted reaction-AC feature (such as *Parry*, *Defensive Stance*,
 *   *Arcane Shield*, *Whirlwind of Sand*, *Drowning Shield*, or *Defensive Duelist*).
 * - Evaluates whether an attack total falls in the blockable margin
 *   (`targetAC <= total < targetAC + bonus`) and matches the reaction's attack
 *   kind (melee-only vs any attack).
 * - Computes Atlas' kept-area `circle` around the target token for playing
 *   *Shield*'s visual look (respecting a PC's custom `scene_effects["spell:Shield"]`).
 */

export type AttackKind = 'melee' | 'ranged'

export interface AcReaction {
  /** Display name shown in the prompt and summary (e.g. `'Shield'`, `'Parry'`, `'Defensive Duelist'`). */
  name: string
  /** AC bonus granted by the reaction (5 for Shield, 2–6 for Parry, PB for Defensive Duelist). */
  bonus: number
  /** True when the reaction only triggers against melee attack rolls. */
  meleeOnly: boolean
  /** True when the AC bonus lasts until the start of the target's next turn. */
  untilNextTurn: boolean
  /** Optional short reminder for the GM (e.g. `'3/Day'`, `'3 spell slots left'`, `'melee'`). */
  detail?: string | null
  /** Atlas shader look played around the target token when accepted. */
  look: Bolt
}

/** Default shimmering arcane barrier look when a target has no custom `spell:Shield` effect. */
export const SHIELD_DEFAULT_LOOK: Bolt = { look: 'radiance', color: '#60a5fa' }

/** Subtle deflection flash for non-Shield reaction-AC features like Parry or Defensive Duelist. */
export const PARRY_DEFAULT_LOOK: Bolt = { look: 'mist', color: '#cbd5e1' }

/** Shield circle slightly wider than the token footprint so the barrier visibly rings it. */
const SHIELD_RING_SCALE = 1.15

/** Kept Atlas circle drawn around a reacting token (untracked, removed after `boltShownMs`). */
export function reactionArea({
  bolt,
  at,
  radius,
  scale,
  level,
  hidden = false,
}: {
  bolt: Bolt
  at: Point
  radius: number
  scale: SceneScale
  level?: unknown
  hidden?: boolean
}): BoltCircle {
  const reach = (radius > 0 ? radius : scale.cell / 2) * SHIELD_RING_SCALE
  return {
    shape: 'circle',
    points: [
      { x: at.x, y: at.y },
      { x: at.x + reach, y: at.y },
    ],
    color: bolt.color,
    effect: bolt.look,
    walls: false,
    ...(typeof level === 'string' && level !== '' && { level }),
    ...(hidden && { hidden: true as const }),
  }
}

/** Spells in `ATTACK_SPELLS` whose attack is melee even when their range is a number (Thorn Whip, Spiritual Weapon). */
const MELEE_ATTACK_SPELLS: ReadonlySet<string> = new Set([
  'primalsavagery',
  'shockinggrasp',
  'spiritualweapon',
  'thornwhip',
  'vampirictouch',
])

/** Ranged spell attacks whose range is `self`: Produce Flame lights a hand, then hurls the fire 60 feet. */
const RANGED_ATTACK_SPELLS: ReadonlySet<string> = new Set(['produceflame'])

/** Classifies a spell attack as melee or ranged for melee-only reactions like Parry and Defensive Duelist. */
export function spellAttackKind(spell: string, range?: string | null): AttackKind {
  if (MELEE_ATTACK_SPELLS.has(compact(spell))) return 'melee'
  if (RANGED_ATTACK_SPELLS.has(compact(spell))) return 'ranged'
  if (typeof range === 'string' && /^(?:touch|self)\b/i.test(range.trim())) return 'melee'
  return 'ranged'
}

/**
 * Classifies a weapon or unarmed strike as melee or ranged.
 *
 * **The split is the weapon's `itemType`, not its `category`**: `category` is
 * simple/martial (`weaponActions.js`). Without a weapon, the line's range
 * (`weaponRange`) says it: `melee`, `melee, reach 10 ft`, `150/600 ft`. A thrown
 * melee weapon (`melee or 20/60 ft`) is melee, so a dagger offers *Parry* and the
 * GM declines it when the dagger was thrown: a prompt too many is answered, one
 * missing is never seen.
 */
export function strikeAttackKind(
  swing?: { weapon?: { itemType?: string | null } | null } | null,
  range?: string | null,
): AttackKind {
  const itemType = swing?.weapon?.itemType
  if (itemType === 'Ranged Weapon') return 'ranged'
  if (itemType === 'Melee Weapon') return 'melee'
  const reach = (range ?? '').trim()
  if (/^melee\b/i.test(reach)) return 'melee'
  if (/^ranged\b/i.test(reach) || /\d+\s*\/\s*\d+/.test(reach)) return 'ranged'
  return 'melee'
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

const SHIELD_WIKILINK = /\[\[Shield(?:\|[^\]]+)?\]\]/i
const USAGE_IN_NAME = /\s*\(\(?([^()]+)\)?\)\s*$/
const USAGE_IN_DESC = /\*\*(At Will|\d+\/Day(?: Each)?|Recharge [^\s*]+)\s*:\*\*/i
const SELF_AC_BONUS =
  /(?:adds?\s+(\d+)\s+to\s+its\s+AC|(?:gains?|has|with)\s+a\s+\+(\d+)(?:\s+bonus)?\s+to\s+its\s+AC|\bit\s+(?:gains?|has)\s+a\s+\+(\d+)(?:\s+bonus)?\s+to\s+AC)/i
const UNTIL_NEXT_TURN = /until the start of (?:its|the [^,.]+?'s|your) next turn/i
const MELEE_ONLY_TRIGGER = /\bmelee attack\b/i
const MELEE_OR_RANGED = /\bmelee or ranged\b/i

interface StatblockEntry {
  name: string
  desc: string
}

function statblockEntries(raw: unknown): StatblockEntry[] {
  if (!Array.isArray(raw)) return []
  const out: StatblockEntry[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const desc = typeof item.desc === 'string' ? item.desc : ''
    if (name || desc) out.push({ name, desc })
  }
  return out
}

function usageDetail(name: string, desc: string): { cleanName: string; detail: string | null } {
  const inName = USAGE_IN_NAME.exec(name)
  if (inName) {
    return {
      cleanName: name.slice(0, inName.index).trim() || name,
      detail: inName[1].trim(),
    }
  }
  const inDesc = USAGE_IN_DESC.exec(desc)
  return { cleanName: name, detail: inDesc ? inDesc[1].trim() : null }
}

function statblockReactions(note: string): AcReaction[] {
  const raw = extractFence(note, 'statblock')
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = fromYaml(raw)
  } catch {
    return []
  }
  if (!isRecord(parsed)) return []

  const out: AcReaction[] = []
  let hasShield = false

  for (const entry of statblockEntries(parsed.reactions)) {
    const mentionsShieldSpell =
      SHIELD_WIKILINK.test(entry.desc) ||
      (/^shield(?:\s*\(|$)/i.test(entry.name) && /\bcasts?\b.*\bshield\b|\bAC\b/i.test(entry.desc))

    if (mentionsShieldSpell) {
      if (!hasShield) {
        const { detail } = usageDetail(entry.name, entry.desc)
        out.push({
          name: 'Shield',
          bonus: 5,
          meleeOnly: false,
          untilNextTurn: true,
          detail,
          look: SHIELD_DEFAULT_LOOK,
        })
        hasShield = true
      }
      continue
    }

    const match = SELF_AC_BONUS.exec(entry.desc)
    if (!match) continue
    const bonus = Number(match[1] ?? match[2] ?? match[3])
    if (!Number.isFinite(bonus) || bonus <= 0) continue

    const { cleanName, detail } = usageDetail(entry.name || 'Reaction', entry.desc)
    const meleeOnly = MELEE_ONLY_TRIGGER.test(entry.desc) && !MELEE_OR_RANGED.test(entry.desc)
    const untilNextTurn = UNTIL_NEXT_TURN.test(entry.desc)
    const look = /shield/i.test(cleanName) ? SHIELD_DEFAULT_LOOK : PARRY_DEFAULT_LOOK

    if (!out.some(r => r.name.toLowerCase() === cleanName.toLowerCase())) {
      out.push({ name: cleanName, bonus, meleeOnly, untilNextTurn, detail, look })
    }
  }

  // Older 2014 statblocks list Shield inside Spellcasting (actions or traits) rather than reactions.
  if (!hasShield) {
    const others = [
      ...statblockEntries(parsed.actions),
      ...statblockEntries(parsed.traits),
      ...statblockEntries(parsed.bonus_actions),
    ]
    const inSpellcasting = others.some(e => SHIELD_WIKILINK.test(e.desc))
    const inSpellsYaml =
      Array.isArray(parsed.spells) &&
      parsed.spells.some(item => typeof item === 'string' && SHIELD_WIKILINK.test(item))
    if (inSpellcasting || inSpellsYaml) {
      out.push({
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: null,
        look: SHIELD_DEFAULT_LOOK,
      })
    }
  }

  return out
}

function customShieldLook(note: string): Bolt {
  const raw = extractFence(note, 'vault-character')
  if (!raw) return SHIELD_DEFAULT_LOOK
  try {
    const parsed = fromYaml(raw)
    if (!isRecord(parsed)) return SHIELD_DEFAULT_LOOK
    const assigned = sceneEffectsOf(parsed)
    const custom = assigned[effectKey('spell', 'Shield')]
    // A reaction plays no clip, so `none` keeps the default rather than draw nothing.
    return (custom && atlasLook(custom)) ?? SHIELD_DEFAULT_LOOK
  } catch {
    return SHIELD_DEFAULT_LOOK
  }
}

function hasNamedSpell(sheet: Record<string, unknown>, target: string): boolean {
  const wanted = compact(target)
  if (Array.isArray(sheet.spells)) {
    for (const group of sheet.spells) {
      if (!isRecord(group) || !Array.isArray(group.spells)) continue
      for (const s of group.spells) {
        if (typeof s === 'string' && compact(s) === wanted) return true
      }
    }
  }
  if (Array.isArray(sheet.granted_spells)) {
    for (const g of sheet.granted_spells) {
      if (isRecord(g) && typeof g.name === 'string' && compact(g.name) === wanted) return true
    }
  }
  return false
}

function freeCastLeft(
  sheet: Record<string, unknown>,
  usedMap: Readonly<Record<string, number>>,
  target: string,
): number {
  if (!Array.isArray(sheet.free_cast_spells)) return 0
  const wanted = compact(target)
  let total = 0
  for (const fc of sheet.free_cast_spells) {
    if (!isRecord(fc) || typeof fc.name !== 'string' || compact(fc.name) !== wanted) continue
    // `uses: null` is at will (`SheetFreeCast`), never spent.
    if (fc.uses === null || fc.uses === undefined) return Infinity
    const uses = typeof fc.uses === 'number' && Number.isFinite(fc.uses) ? fc.uses : 1
    const key = typeof fc.key === 'string' ? fc.key : ''
    const used = key ? (usedMap[key] ?? 0) : 0
    total += Math.max(0, uses - used)
  }
  return total
}

function pcReactions(note: string): AcReaction[] {
  const raw = extractFence(note, 'charsheet')
  if (!raw) return []
  let sheet: unknown
  try {
    sheet = fromYaml(raw)
  } catch {
    return []
  }
  if (!isRecord(sheet)) return []

  const vitals = extractVitalsFromNote(note)
  const out: AcReaction[] = []

  const hasShieldList = hasNamedSpell(sheet, 'Shield')
  const freeShield = freeCastLeft(sheet, vitals.featureUsesUsed, 'Shield')

  if (hasShieldList || freeShield > 0) {
    // Whether slots are tracked and at least one 1st+ rank slot remains. `slotTable`
    // is the sheet's own reading: a D&D Beyond note projected before MYDND-36 has
    // no `spell_slots` and has them worked out from its classes.
    let hasSlotTable = false
    let slotsLeft = 0
    let counts: SlotCount[]
    try {
      counts = slotCounts(slotTable(sheet as unknown as Sheet), vitals)
    } catch {
      counts = []
    }
    for (const { left } of counts) {
      hasSlotTable = true
      slotsLeft += left
    }

    const canCast = !hasSlotTable || slotsLeft > 0 || freeShield > 0
    if (canCast) {
      const detailParts: string[] = []
      if (freeShield === Infinity) detailParts.push('at will')
      else if (freeShield > 0) detailParts.push(`${freeShield} free`)
      if (hasSlotTable && slotsLeft > 0) detailParts.push(`${slotsLeft} ${slotsLeft === 1 ? 'slot' : 'slots'} left`)
      out.push({
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: detailParts.length > 0 ? detailParts.join(' · ') : null,
        look: customShieldLook(note),
      })
    }
  }

  // Defensive Duelist (2024 XPHB / 2014 PHB): add PB to AC against melee attacks.
  const sheetFeats = Array.isArray(sheet.feats) ? sheet.feats.filter((f): f is string => typeof f === 'string') : []
  const allFeats = [...sheetFeats, ...vitals.feats]
  if (allFeats.some(f => compact(f) === 'defensiveduelist')) {
    const pb = typeof sheet.proficiency_bonus === 'number' && Number.isFinite(sheet.proficiency_bonus) ? sheet.proficiency_bonus : null
    if (pb !== null && pb > 0) {
      out.push({
        name: 'Defensive Duelist',
        bonus: pb,
        meleeOnly: true,
        untilNextTurn: true,
        detail: 'melee',
        look: PARRY_DEFAULT_LOOK,
      })
    }
  }

  return out
}

/**
 * Reads all self-targeted reaction-AC options from a linked monster statblock or
 * player character note. Degrades cleanly to `[]` on unreadable or unrelated notes.
 */
export function acReactionsFrom(note: string): AcReaction[] {
  const fromPc = pcReactions(note)
  if (fromPc.length > 0) return fromPc
  return statblockReactions(note)
}

/**
 * Returns the reactions that can turn `total` against `ac` from a hit into a miss
 * (`ac <= total < ac + reaction.bonus`), respecting melee-only triggers, highest
 * bonus first.
 */
export function applicableReactions(
  reactions: readonly AcReaction[],
  total: number,
  ac: number,
  attackKind?: AttackKind,
): AcReaction[] {
  return reactions
    .filter(r => {
      if (r.meleeOnly && attackKind === 'ranged') return false
      return total >= ac && total < ac + r.bonus
    })
    .sort((a, b) => b.bonus - a.bonus)
}
