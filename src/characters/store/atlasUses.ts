// Limited uses shown on the spell or feature itself on the Atlas card: which
// entry of the lists carries which counter, and how the stamp names it.

import { nameKey } from '../../platform'
import type { CardUses } from '../model/atlasCardUses'
import type { AtlasUse } from './atlasCounters'
import { handWrittenLists, LISTS, restampedLists, SPELL_LISTS } from './atlasLists'

type Json = Record<string, unknown>
const isMap = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The "field" of a stamp line for uses on an entry. No template field goes by it. */
export const ENTRY_STAMP = 'ability'

/** The use and the entry a stamp line names; null for a line about a row of a block. */
export function readEntryStamp(line: unknown): { use: string; name: string } | null {
  const m = /^ability \d+ (.+?) = (.*)$/.exec(String(line))
  return m ? { use: m[1], name: m[2] } : null
}

/** An entry of one of the lists, by where it stands. */
interface Place {
  list: string
  at: number
  name: string
  counter: Json | null
}

/** Every entry of the lists, in the order the note has them. */
function placesOf(frontmatter: Json): Place[] {
  return LISTS.flatMap(list => {
    const entries = frontmatter[list]
    if (!Array.isArray(entries)) return []
    return (entries as unknown[]).flatMap((entry, at) =>
      isMap(entry) && typeof entry.name === 'string'
        ? [{ list, at, name: entry.name, counter: isMap(entry.counter) ? entry.counter : null }]
        : [],
    )
  })
}

/** The entries with uses, as counter rows named after their entry. */
export const entryRows = (frontmatter: Json): { name: string; used: unknown }[] =>
  placesOf(frontmatter).flatMap(({ name, counter }) => (counter ? [{ name, used: counter.used }] : []))

/** `Rage (Barbarian 1)` is Rage: a list says where a feature came from, a resource does not. */
const bareName = (name: string): string => nameKey(name.replace(/\s*\([^()]*\)\s*$/, ''))

const isSpellList = (list: string): boolean => (SPELL_LISTS as readonly string[]).includes(list)

/**
 * The entries uses may belong to, best first: a free cast's spell in its tab,
 * then the feature that gives it. **Not the feature when it gives several**
 * (Mystic Arcanum's one spell a level): one entry carries one counter, and it
 * could not say whose it is.
 */
function matchesOf({ row, use }: AtlasUse, places: readonly Place[], casts: ReadonlyMap<string, number>): Place[] {
  const feature = (name: string): Place[] => places.filter(p => !isSpellList(p.list) && bareName(p.name) === bareName(name))
  if (use.spellLevel === undefined) return feature(row.name)
  const tab = SPELL_LISTS[use.spellLevel]
  const spell = places.filter(p => p.list === tab && nameKey(p.name) === bareName(row.name))
  return use.label && casts.get(use.label) === 1 ? [...spell, ...feature(use.label)] : spell
}

/** What the card shows on its entries, and what is left for the counters block. */
export interface PlacedUses {
  frontmatter: Json
  /** The uses no entry carries. */
  left: AtlasUse[]
  /** A stamp line for each use an entry carries. */
  stamps: string[]
}

/**
 * The note with each use on the entry it belongs to, where the template draws
 * it there (MYDND-514).
 *
 * - **A list of the mirror's own** gets its counters afresh, on the first entry
 *   of the name, so a feature listed at three levels shows them once.
 * - **A list somebody wrote** keeps its order and its text. Only a counter
 *   already on the entry is brought up to date, its count and its maximum; none
 *   is added.
 * - **`card` null is a template this host cannot read** (the web build, a file
 *   outside Atlas's folder). The uses stay where the last write put them,
 *   which `before`, the stamp of that write, says.
 */
export function placeUses(frontmatter: Json, uses: readonly AtlasUse[], card: CardUses | null, before: readonly unknown[]): PlacedUses {
  const stamped = new Map(before.flatMap(line => readEntryStamp(line) ?? []).map(({ use, name }) => [use, name]))
  const theirs = new Set(handWrittenLists(frontmatter))
  const fm = { ...frontmatter }
  const lists = new Map<string, unknown[]>()
  const entriesOf = (list: string): unknown[] => {
    const copy = lists.get(list) ?? [...(fm[list] as unknown[])]
    lists.set(list, copy)
    fm[list] = copy
    return copy
  }

  // What a list of ours carries is the last write's, and is worked out again.
  const places = placesOf(frontmatter)
  for (const place of places) {
    if (!place.counter || theirs.has(place.list)) continue
    const entry = { ...(entriesOf(place.list)[place.at] as Json) }
    delete entry.counter
    entriesOf(place.list)[place.at] = entry
  }

  const casts = new Map<string, number>()
  for (const { use } of uses) if (use.label) casts.set(use.label, (casts.get(use.label) ?? 0) + 1)

  const taken = new Map<Place, string>()
  const left: AtlasUse[] = []
  for (const counter of uses) {
    const { row, use } = counter
    const { max, used, reset } = row
    const was = stamped.get(use.key)
    const drawn = (p: Place): boolean => (card ? card.has(p.list) : was === p.name)
    const matches = matchesOf(counter, places, casts)
    const kept = places.filter(p => theirs.has(p.list) && p.counter && drawn(p) && (p.name === was || matches.includes(p)))
    const mine = (card ? matches : places.filter(p => p.name === was)).find(p => !theirs.has(p.list) && drawn(p))
    const place = kept.find(p => !taken.has(p)) ?? mine
    const fits = place && !taken.has(place) && (theirs.has(place.list) || !card || card.get(place.list)?.has(reset ?? ''))
    if (!place || !fits) {
      left.push(counter)
      continue
    }
    const entry = entriesOf(place.list)[place.at] as Json
    entriesOf(place.list)[place.at] = {
      ...entry,
      // The rest somebody chose for it in Atlas is theirs too.
      counter: theirs.has(place.list) ? { ...place.counter, max, used } : { max, used, ...(reset ? { reset } : {}) },
    }
    taken.set(place, `${ENTRY_STAMP} ${used} ${use.key} = ${place.name}`)
  }

  return {
    frontmatter: restampedLists(fm, [...lists.keys()].filter(list => !theirs.has(list))),
    left,
    // In the order the note has them, which tells two entries of one name apart.
    stamps: places.flatMap(p => taken.get(p) ?? []),
  }
}
