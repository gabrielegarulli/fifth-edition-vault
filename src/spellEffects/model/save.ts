// Area spell saving throws, half-on-save damage, and push resolution (MYDND-322).

import type { Defence, HurtStrikes } from './attack'
import type { SaveAbility, SpellArea } from './area'
import { formatConditionOutcomes, type ConditionOutcome } from './condition'
import { coverName, type CoverKind } from './cover'
import { pushLine, type Pushed } from './push'
import type { TargetSave } from './targetSave'

/** Damage of one kind, rolled or taken. */
interface TypedAmount {
  amount: number
  type: string | null
}

interface Wound {
  dealt: number
  defence: Defence | null
  /** What each of two kinds met, as `resistant to fire`; `defence` alone could not say which. */
  defended?: string
  current: number
  max: number
}

/** An area's damage on one target: one strike, never critical, each kind of it meeting its own defence. */
async function hurtOnce(hurt: HurtStrikes, targetId: string, parts: readonly TypedAmount[]): Promise<Wound | null> {
  const wounds = await hurt(targetId, [{ parts: [...parts], critical: false }])
  if (!wounds || wounds.parts.length === 0) return null
  const { current, max } = wounds
  const dealt = wounds.parts.reduce((sum, part) => sum + part.dealt, 0)
  if (parts.length === 1) return { dealt, defence: wounds.parts[0].defence, current, max }
  const met = parts.flatMap(({ type }, i) => {
    const defence = wounds.parts[i]?.defence
    return defence ? [`${defence} to ${type ?? 'damage'}`] : []
  })
  return { dealt, defence: null, ...(met.length > 0 ? { defended: met.join(', ') } : {}), current, max }
}

/**
 * What each kind comes to once the save has left `taken` of the total. The
 * total is halved, not each kind, so two odd rolls lose nothing twice: 15 and
 * 15 leave 15, and the first kind keeps the odd point.
 */
function sharesOf(rolled: readonly TypedAmount[], taken: number): TypedAmount[] {
  const total = rolled.reduce((sum, part) => sum + part.amount, 0)
  if (taken === total) return [...rolled]
  const halves = rolled.map(part => Math.floor(part.amount / 2))
  const left = taken - halves.reduce((sum, half) => sum + half, 0)
  return rolled.map(({ type }, i) => ({ amount: halves[i] + (i === 0 ? left : 0), type }))
}

/**
 * Saving throws, half-on-save damage and area push resolution (MYDND-322).
 *
 * Pure, with rolls, hurt and push injected, so every branch (save, fail,
 * half damage, zero damage, immunity/resistance, unjudged token, Thunderwave
 * push) runs deterministically in plain Node.
 */

const FULL_NAME: Record<SaveAbility, string> = {
  STR: 'strength',
  DEX: 'dexterity',
  CON: 'constitution',
  INT: 'intelligence',
  WIS: 'wisdom',
  CHA: 'charisma',
}

const STAT_INDEX: Record<SaveAbility, number> = {
  STR: 0,
  DEX: 1,
  CON: 2,
  INT: 3,
  WIS: 4,
  CHA: 5,
}

const abilityMod = (score: number): number => Math.floor((score - 10) / 2)

/**
 * Reads a creature's saving throw modifier for `ability` from its linked note.
 *
 * Supports both:
 * - Bestiary ` ```statblock ` fences: explicit `saves:` list (`- dexterity: 5`),
 *   falling back to `stats: [STR, DEX, CON, INT, WIS, CHA]`.
 * - Player ` ```charsheet ` fences: `saves:` entry (`label: "DEX"` / `total: 4`),
 *   falling back to `abilities:` (`label: "DEX"` / `mod: 4`).
 */
