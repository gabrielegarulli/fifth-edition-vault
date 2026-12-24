// Spell slots and what a rest gives back: the slots a sheet has by level, how many
// are left, and which use counters a Short Rest clears or part-restores.
import { combinedSlotMax, combinedSlotMaxFor } from '@vault/derive/casterProgression.js'
import { pactOnlySlotRanks } from '@vault/derive/shortRest.js'
import { restRecovery, type RestRecovery } from '../restRecovery'

import type { Sheet } from '../sheet/sheet'
import type { Vitals } from '../vitals'
import { risingSaveOf } from '../risingSave'
import { ordinarySpent, pactSpent, type PactSlots } from '../vitals/pactSlots'
import { isLocalId } from '../localId'

/**
 * Spell slots: how many a sheet has, and which ones a rest gives back
 * (MYDND-36).
 *
 * The slot *arithmetic* is `@vault/derive`'s `casterProgression.js` — the same
 * tables and the same multiclass rule the web Spell Panel reads. This file only
 * decides which input to hand it, because the two kinds of character know
 * different things about their classes:
 *
 * - **A Vault character** knows each class's `casterProgression` from its class
 *   note, which is authoritative and may belong to a homebrew class this module
 *   has never heard of. The projection asks `combinedSlotMaxFor` and writes the
 *   answer into the charsheet fence as `spell_slots`.
 * - **A D&D Beyond character** knows only class names. `combinedSlotMax` maps the
 *   standard ones to a progression, which is what the web app's DDB panel does
 *   too — D&D Beyond's own `spellSlots.available` reads 0 and is not trusted
 *   (see `src/characterModel/model/ddb/derive/`).
 */

export const MAX_RANK = 9

/** One class as the slot rules need it. `progression` is `'1'`, `'1/2'`, `'pact'`, … */
export interface CasterEntry {
  name: string
  level: number
  progression: string | null
}

const count = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/** `{1: 4, 2: 3}` → `[4, 3, 0, 0, 0, 0, 0, 0, 0]`. Keys may be numbers or strings, as YAML gives them. */
function toRankArray(map: unknown): number[] {
  const raw = map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {}
  return Array.from({ length: MAX_RANK }, (_, i) => count(raw[String(i + 1)]))
}

/** `[4, 3, 0, …]` → `{1: 4, 2: 3}`, the shape written into a fence. */
function toRankMap(max: readonly number[]): Record<string, number> {
  const out: Record<string, number> = {}
  max.forEach((n, i) => {
    if (n > 0) out[String(i + 1)] = n
  })
  return out
}

/** Slot maxima from explicit progressions — a Vault character's class notes. */
export function slotMapFor(entries: readonly CasterEntry[]): Record<string, number> {
  return toRankMap(toRankArray(combinedSlotMaxFor(entries)))
}

/** The same as an array, index `rank - 1`: what `highestRank` reads. */
export function slotTableRanks(entries: readonly CasterEntry[]): number[] {
  return toRankArray(slotMapFor(entries))
}

/**
 * The Pact Magic slots alone, `{3: 2}`, or null for a character with none
 * (MYDND-401). Already counted in `slotMapFor`'s total: this says which of them
 * a Short Rest gives back.
 */
export function pactMapFor(entries: readonly CasterEntry[]): Record<string, number> | null {
  const pact = slotMapFor(entries.filter(e => e.progression === 'pact'))
  return Object.keys(pact).length > 0 ? pact : null
}

/**
 * The ranks a short rest restores, from explicit progressions, for a reader
 * that does not know `pact_slots` (an older plugin, or a web build not yet
 * redeployed).
 *
 * `pactOnlySlotRanks` answers this from class *names*, which a homebrew pact
 * caster would fail. The rule is the same: every rank when Pact Magic is the
 * only source of slots, and none otherwise, because spent slots are counted per
 * rank and a mixed caster's spent pact slots cannot be told from the others.
 */
export function pactOnlyRanksFor(entries: readonly CasterEntry[]): number[] {
  const live = entries.filter(e => e.level > 0 && e.progression)
  if (!live.some(e => e.progression === 'pact')) return []
  const others = live.filter(e => e.progression !== 'pact')
  if (Object.keys(combinedSlotMaxFor(others)).length > 0) return []
  return Object.keys(slotMapFor(live)).map(Number)
}

/**
 * The classes a sheet names, read off its hit dice — `{label: 'Wizard',
 * formula: '5d6'}` is a Wizard 5.
 *
 * Both projections write one hit-dice line per class, labelled with the class
 * name, so this is the one place on a sheet that states class *and* level as
 * data rather than as the display string in `classes`.
 */
