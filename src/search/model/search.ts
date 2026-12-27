// The vault search's matching and ranking (MYDND-334): what a query finds,
// in what order, and how many of each kind.

import type { CatalogKey } from '../../compendium'
import type { LinkUse } from './appliedBy'

/**
 * Every kind of thing the search finds, in the order the type chips list them.
 * The ten rules readers and the three MYDND-330/332 added, with what is inside a
 * class and a species (MYDND-423); the rules glossary and
 * the words it defines (MYDND-421); a harvested component, a cooking recipe
 * and a crafting quirk, which only an extension supplies (MYDND-353, MYDND-424); then what
 * is not a rules note: a character, a saved encounter (MYDND-425), a session
 * note, a page, a note builder.
 */
export const SEARCH_KINDS = [
  'spell',
  'monster',
  'magicItem',
  'item',
  'feat',
  'class',
  'subclass',
  'classFeature',
  'species',
  'trait',
  'background',
  'condition',
  'disease',
  'optionalFeature',
  'language',
  'rule',
  'mastery',
  'property',
  'damageType',
  'component',
  'recipe',
  'quirk',
  'character',
  'encounter',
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
  classFeature: 'Class feature',
  species: 'Species',
  trait: 'Species trait',
  background: 'Background',
  condition: 'Condition',
  disease: 'Disease',
  optionalFeature: 'Optional feature',
  language: 'Language',
  rule: 'Rule',
  mastery: 'Weapon mastery',
  property: 'Weapon property',
  damageType: 'Damage type',
  component: 'Component',
  recipe: 'Recipe',
  quirk: 'Quirk',
  character: 'Character',
  encounter: 'Encounter',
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
  feature: 'classFeature',
  features: 'classFeature',
  trait: 'trait',
  traits: 'trait',
  optional: 'optionalFeature',
  language: 'language',
  languages: 'language',
  rule: 'rule',
  rules: 'rule',
  mastery: 'mastery',
  masteries: 'mastery',
  property: 'property',
  properties: 'property',
  damage: 'damageType',
  component: 'component',
  components: 'component',
  part: 'component',
  parts: 'component',
  recipe: 'recipe',
  recipes: 'recipe',
  cook: 'recipe',
  quirk: 'quirk',
  quirks: 'quirk',
  character: 'character',
  characters: 'character',
  pc: 'character',
  encounter: 'encounter',
  encounters: 'encounter',
  preset: 'encounter',
  presets: 'encounter',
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
  /**
   * A note about it that this vault may not have: the preview offers it only
   * when the file is there. A quirk's, written by an export (MYDND-424).
   */
  noteIfAny?: string
  /**
   * A rules note's catalog and id, so the preview can read its prose. `part`
   * is one named part of that note's fence, for an entry that is not the whole
   * note: Vex, in Weapon Mastery Properties (MYDND-421); Sneak Attack, in Rogue.
   */
  catalog?: { key: CatalogKey; id: string; part?: string }
  /**
   * Lines the preview shows for an entry with no note, or whose note says
   * nothing: an encounter's foes, a component's DCs, a recipe's slots, a quirk's effect, a mastery's cue.
   */
  details?: readonly string[]
  /**
   * Found only by its whole name, never by a part of it: "Beast heart", which
   * would otherwise put a row per creature type under "heart" (MYDND-480).
   */
  wholeNameOnly?: boolean
}

/**
 * The note that acting on an entry opens in Obsidian, or `null` when it goes to
 * a page of the pane: a session note, and a rule, which has no page.
 */
export function noteToOpen(entry: SearchEntry): string | null {
  return entry.kind === 'session' || entry.kind === 'rule' ? entry.notePath : null
}

/**
 * What a row that follows the anchor does with it: links a condition
 * (`LinkUse`); for a component, is made from it, cooked with it, or yields it
 * (MYDND-353); is a weapon with a mastery or a property, deals a damage type,
 * casts a spell, or grants a feat (MYDND-421).
 */
export type Relation = LinkUse | 'madeFrom' | 'cookedWith' | 'yields' | 'weaponWith' | 'deals' | 'casts' | 'grants'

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

const startsWord = (name: string, at: number): boolean => at === 0 || /[^a-z0-9]/.test(name[at - 1])