export function saveModFromNote(note: string, ability: SaveAbility): number | null {
  const full = FULL_NAME[ability]

  // 1. Charsheet fence (` ```charsheet `): YAML list of `{ label, total }`.
  const charsheet = /```charsheet\r?\n([\s\S]*?)```/.exec(note)?.[1]
  if (charsheet) {
    const savesSection = /^saves:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(charsheet)?.[1] ?? ''
    const saveEntry = new RegExp(`-\\s+label:\\s*["']?${ability}["']?\\r?\\n(?:[ \\t]+(?!-\\s).+\\r?\\n)*?[ \\t]+total:\\s*([+-]?\\d+)`, 'i').exec(
      savesSection,
    )
    if (saveEntry) return Number(saveEntry[1])

    const abilitiesSection = /^abilities:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(charsheet)?.[1] ?? ''
    const abilityEntry = new RegExp(
      `-\\s+label:\\s*["']?${ability}["']?\\r?\\n(?:[ \\t]+(?!-\\s).+\\r?\\n)*?[ \\t]+mod:\\s*([+-]?\\d+)`,
      'i',
    ).exec(abilitiesSection)
    if (abilityEntry) return Number(abilityEntry[1])
  }

  // 2. Monster statblock fence (` ```statblock `, or bare statblock lines in tests).
  const statblock = /```statblock\r?\n([\s\S]*?)```/.exec(note)?.[1] ?? note

  const savesBlock = /^saves:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(statblock)?.[1] ?? ''
  const explicitSave = new RegExp(`^[ \\t]+-[ \\t]+${full}:\\s*["']?([+-]?\\d+)["']?`, 'im').exec(savesBlock)
  if (explicitSave) return Number(explicitSave[1])

  // Inline `saves: Dex +5, Wis +3` fallback for hand-written notes.
  const inlineSaves = /^saves:[ \t]+(.+)$/m.exec(statblock)?.[1] ?? ''
  const inlineMatch = new RegExp(`\\b(?:${full}|${ability})\\s*[: ]\\s*([+-]?\\d+)`, 'i').exec(inlineSaves)
  if (inlineMatch) return Number(inlineMatch[1])

  // Standard `stats: [10, 16, 12, 13, 17, 12]` array (1,373/1,373 lore bestiary notes).
  const statsMatch = /^stats:\s*\[\s*([^\]]+)\]/m.exec(statblock)
  if (statsMatch) {
    const scores = statsMatch[1].split(',').map(v => Number(v.trim()))
    const score = scores[STAT_INDEX[ability]]
    if (Number.isFinite(score)) return abilityMod(score)
  }

  return null
}

export interface SaveTarget extends TargetSave {
  id: string
  label: string
}

/** What a target's save came to. */
export interface JudgedSave {
  /** Null where a condition failed it with no roll. */
  roll: number | null
  saved: boolean
  failedBy: string | null
}