export function classesOfSheet(sheet: Sheet): { name: string; level: number }[] {
  const lines = Array.isArray(sheet.hit_dice) ? sheet.hit_dice : []
  return lines.flatMap(line => {
    const m = /^\s*(\d+)\s*d\s*\d+\s*$/i.exec(String(line?.formula ?? ''))
    const name = String(line?.label ?? '').trim()
    return m && name ? [{ name, level: parseInt(m[1], 10) }] : []
  })
}

/** Slot maxima for a D&D Beyond payload's classes, for the projection to write. */
export function slotMapForClassNames(classes: readonly { name: string; level: number }[]): Record<string, number> {
  return toRankMap(toRankArray(combinedSlotMax(classes)))
}

/**
 * `combinedSlotMax`'s own map from a D&D Beyond class name to its progression,
 * which `casterProgression.js` does not export. Needed only to hand
 * `combinedSlotMaxFor` a third caster beside them; `slots.test.ts` checks it
 * against `combinedSlotMax` at every level, so the two cannot drift apart.
 */
export const DDB_CLASS_PROGRESSION: Readonly<Record<string, string>> = {
  wizard: '1',
  cleric: '1',
  druid: '1',
  bard: '1',
  sorcerer: '1',
  paladin: '1/2',
  ranger: '1/2',
  artificer: 'artificer',
  warlock: 'pact',
}

/**
 * Slot maxima for a D&D Beyond payload, **third casters included** (MYDND-139).
 *
 * `casterProgression.js` leaves the Eldritch Knight and the Arcane Trickster
 * out because they cannot be told from a class name. They can be told from the
 * payload: the class row says `canCastSpells: false` and its subclass says
 * `true`. Measured 2026-11-02 on the 25 public Disposable Heroes payloads: both
 * Eldritch Knights (Zamar, a Fighter 16, and Brammand, EK 6 / Cleric 10) carry
 * it, and Gibbs, a Soulknife, does not, although his Rogue row's spell rules
 * carry the Arcane Trickster's divisor of 3. So the subclass flag is the
 * signal, and the divisor is not.
 *
 * **A 2024 Paladin or Ranger too** (MYDND-394): its name is the 2014 class's,
 * so `halfCaster2024`, read off the class's own spell rules, moves a `'1/2'`
 * onto `'1/2-2024'`: two slots at level 1, and half its levels rounded up in a
 * multiclass.
 */
export function slotMapForDdbClasses(classes: readonly DdbSlotClass[]): Record<string, number> {
  return slotMapFor(ddbCasterEntries(classes))
}

/** A D&D Beyond class as the slot rules need it. */
export interface DdbSlotClass {
  name: string
  level: number
  subclassCasts?: boolean
  halfCaster2024?: boolean
}

/** The same classes with their progressions, so every slot rule reads one answer. */
export function ddbCasterEntries(classes: readonly DdbSlotClass[]): CasterEntry[] {
  return classes.map(c => {
    const named = DDB_CLASS_PROGRESSION[c.name.toLowerCase()] ?? null
    const progression = c.subclassCasts ? '1/3' : named === '1/2' && c.halfCaster2024 ? '1/2-2024' : named
    return { name: c.name, level: c.level, progression }
  })
}

export function pactOnlyRanksForClassNames(classes: readonly { name: string; level: number }[]): number[] {
  return (pactOnlySlotRanks(classes)).slice().sort((a, b) => a - b)
}

export interface SlotTable {
  /** Index `rank - 1`. Always nine long. Every slot, pact ones included. */
  max: number[]
  /** The same without the pact slots (MYDND-401). */
  ordinary: number[]
  /**
   * The Pact Magic slots among them, or null: none, or a Vault note projected
   * before `pact_slots`, which keeps counting them together until a rebuild.
   */
  pact: PactSlots | null
  /**
   * `'sheet'` when the fence states it; `'classes'` when a D&D Beyond note
   * projected before MYDND-36 had it worked out from its hit dice on read.
   */
  from: 'sheet' | 'classes'
}

/**
 * A sheet's slot maxima, or `null` when they cannot be known without a rebuild.
 *
 * **A Vault character without `spell_slots` gets `null`, not a guess.** Its
 * classes may be homebrew, which the name map does not know, and a wrong slot
 * count at the table is worse than a prompt to rebuild. A D&D Beyond note gets
 * the answer its next re-sync would write, but for a 2024 Paladin or Ranger:
 * the hit dice carry only a name, which is the 2014 class's, so it reads the
 * 2014 table until that re-sync reads the payload's spell rules (MYDND-394).
 */
