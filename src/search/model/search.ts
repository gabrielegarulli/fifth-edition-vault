// The vault search's matching and ranking (MYDND-334): what a query finds,
// in what order, and how many of each kind.

import type { CatalogKey } from '../../compendium'
import type { LinkUse } from './appliedBy'

/**
 * Every kind of thing the search finds, in the order the type chips list them.
 * The ten rules readers and the three MYDND-330/332 added; a harvested component
 * and a cooking recipe, which only an extension supplies (MYDND-353); then what
 * is not a rules note: a page, a character, a session note, a note builder.
 */
export const SEARCH_KINDS = [
  'spell',
  'monster',
  'magicItem',
  'item',
  'feat',
  'class',
  'subclass',
  'species',
  'background',
  'condition',
  'disease',
  'optionalFeature',
  'language',
  'component',
  'recipe',
  'character',
  'session',
  'page',
  'builder',
] as const

export type SearchKind = (typeof SEARCH_KINDS)[number]

export const KIND_LABELS: Record<SearchKind, string> = {
  spell: 'Spell',
  monster: 'Monster',
  magicItem: 'Magic item',
  item: 'Item',
  feat: 'Feat',
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  background: 'Background',
  condition: 'Condition',
  disease: 'Disease',
  optionalFeature: 'Optional feature',
  language: 'Language',
  component: 'Component',
  recipe: 'Recipe',
  character: 'Character',
  session: 'Session note',
  page: 'Page',
  builder: 'Builder',
}

/**
 * `spell: fire` narrows to one kind. Singular and plural both, and the words a
 * player reaches for (`go:` for a page, `pc:` for a character). A word that is
 * not here is searched for as typed, colon and all.
 */
export const KIND_PREFIXES: Readonly<Record<string, SearchKind>> = {
  spell: 'spell',
  spells: 'spell',
  monster: 'monster',
  monsters: 'monster',
  creature: 'monster',
  magic: 'magicItem',
  'magic-item': 'magicItem',
  item: 'item',
  items: 'item',
  feat: 'feat',
  feats: 'feat',
  class: 'class',
  classes: 'class',
  subclass: 'subclass',
  subclasses: 'subclass',
  species: 'species',
  race: 'species',
  background: 'background',
  backgrounds: 'background',
  condition: 'condition',
  conditions: 'condition',
  disease: 'disease',
  diseases: 'disease',
  feature: 'optionalFeature',
  language: 'language',
  languages: 'language',
  component: 'component',
  components: 'component',
  part: 'component',
  parts: 'component',
  recipe: 'recipe',
  recipes: 'recipe',
  cook: 'recipe',
  character: 'character',
  characters: 'character',
  pc: 'character',
  session: 'session',
  note: 'session',
  notes: 'session',
  page: 'page',
  go: 'page',
  builder: 'builder',
  new: 'builder',
}

/** An entry's key: `<kind>:<id>`, so another domain can name a catalog row's entry. */
export function entryKey(kind: SearchKind, id: string): string {
  return `${kind}:${id}`
}

/** One thing the search can find, whatever it is. */
export interface SearchEntry {
  /** Unique across every kind: `<kind>:<id>`. */
  key: string
  kind: SearchKind
  name: string
  /** The line under the name: a spell's level and school, a monster's CR. */
  sub: string
  /** More words it is found by but does not show: aliases, classes, tags. */
  terms: string
  /** Where its main action goes, a route in the pane. */
  route: string
  /** The note it came from, when it is one; the preview reads and opens it. */
  notePath: string | null
  /** A rules note's catalog and id, so the preview can read its prose. */
  catalog?: { key: CatalogKey; id: string }
  /** Lines the preview shows for an entry with no note: a component's DCs, a recipe's slots. */
  details?: readonly string[]
}

/**
 * What a row that follows the anchor does with it: links a condition
 * (`LinkUse`), or, for a component, is made from it, cooked with it, or
 * yields it (MYDND-353).
 */
export type Relation = LinkUse | 'madeFrom' | 'cookedWith' | 'yields'

/** Every relation, in the order its rows follow the names. */
export const RELATIONS: readonly Relation[] = ['applies', 'counters', 'mentions', 'madeFrom', 'cookedWith', 'yields']

/** The rows that link the anchor, a list per relation, in the order they are shown. */
export type LinkedGroups = readonly { use: Relation; entries: readonly SearchEntry[] }[]

export interface ParsedQuery {
  /** The kind a `kind:` prefix narrows to, or `null`. */
  prefix: SearchKind | null
  /** What is left to match, lower-cased and trimmed. */
  text: string
}

export function parseQuery(query: string): ParsedQuery {
  const raw = query.trim()
  const m = /^([a-z-]+):\s*(.*)$/i.exec(raw)
  const prefix = m ? (KIND_PREFIXES[m[1].toLowerCase()] ?? null) : null
  return { prefix, text: (prefix && m ? m[2] : raw).trim().toLowerCase() }
}

/**
 * How well an entry's name answers the text: 3 starts with it, 2 has it at a
 * word's start, 1 has it anywhere in the name, 0 only in the other fields.
 * `-1` is no match at all.
 */
