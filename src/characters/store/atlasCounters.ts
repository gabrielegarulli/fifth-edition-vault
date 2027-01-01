// The counters on the Atlas card (slots, resources, hit dice, death saves,
// Inspiration, and the uses on a single entry): what the mirror writes, and a
// press on one read back.

import {
  extractVitalsForWrite,
  seedFromSheet,
  settlePact,
  type Sheet,
  slotCounts,
  slotTable,
  type Vitals,
  writeVitalsToNote,
} from '../../characterModel'
import { parseNote } from '../../platform'
import { REST_BUTTON } from '../model/atlasCardUses'
import { ENTRY_STAMP, entryRows, readEntryStamp } from './atlasUses'

/**
 * What the mirror last wrote in each counter row, as `<field> <used> <name>`
 * lines (MYDND-436, ADR 0016).
 *
 * A row whose count is no longer its line's was pressed in Atlas: on the card,
 * in a player's book, or by a rest there. One that still matches was not,
 * whatever else in the note moved, so a `vault-vitals` fence changed by a Sync
 * or by hand is never undone by the card's older copy.
 *
 * The uses on an entry of a list are `ability <used> <key> = <entry name>`
 * (MYDND-514, `atlasUses.ts`).
 */
export const COUNTERS_STAMP_KEY = 'vc_atlas_counters'

/** The block that holds every feature's uses the card does not show on the feature. */
export const USES_FIELD = 'class_resources'

/** A counter row as Atlas's Counters field holds it. */
export interface CounterRow {
  name: string
  max: number
  used: number
  /** The rest button that gives the uses back. */
  reset?: string
}

/**
 * One row, and what a count on it is in `vault-vitals`. One list for writing
 * and reading back, so no row is written that the fold does not know.
 */
export interface AtlasCounter {
  field: string
  row: CounterRow
  /** The vitals with this many of the row's uses spent. */
  spent: (vitals: Vitals, used: number) => Vitals
  /** For uses counted in `feature_uses_used`, which an entry may carry instead of the block. */
  use?: {
    key: string
    /** A free cast's spell level; the row is a feature's own uses without it. */
    spellLevel?: number
    /** The feature that gives a free cast. */
    label?: string
  }
}

/** An `AtlasCounter` for uses that belong to one feature or spell. */
export type AtlasUse = AtlasCounter & { use: NonNullable<AtlasCounter['use']> }

const nonNegative = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)

function ordinal(n: number): string {
  return `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`
}

/** The counts with one of them set; nothing spent is no key, as the vitals' own transforms leave it. */
function withCount(counts: Record<string, number>, key: string, used: number): Record<string, number> {
  const next = { ...counts }
  if (used > 0) next[key] = used
  else delete next[key]
  return next
}

/** A counter of `feature_uses_used`, as a row of the block; none for a feature with no uses. */
function resourceRows(name: string, uses: unknown, resets: string | null | undefined, vitals: Vitals, use: AtlasUse['use']): AtlasUse[] {
  const max = nonNegative(uses)
  if (max === 0) return []
  const reset = resets === 'short_rest' || resets === 'long_rest' ? REST_BUTTON[resets] : undefined
  const used = Math.min(max, nonNegative(vitals.featureUsesUsed[use.key]))
  return [
    {
      field: USES_FIELD,
      row: { name, max, used, ...(reset ? { reset } : {}) },
      spent: (v, n) => ({ ...v, featureUsesUsed: withCount(v.featureUsesUsed, use.key, n) }),
      use,
    },
  ]
}

/**
 * The spells cast without a slot that have uses to spend (Mystic Arcanum,
 * Signature Spells). Apart from `atlasCounters`, because a template that shows
 * no uses on its entries never had a row for them (MYDND-514).
 */
export function freeCastUses(sheet: Sheet, vitals: Vitals): AtlasUse[] {
  const known = new Set((sheet.class_resources ?? []).map(r => r.key))
  return (sheet.free_cast_spells ?? [])
    .filter(f => !known.has(f.key))
    .flatMap(f => resourceRows(`${f.name} (${f.label})`, f.uses, f.resets, vitals, { key: f.key, spellLevel: f.level, label: f.label }))
}

/** Every counter row of a character, in the order the card shows them. */
export function atlasCounters(sheet: Sheet, vitals: Vitals): AtlasCounter[] {
  const out: AtlasCounter[] = []
  const add = (field: string, name: string, max: number, used: number, spent: AtlasCounter['spent']): void => {
    out.push({ field, row: { name, max, used: Math.min(max, nonNegative(used)) }, spent })
  }

  // Full while it is held.
  add('heroic_inspiration', 'Inspiration', 1, vitals.heroicInspiration ? 0 : 1, (v, used) => ({ ...v, heroicInspiration: used === 0 }))

  for (const { label, formula } of sheet.hit_dice ?? []) {
    const m = /^\s*(\d+)\s*d\s*(\d+)\s*$/i.exec(String(formula ?? ''))
    const total = m ? parseInt(m[1], 10) : 0
    if (!m || total === 0) continue
    add('hit_dice_pool', label ? `d${m[2]} (${label})` : `d${m[2]}`, total, vitals.hitDiceSpent[label] ?? 0, (v, used) => ({
      ...v,
      hitDiceSpent: withCount(v.hitDiceSpent, label, used),
    }))
  }

  add('death_save_success', 'Success', 3, vitals.deathSaves.successes, (v, used) => ({ ...v, deathSaves: { ...v.deathSaves, successes: used } }))
  // Killed outright shows as three failures, the card's only way to say dead
  // (MYDND-501); one taken back there undoes the death, as the sheet's Clear does.
  add('death_save_failure', 'Failure', 3, vitals.instantDeath ? 3 : vitals.deathSaves.failures, (v, used) => ({
    ...v,
    deathSaves: { ...v.deathSaves, failures: used },
    instantDeath: v.instantDeath && used >= 3,
  }))

  for (const r of sheet.class_resources ?? []) out.push(...resourceRows(r.name, r.uses, r.resets, vitals, { key: r.key }))

  // Only what the fence states: a note from before slots mirrors none.
  const slots = sheet.spell_slots ? slotCounts(slotTable(sheet), vitals) : []
  const mixed = slots.some(s => !s.pact)
  const pact = slots.find(s => s.pact)?.pact
  for (const s of slots) {
    add('slots', `${ordinal(s.rank)} level${s.pact && mixed ? ' (Pact)' : ''}`, s.max, s.max - s.left, (v, used) => {
      // An old note counts both kinds together; told apart before one changes.
      const settled = settlePact(v, pact)
      return s.pact ? { ...settled, pactSlotsUsed: used } : { ...settled, spellSlotsUsed: withCount(settled.spellSlotsUsed, String(s.rank), used) }
    })
  }
  return out
}