export function slotTable(sheet: Sheet): SlotTable | null {
  const raw = sheet.spell_slots
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return split(toRankArray(raw), pactOf(sheet), 'sheet')
  if (isLocalId(sheet.ddb_id)) return null
  return split(toRankArray(combinedSlotMax(classesOfSheet(sheet))), pactOf(sheet), 'classes')
}

/** One kind of slot at one rank, and how many are left. */
export interface SlotCount {
  rank: number
  max: number
  left: number
  /** Set on the Pact Magic slots, which are spent and given back apart (MYDND-401). */
  pact: PactSlots | null
}

/**
 * Every slot the character has against what it has spent, by rank, the pact
 * slots before the ordinary ones of their rank: the order they are worth
 * spending in, since a Short Rest brings them back.
 */
export function slotCounts(table: SlotTable | null, vitals: Vitals): SlotCount[] {
  if (!table) return []
  const { pact } = table
  return table.ordinary.flatMap((max, i): SlotCount[] => {
    const rank = i + 1
    return [
      ...(pact?.rank === rank ? [{ rank, max: pact.max, left: pact.max - pactSpent(vitals, pact), pact }] : []),
      ...(max > 0 ? [{ rank, max, left: Math.max(0, max - ordinarySpent(vitals, rank, pact)), pact: null }] : []),
    ]
  })
}

/**
 * The pact slots a sheet states, or — for a D&D Beyond note, whose class names
 * are the standard ones — its Warlock levels' own, so a Warlock imported before
 * `pact_slots` needs no re-sync.
 */
function pactOf(sheet: Sheet): number[] | null {
  const raw = sheet.pact_slots
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return toRankArray(raw)
  if (isLocalId(sheet.ddb_id)) return null
  return toRankArray(pactMapFor(ddbCasterEntries(classesOfSheet(sheet))))
}

/** The table with its pact slots told apart. Never more of them than the total says there are. */
function split(max: number[], pactMax: readonly number[] | null, from: SlotTable['from']): SlotTable {
  const rank = highestRank(pactMax ?? [])
  const count = rank > 0 ? Math.min(pactMax?.[rank - 1] ?? 0, max[rank - 1]) : 0
  if (count === 0) return { max, ordinary: max, pact: null, from }
  const ordinary = max.map((n, i) => (i === rank - 1 ? n - count : n))
  return { max, ordinary, pact: { rank, max: count, ordinary: ordinary[rank - 1] }, from }
}

/** The highest rank with a slot, or 0. */
export function highestRank(max: readonly number[]): number {
  for (let i = max.length - 1; i >= 0; i -= 1) if (max[i] > 0) return i + 1
  return 0
}

/** What a short rest gives back — handed to `vitals.shortRest`. */
export interface ShortRestPlan extends RestRecovery {
  slotRanks: number[]
  /** The Pact Magic slots, which all come back (MYDND-401). */
  pact: PactSlots | null
  useKeys: string[]
  /** Uses handed back on a long-rest pool — Rage's one (MYDND-47). */
  regain: Record<string, number>
}

/**
 * The short-rest half of `@vault/derive`'s `shortRestPlan`, for what this plugin
 * tracks: pact slots, and free casts that recover on a short rest.
 */
export function shortRestPlan(sheet: Sheet | null | undefined): ShortRestPlan {
  if (!sheet) return { slotRanks: [], pact: null, useKeys: [], regain: {} }
  const stated = sheet.short_rest_slot_ranks
  const slotRanks = Array.isArray(stated)
    ? stated.map(count).filter(n => n >= 1 && n <= MAX_RANK)
    : isLocalId(sheet.ddb_id)
      ? []
      : pactOnlyRanksForClassNames(classesOfSheet(sheet))
  const useKeys = (Array.isArray(sheet.free_cast_spells) ? sheet.free_cast_spells : [])
    .filter(f => f?.resets === 'short_rest' && typeof f.key === 'string')
    .map(f => f.key)
  // Class resources (MYDND-47): a short-rest pool comes back whole; a long-rest
  // pool may hand back a few — `@vault/derive`'s `shortRestPlan` rule.
  const resources = Array.isArray(sheet.class_resources) ? sheet.class_resources : []
  const regain: Record<string, number> = {}
  for (const r of resources) {
    if (typeof r?.key !== 'string') continue
    if (r.resets === 'short_rest') useKeys.push(r.key)
    else if ((r.short_rest_regain ?? 0) > 0) regain[r.key] = r.short_rest_regain as number
  }
  // Relentless Rage's DC goes back to 10 on either rest (MYDND-406).
  const rising = risingSaveOf(sheet, classesOfSheet(sheet))
  if (rising) useKeys.push(rising.key)
  return { slotRanks, pact: slotTable(sheet)?.pact ?? null, useKeys, regain, ...restRecovery(sheet, 'short_rest') }
}