/**
 * Where `text` is best found in a lower-cased name: at the first word it
 * starts, else its first place, else `-1`. "Bonfire of Fire" answers "fire" with
 * its last word, not the middle of its first.
 */
function bestMatchAt(name: string, text: string): number {
  const first = name.indexOf(text)
  for (let at = first; at >= 0; at = name.indexOf(text, at + 1)) if (startsWord(name, at)) return at
  return first
}

/**
 * How well an entry's name answers the text: 3 starts with it, 2 has it at a
 * word's start, 1 has it anywhere in the name, 0 only in the other fields.
 * `-1` is no match at all.
 */
export function rank(entry: SearchEntry, text: string): number {
  if (!text) return 0
  const name = entry.name.toLowerCase()
  if (entry.wholeNameOnly) return name === text ? 3 : -1
  if (name.startsWith(text)) return 3
  const at = bestMatchAt(name, text)
  if (at >= 0) return startsWord(name, at) ? 2 : 1
  return `${entry.sub} ${entry.terms}`.toLowerCase().includes(text) ? 0 : -1
}

export interface SearchResult {
  parsed: ParsedQuery
  /**
   * Every match of the query and its prefix, best first, before the chip: the
   * names, then what applies the condition the query names (`anchor`).
   */
  matches: SearchEntry[]
  /** What the query names (`anchorOf`), whose links follow the names. */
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

  // After the names, what links the anchor the query names, a group at a time
  // (applies, counters, mentions for a condition), each row once, under the
  // same prefix as the names.
  const anchor = anchorOf(entries, query)
  const relations = new Map<string, Relation>()
  const related: SearchEntry[] = []
  // A row the text is only in the other fields of goes to its group, which
  // says more: a background whose line reads "Feat: Alert" grants Alert.
  const grouped = new Set(anchor && linked ? linked.flatMap(g => g.entries.map(e => e.key)) : [])
  const named = scored.filter(s => s.score > 0 || !grouped.has(s.entry.key)).map(s => s.entry)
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

/**
 * The kinds a query can name to list what links them, and which wins when the
 * start of a name fits several: "poi" is Poisoned before Poison damage.
 */
const ANCHOR_KINDS: ReadonlyMap<SearchKind, number> = new Map<SearchKind, number>([
  ['condition', 0],
  ['disease', 0],
  ['component', 0],
  ['mastery', 1],
  ['property', 1],
  ['damageType', 1],
])

/** Kinds with too many names for the start of one to mean it: only the whole name does (MYDND-421). */
const WHOLE_NAME_ANCHORS: ReadonlySet<SearchKind> = new Set<SearchKind>(['spell', 'feat'])

/**
 * What a query names, so the results can go on to what links it: every entry
 * the text is the whole name of (Slow is a spell and a weapon mastery, and both
 * lists follow), else the one whose name starts with the text, three letters at
 * least ("stun" is Stunned; "p" names nothing), the shortest if several do. The
 * `kind:` prefix is not applied: `spell: stunned` lists the spells that stun,
 * and `magic: heart` the magic items a heart makes.
 */
export function anchorsOf(entries: readonly SearchEntry[], query: string): SearchEntry[] {
  const { text } = parseQuery(query)
  if (text.length < 3) return []
  const whole: SearchEntry[] = []
  let best: SearchEntry | null = null
  let bestOrder = Infinity
  for (const e of entries) {
    const order = ANCHOR_KINDS.get(e.kind)
    if (order === undefined && !WHOLE_NAME_ANCHORS.has(e.kind)) continue
    const name = e.name.toLowerCase()
    if (name === text) whole.push(e)
    if (order === undefined || e.wholeNameOnly || !name.startsWith(text)) continue
    if (!best || order < bestOrder || (order === bestOrder && name.length < best.name.length)) {
      best = e
      bestOrder = order
    }
  }
  if (whole.length > 0) return whole
  return best ? [best] : []
}

/** The first of `anchorsOf`, which all share one name: what the headings call them. */
export function anchorOf(entries: readonly SearchEntry[], query: string): SearchEntry | null {
  return anchorsOf(entries, query)[0] ?? null
}

/** The name cut around the match of `text` it was ranked by, for a highlight. */
export function splitMatch(name: string, text: string): { pre: string; hit: string; post: string } {
  const at = text ? bestMatchAt(name.toLowerCase(), text) : -1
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