export function rank(entry: SearchEntry, text: string): number {
  if (!text) return 0
  const name = entry.name.toLowerCase()
  if (name.startsWith(text)) return 3
  const at = name.indexOf(text)
  if (at > 0 && /[^a-z0-9]/.test(name[at - 1])) return 2
  if (at >= 0) return 1
  return `${entry.sub} ${entry.terms}`.toLowerCase().includes(text) ? 0 : -1
}

export interface SearchResult {
  parsed: ParsedQuery
  /**
   * Every match of the query and its prefix, best first, before the chip: the
   * names, then what applies the condition the query names (`anchor`).
   */
  matches: SearchEntry[]
  /** The condition, disease or component the query names, whose links follow the names. */
  anchor: SearchEntry | null
  /** For a row there because it links `anchor`: what it does with it. */
  relations: ReadonlyMap<string, Relation>
  /** How many of each kind matched, in `SEARCH_KINDS` order, the empty left out. */
  counts: { kind: SearchKind; count: number }[]
  /** The chip in force: the one asked for if it has any, else `null` for All. */
  active: SearchKind | null
  /** What the list shows: `matches`, narrowed to `active`. */
  results: SearchEntry[]
}

/**
 * Runs a query over the entries. An empty query (a prefix alone is not empty:
 * `spell:` lists every spell) finds nothing, because Home without a query is
 * the box alone.
 */
export function searchEntries(
  entries: readonly SearchEntry[],
  query: string,
  kind: SearchKind | null = null,
  /** What links `anchorOf(entries, query)`, once read; `null` while it is not. */
  linked: LinkedGroups | null = null,
): SearchResult {
  const parsed = parseQuery(query)
  const empty = { parsed, matches: [], anchor: null, relations: new Map<string, Relation>(), counts: [], active: null, results: [] }
  if (!query.trim()) return empty
  if (!parsed.prefix && !parsed.text) return empty

  const scored: { entry: SearchEntry; score: number }[] = []
  for (const entry of entries) {
    if (parsed.prefix && entry.kind !== parsed.prefix) continue
    const score = rank(entry, parsed.text)
    if (score >= 0) scored.push({ entry, score })
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.name.length - b.entry.name.length ||
      a.entry.name.localeCompare(b.entry.name) ||
      SEARCH_KINDS.indexOf(a.entry.kind) - SEARCH_KINDS.indexOf(b.entry.kind),
  )
  const named = scored.map(s => s.entry)

  // After the names, what links the anchor the query names, a group at a time
  // (applies, counters, mentions for a condition), each row once, under the
  // same prefix as the names.
  const anchor = anchorOf(entries, query)
  const relations = new Map<string, Relation>()
  const related: SearchEntry[] = []
  if (anchor && linked) {
    const seen = new Set(named.map(e => e.key))
    for (const { use, entries: list } of linked) {
      for (const e of list) {
        if (seen.has(e.key) || (parsed.prefix && e.kind !== parsed.prefix)) continue
        seen.add(e.key)
        relations.set(e.key, use)
        related.push(e)
      }
    }
  }
  const matches = [...named, ...related]

  const tally = new Map<SearchKind, number>()
  for (const e of matches) tally.set(e.kind, (tally.get(e.kind) ?? 0) + 1)
  const counts = SEARCH_KINDS.filter(k => tally.has(k)).map(k => ({ kind: k, count: tally.get(k)! }))
  const active = kind && tally.has(kind) ? kind : null
  return { parsed, matches, anchor, relations, counts, active, results: active ? matches.filter(e => e.kind === active) : matches }
}

/** The kinds a query can name to list what links them. */
const ANCHOR_KINDS: ReadonlySet<SearchKind> = new Set<SearchKind>(['condition', 'disease', 'component'])

/**
 * The condition, disease or component a query names, so the results can go on
 * to what links it: one whose name starts with the text, three letters at
 * least ("stun" is Stunned; "p" names nothing), the shortest if several do. The
 * `kind:` prefix is not applied: `spell: stunned` lists the spells that stun,
 * and `magic: heart` the magic items a heart makes.
 */
export function anchorOf(entries: readonly SearchEntry[], query: string): SearchEntry | null {
  const { text } = parseQuery(query)
  if (text.length < 3) return null
  let best: SearchEntry | null = null
  for (const e of entries) {
    if (!ANCHOR_KINDS.has(e.kind) || !e.name.toLowerCase().startsWith(text)) continue
    if (!best || e.name.length < best.name.length) best = e
  }
  return best
}

/** The name cut around the first match of `text`, for a highlight. */
export function splitMatch(name: string, text: string): { pre: string; hit: string; post: string } {
  const at = text ? name.toLowerCase().indexOf(text) : -1
  if (at < 0) return { pre: name, hit: '', post: '' }
  return { pre: name.slice(0, at), hit: name.slice(at, at + text.length), post: name.slice(at + text.length) }
}

/**
 * The chip Alt+← / Alt+→ moves to: All, then each kind with a match, wrapping.
 * `null` is All.
 */
export function stepKind(counts: SearchResult['counts'], active: SearchKind | null, by: 1 | -1): SearchKind | null {
  const ring: (SearchKind | null)[] = [null, ...counts.map(c => c.kind)]
  const at = Math.max(0, ring.indexOf(active))
  return ring[(at + by + ring.length) % ring.length]
}