/** Rolls a target's save, or fails it outright (`target.fails`, MYDND-403); null where its modifier or the DC cannot be read. */
export async function judgeSave(
  target: SaveTarget,
  ability: SaveAbility,
  dc: number | null,
  rollSave: (target: SaveTarget, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>,
): Promise<JudgedSave | null> {
  if (target.fails) return { roll: null, saved: false, failedBy: target.fails }
  const rolled = dc === null || target.saveMod === null ? null : await rollSave(target, ability, dc)
  return dc === null || !rolled ? null : { roll: rolled.total, saved: rolled.total >= dc, failedBy: null }
}

/**
 * What the save leaves of the damage rolled. Evasion counts only where a
 * success would take half: nothing then, and half on a failure. A spell may
 * deal its damage on a success alone (`damage: 'success'`, MYDND-445).
 */
export function takenAfterSave(
  rolled: number,
  saved: boolean,
  target: TargetSave,
  { save, halfOnSave, damage }: Pick<SpellArea, 'save' | 'halfOnSave'> & { damage?: 'always' | 'success' },
): { taken: number; evaded: boolean } {
  if (damage === 'success') return { taken: saved ? rolled : 0, evaded: false }
  const half = Math.floor(rolled / 2)
  if (target.evades === true && save === 'DEX' && halfOnSave) return { taken: saved ? 0 : half, evaded: true }
  return { taken: !saved ? rolled : halfOnSave ? half : 0, evaded: false }
}

export interface SaveOutcome {
  id: string
  label: string
  roll: number | null
  saved: boolean | null
  /** The condition that failed the save with no roll, as `Paralyzed` (MYDND-403). */
  failedBy?: string
  /** Its Evasion took the damage down a step (MYDND-409). */
  evaded?: boolean
  /** The cover its save had. */
  cover?: CoverKind
  dealt: number
  defence: Defence | null
  /** What each kind met where the spell deals two, as `resistant to fire` (MYDND-441); `defence` is then null. */
  defended?: string
  hp: { current: number; max: number } | null
  pushed: Pushed | null
  /** Where a failed save pulled it, before any damage (Lightning Lure). */
  pulled?: Pushed
  /** It failed, and stands too far from the caster for the damage to reach. */
  outOfReach?: boolean
  /** Left above this many hit points by the damage, so the save was not asked (Banishing Smite). */
  sparedAbove?: number
  /** The ray it was struck by, or both, as `Red + Indigo` (Prismatic Spray, MYDND-418). */
  rays?: string
  /** Conditions applied or blocked by immunity on a failed save (MYDND-323). */
  conditions?: ConditionOutcome[]
}

export interface AreaCastResult {
  /** All of it, both kinds where there are two. */
  damageRolled: number | null
  /** The one kind's type; null where there are two. */
  damageType: string | null
  /** Each kind's roll, where there are two (MYDND-441). */
  kinds?: { total: number; type: string | null }[]
  dc: number | null
  ability: SaveAbility | null
  outcomes: SaveOutcome[]
}

/**
 * Resolves an area spell cast: rolls damage once, rolls each target's save
 * sequentially (never `Promise.all` — physical dice on Atlas), applies full or
 * half damage through `hurt` (which applies defences), and pushes failed saves
 * where `push` is provided (e.g. Thunderwave). A `pull` comes before the damage,
 * because Lightning Lure's lands only on what ends up beside the caster (`inReach`).
 *
 * A target a condition fails outright (`target.fails`, MYDND-403) is not rolled
 * for, and fails whether or not its modifier or the DC can be read.
 *
 * A smite's damage does not wait on the save (`damage: 'always'`), nor does one
 * that is the same on a success: it lands first, also on a target whose save cannot be read, and the save decides only
 * the rest. With no save at all, damage and conditions both simply land.
 *
 * Two kinds of damage (Flame Strike, MYDND-441) are two rolls and one strike:
 * the save halves their total, and each kind meets its own defence.
 *
 * An area's `unsaved` conditions do not wait on it either (MYDND-418): a target
 * that saved, or whose save cannot be read, is in the area all the same.
 */
export async function resolveAreaCast({
  spell,
  area,
  dc,
  damage,
  targets,
  rollDamage,
  rollSave,
  hurt,
  push,
  pull,
  inReach,
  conditions,
  inflict,
}: {
  spell: string
  area: Pick<SpellArea, 'save' | 'halfOnSave'> & { damage?: 'always' | 'success'; saveUpTo?: number; unsaved?: true }
  dc: number | null
  /** What it rolls; `extra` is a second kind that lands with it. */
  damage: { formula: string; type: string | null; extra?: { formula: string; type: string | null } } | null
  targets: readonly SaveTarget[]
  rollDamage: (formula: string, label: string, type: string | null) => Promise<{ total: number } | null>
  rollSave: (target: SaveTarget, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>
  /** One strike per target, never critical: an area's damage is not an attack (MYDND-412). */
  hurt: HurtStrikes
  push?: (targetId: string) => Pushed | null
  /** Moves a target that failed, before its damage. */
  pull?: (targetId: string) => Pushed | null
  /** Whether a target that failed is where the damage can reach it; absent, it always is. */
  inReach?: (targetId: string) => boolean
  /** Canonical lowercase conditions to inflict on a failed save, or on every target where there is no save or `area.unsaved` (MYDND-323). */
  conditions?: readonly string[]
  /** Applies conditions to a target token (checking immunities and syncing PC vitals). */
  inflict?: (targetId: string, conditions: readonly string[]) => Promise<ConditionOutcome[]>
}): Promise<AreaCastResult> {
  const rolled: TypedAmount[] = []
  for (const [i, part] of (damage ? [damage, ...(damage.extra ? [damage.extra] : [])] : []).entries()) {
    const result = await rollDamage(part.formula, `${spell} ${i === 0 ? 'damage' : 'extra damage'}`, part.type)
    if (result) rolled.push({ amount: result.total, type: part.type })
  }
  const damageRolled = rolled.length > 0 ? rolled.reduce((sum, part) => sum + part.amount, 0) : null
  const damageType = damage?.extra ? (rolled.length === 1 ? rolled[0].type : null) : (damage?.type ?? null)

  const outcomes: SaveOutcome[] = []
  const always = area.save !== null && area.damage === 'always'
  const imposeOn = (id: string): Promise<ConditionOutcome[]> =>
    conditions && conditions.length > 0 && inflict ? inflict(id, conditions) : Promise.resolve([])
  for (const target of targets) {
    if (area.save) {
      const first = always && damageRolled ? await hurtOnce(hurt, target.id, rolled) : null
      const unsaved: SaveOutcome = {
        id: target.id,
        label: target.label,
        roll: null,
        saved: null,
        dealt: always ? (first?.dealt ?? damageRolled ?? 0) : 0,
        defence: first?.defence ?? null,
        ...(first?.defended ? { defended: first.defended } : {}),
        hp: first ? { current: first.current, max: first.max } : null,
        pushed: null,
      }
      // A token with no hit points cannot say it was spared, so it is asked.
      if (area.saveUpTo !== undefined && first && first.current > area.saveUpTo) {
        outcomes.push({ ...unsaved, sparedAbove: area.saveUpTo })
        continue
      }
      const judged = await judgeSave(target, area.save, dc, rollSave)
      if (!judged) {
        const inflicted = area.unsaved ? await imposeOn(target.id) : []
        outcomes.push({ ...unsaved, ...(inflicted.length > 0 ? { conditions: inflicted } : {}) })
        continue
      }
      const { roll, saved, failedBy } = judged
      const pulled = !saved && pull ? pull(target.id) : null
      const outOfReach = !saved && damageRolled !== null && inReach !== undefined && !inReach(target.id)
      const { taken, evaded } =
        always || damageRolled === null ? { taken: damageRolled ?? 0, evaded: false } : takenAfterSave(damageRolled, saved, target, area)
      const rawAmount = outOfReach ? 0 : taken
      const wound = always ? first : rawAmount > 0 ? await hurtOnce(hurt, target.id, sharesOf(rolled, rawAmount)) : null
      const pushed = !saved && push ? push(target.id) : null
      const inflicted = !saved || area.unsaved ? await imposeOn(target.id) : []

      outcomes.push({
        id: target.id,
        label: target.label,
        roll,
        saved,
        ...(failedBy !== null ? { failedBy } : {}),
        ...(evaded ? { evaded } : {}),
        ...(target.cover && failedBy === null ? { cover: target.cover } : {}),
        dealt: wound?.dealt ?? rawAmount,
        defence: wound?.defence ?? null,
        ...(wound?.defended ? { defended: wound.defended } : {}),
        hp: wound ? { current: wound.current, max: wound.max } : null,
        pushed,
        ...(pulled ? { pulled } : {}),
        ...(outOfReach ? { outOfReach } : {}),
        ...(inflicted.length > 0 ? { conditions: inflicted } : {}),
      })
    } else {
      const rawAmount = damageRolled ?? 0
      const wound = rawAmount > 0 ? await hurtOnce(hurt, target.id, sharesOf(rolled, rawAmount)) : null
      const inflicted = await imposeOn(target.id)
      outcomes.push({
        id: target.id,
        label: target.label,
        roll: null,
        saved: null,
        dealt: wound?.dealt ?? rawAmount,
        defence: wound?.defence ?? null,
        ...(wound?.defended ? { defended: wound.defended } : {}),
        hp: wound ? { current: wound.current, max: wound.max } : null,
        pushed: null,
        ...(inflicted.length > 0 ? { conditions: inflicted } : {}),
      })
    }
  }

  return {
    damageRolled,
    damageType,
    ...(rolled.length > 1 ? { kinds: rolled.map(({ amount, type }) => ({ total: amount, type })) } : {}),
    dc,
    ability: area.save,
    outcomes,
  }
}

/** Readable one-notice summary of an area spell's saves, damage, defences and pushes. */
export function areaCastSummary(spell: string, result: AreaCastResult): string {
  const headerBits: string[] = []
  if (result.damageRolled !== null) {
    const said = (total: number, type: string | null): string => `${total} ${type ?? 'damage'}`
    headerBits.push(result.kinds?.map(kind => said(kind.total, kind.type)).join(' + ') ?? said(result.damageRolled, result.damageType))
  }
  if (result.ability && result.dc !== null) headerBits.push(`DC ${result.dc} ${result.ability}`)
  const head = headerBits.length > 0 ? `${spell} (${headerBits.join(', ')})` : spell

  if (result.outcomes.length === 0) return `${head}: no creatures in the area.`

  const lines = result.outcomes.map(o => {
    const parts: string[] = []
    if (result.ability && o.saved === null && o.sparedAbove === undefined) {
      const why = result.dc === null ? 'no spell save DC — resolve by hand' : 'no save modifier — resolve by hand'
      // What did not wait on the save has landed all the same, and is said.
      const took = o.hp ? `${o.hp.current}/${o.hp.max} HP` : o.dealt > 0 ? `${o.dealt} dmg` : null
      const landed = [o.rays, o.defended ?? o.defence, took, ...(o.conditions ? formatConditionOutcomes(o.conditions) : [])].filter(Boolean)
      return landed.length > 0 ? `${o.label} ${landed.join(' → ')}, ${why}` : `${o.label}: ${why}`
    }
    const by = o.failedBy ?? o.roll
    if (o.saved !== null && by !== null) {
      const state = o.saved ? 'saved' : 'failed'
      const notes = [by, o.rays ?? null, o.cover ? coverName(o.cover) : null, o.evaded ? 'Evasion' : null, o.defended ?? o.defence]
      parts.push(`${state} (${notes.filter(note => note !== null).join(', ')})`)
    } else if (o.defended ?? o.defence) {
      parts.push(o.defended ?? o.defence ?? '')
    }
    if (o.hp) {
      parts.push(o.hp.current > 0 ? `${o.hp.current}/${o.hp.max} HP` : '0 HP')
    } else if (o.dealt > 0) {
      parts.push(`${o.dealt} dmg`)
    } else if (o.outOfReach) {
      parts.push('too far away for the damage')
    }
    if (o.sparedAbove !== undefined) parts.push(`no save above ${o.sparedAbove} HP`)
    const condParts = o.conditions ? formatConditionOutcomes(o.conditions) : []
    if (condParts.length > 0) parts.push(condParts.join(', '))
    const main = [o.label, parts.join(' → ')].filter(Boolean).join(' ')
    if (o.pulled) return `${main}, ${pushLine(o.label, o.pulled, true)}`
    return o.pushed ? `${main}, ${pushLine(o.label, o.pushed)}` : main
  })

  return `${head}: ${lines.join('; ')}.`
}