/** The rows of one counter field, as the mirror writes them. */
export const rowsOf = (counters: readonly AtlasCounter[], field: string): CounterRow[] =>
  counters.filter(c => c.field === field).map(c => c.row)

export const stampOf = (counters: readonly AtlasCounter[]): string[] =>
  counters.map(({ field, row }) => `${field} ${row.used} ${row.name}`)

/** Two rows of one field can share a name (a class twice); the nth of a name is the nth. */
function numbered(): (field: string, name: string) => string {
  const seen = new Map<string, number>()
  return (field, name) => {
    const key = `${field} ${name}`
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return `${key}#${n}`
  }
}

/**
 * The rows pressed in Atlas since the mirror wrote them, by row, and by how
 * many uses. Empty for a note with no stamp: one the mirror last wrote before
 * MYDND-436, or never.
 */
function presses(frontmatter: Record<string, unknown>): Map<string, number> {
  const out = new Map<string, number>()
  const stamp = frontmatter[COUNTERS_STAMP_KEY]
  if (!Array.isArray(stamp)) return out

  const written = new Map<string, number>()
  const fields = new Set<string>()
  const lineKey = numbered()
  for (const line of stamp as unknown[]) {
    const entry = readEntryStamp(line)
    const m = /^(\S+) (\d+) (.*)$/.exec(String(line))
    if (!m) continue
    fields.add(m[1])
    written.set(lineKey(m[1], entry ? entry.name : m[3]), Number(m[2]))
  }

  const rowKey = numbered()
  for (const field of fields) {
    // An entry's uses are looked for in every list: a player may have moved it.
    const rows = field === ENTRY_STAMP ? entryRows(frontmatter) : frontmatter[field]
    if (!Array.isArray(rows)) continue
    for (const row of rows as unknown[]) {
      if (!row || typeof row !== 'object') continue
      const { name, used } = row as Partial<Record<keyof CounterRow, unknown>>
      if (typeof name !== 'string') continue
      const key = rowKey(field, name)
      const was = written.get(key)
      // Atlas reads a row without `used` as none used.
      if (was !== undefined && nonNegative(used) !== was) out.set(key, nonNegative(used) - was)
    }
  }
  return out
}

/** What was pressed in Atlas and is not folded yet, as one string; empty when nothing was. */
export const pressedCounters = (frontmatter: Record<string, unknown>): string =>
  [...presses(frontmatter)].map(([key, by]) => `${key} ${by}`).join('\n')

/**
 * The note with each row pressed in Atlas counted in `vault-vitals`, or the
 * note as it is when none was. Pure, so it runs inside the write that follows
 * it and the mirror after it stamps the rows again: one file write.
 *
 * **By how much a row moved, not to what it says.** A Sync may have spent a
 * slot in the fence since the card was drawn, and the card's count knows only
 * its own press.
 *
 * `updatedAt` is taken by the caller, outside the write: `Vault.process` may
 * run a transform twice.
 */
export function foldAtlasCounters(markdown: string, readSheet: (markdown: string) => Sheet | null, updatedAt: string, where?: string): string {
  if (!markdown.includes(COUNTERS_STAMP_KEY)) return markdown
  const { frontmatter } = parseNote(markdown)
  const pressed = presses(frontmatter)
  if (pressed.size === 0) return markdown
  const sheet = readSheet(markdown)
  if (!sheet) return markdown

  const before = seedFromSheet(extractVitalsForWrite(markdown, where), sheet)
  let next = before
  const key = numbered()
  const press = ({ row, spent }: AtlasCounter, by: number | undefined): void => {
    if (by !== undefined) next = spent(next, Math.max(0, Math.min(row.max, row.used + by)))
  }
  const counters = [...atlasCounters(sheet, before), ...freeCastUses(sheet, before)]
  const onEntries = (frontmatter[COUNTERS_STAMP_KEY] as unknown[]).flatMap(line => readEntryStamp(line) ?? [])
  for (const { use, name } of onEntries) {
    const by = pressed.get(key(ENTRY_STAMP, name))
    const counter = counters.find(c => c.use?.key === use)
    if (counter) press(counter, by)
  }
  // Uses on an entry have no row in the block, so they do not count as one there.
  const moved = new Set(onEntries.map(e => e.use))
  for (const counter of counters) {
    if (counter.use && moved.has(counter.use.key)) continue
    press(counter, pressed.get(key(counter.field, counter.row.name)))
  }
  return next === before ? markdown : writeVitalsToNote(markdown, next, updatedAt)
}
