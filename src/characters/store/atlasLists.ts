// The Atlas template's spell and feature lists: read from the rules notes
// before a write, and never written over what somebody typed there.

import type { Compendium } from '../../compendium'
import { byFeatName } from '../../compendium'
import {
  extractVitalsFromNote,
  featureSources,
  readSheetFromNote,
  readVaultCharacterFromNote,
  type Sheet,
  type VaultCharacterJson,
} from '../../characterModel'
import { fromYaml, stripPreamble } from '../../platform'
import { type AtlasEntry, featureEntry, type FindSpell, readySpells, spellEntry } from '../model/atlasEntries'
import { classFeatureItems, type FeatureFence, keepsSpellbook, speciesTraitItems } from '../model/featureItems'
import { featLines } from '../model/featLines'

/**
 * The lists of the community "5e (2024) Character Sheet" template that hold
 * what a character casts and has (MYDND-475, fifth-edition-vault#45), by the
 * template's own keys. Its spell tabs are Atlas's default names: `spellcasting`
 * is the cantrips and `tab_2` to `tab_10` are levels 1 to 9.
 */
export const SPELL_LISTS = ['spellcasting', 'tab_2', 'tab_3', 'tab_4', 'tab_5', 'tab_6', 'tab_7', 'tab_8', 'tab_9', 'tab_10'] as const
export const LISTS: readonly string[] = [...SPELL_LISTS, 'class_features', 'species_traits', 'feats']

/**
 * What the mirror last wrote in each list, as `<key> <hash>` lines.
 *
 * People filled these lists by hand before the mirror did, and a player edits
 * them in Atlas, so unlike `MIRRORED_KEYS` they are not the plugin's by name.
 * A list is ours while it still hashes to its line here; anything else in it is
 * somebody's, and stays. The plugin reads this key back, so it is a flat list.
 */
export const LISTS_STAMP_KEY = 'vc_atlas_lists'

/** The catalogs the lists are read from; the whole compendium fits. */
export type ListCatalogs = Pick<Compendium, 'spells' | 'classes' | 'subclasses' | 'species' | 'feats'> & Partial<Pick<Compendium, 'changes'>>

/** The lists worked out for one state of a character. */
export interface AtlasLists {
  /** What they were worked out from (`listInputs`): a note that has moved on is not theirs. */
  inputs: string
  fields: Record<string, AtlasEntry[]>
}

type Frontmatter = Record<string, unknown>

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)

/** The value with its maps' keys in order, so a rewrite that only reorders them is no edit. */
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, ordered(v)]))
}

/**
 * The value without the count of uses spent on its entries (MYDND-514). A use
 * pressed on the card is play, not an edit: counted here, one press would make
 * the whole list somebody's own, and it would never follow the character again.
 */
function withoutSpent(list: unknown): unknown {
  if (!Array.isArray(list)) return list
  return (list as unknown[]).map(entry => {
    const counter = entry && typeof entry === 'object' ? (entry as Frontmatter).counter : null
    return counter && typeof counter === 'object' ? { ...(entry as Frontmatter), counter: { ...counter, used: undefined } } : entry
  })
}

/** FNV-1a over a list's parsed value: how the YAML is folded or quoted is not in it. */
function hashOf(value: unknown): string {
  let hash = 0x811c9dc5
  for (const ch of JSON.stringify(ordered(withoutSpent(value)))) {
    hash ^= ch.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

function stampsOf(frontmatter: Frontmatter): Map<string, string> {
  const lines = frontmatter[LISTS_STAMP_KEY]
  return new Map(
    (Array.isArray(lines) ? (lines as unknown[]) : []).flatMap(line => {
      const [key, hash] = String(line).split(' ')
      return key && hash ? [[key, hash] as const] : []
    }),
  )
}

/** The lists holding something the mirror did not write. */
export function handWrittenLists(frontmatter: Frontmatter): string[] {
  const stamps = stampsOf(frontmatter)
  return LISTS.filter(key => !isEmpty(frontmatter[key]) && stamps.get(key) !== hashOf(frontmatter[key]))
}

/** The frontmatter without the lists the mirror wrote, and with everybody else's. */
export function withoutOwnLists(frontmatter: Frontmatter): Frontmatter {
  const theirs = new Set(handWrittenLists(frontmatter))
  const fm = { ...frontmatter }
  for (const key of LISTS) if (key in fm && stampsOf(frontmatter).has(key) && !theirs.has(key)) delete fm[key]
  delete fm[LISTS_STAMP_KEY]
  return fm
}

/**
 * The frontmatter with these lists in place of the mirror's last, and everybody
 * else's kept. A list `fields` does not name at all is one that could not be
 * worked out, and stays as it was.
 */
export function withOwnLists(frontmatter: Frontmatter, fields: AtlasLists['fields']): Frontmatter {
  const fm = withoutOwnLists(frontmatter)
  const theirs = new Set(handWrittenLists(frontmatter))
  const stamps: string[] = []
  for (const key of LISTS) {
    const entries = fields[key] ?? (theirs.has(key) ? undefined : (frontmatter[key] as AtlasEntry[] | undefined))
    if (!isEmpty(fm[key]) || isEmpty(entries)) continue
    // Dropped first, so an emptied list goes back to its place among ours.
    delete fm[key]
    fm[key] = entries
    stamps.push(`${key} ${hashOf(entries)}`)
  }
  if (stamps.length > 0) fm[LISTS_STAMP_KEY] = stamps
  return fm
}

/** The frontmatter with the lines of these lists, the mirror's own, matching what they hold now. */
export function restampedLists(frontmatter: Frontmatter, keys: readonly string[]): Frontmatter {
  if (keys.length === 0) return frontmatter
  const stamps = stampsOf(frontmatter)
  for (const key of keys) stamps.set(key, hashOf(frontmatter[key]))
  return { ...frontmatter, [LISTS_STAMP_KEY]: [...stamps].map(([key, hash]) => `${key} ${hash}`) }
}

/** The paragraph a text cut to fit ends with, so nobody takes the half for the whole. */
const CUT = '… (shortened to fit; the whole text is on the character sheet)'

/** A text no longer than `cap`, cut at the end of a paragraph, a sentence or a word, in that order. */
function cutText(text: string, cap: number): string {
  if (text.length <= cap) return text
  const head = text.slice(0, cap)
  const ends = [head.lastIndexOf('\n\n'), head.lastIndexOf('. ') + 1, head.lastIndexOf(' ')]
  return `${head.slice(0, ends.find(end => end > cap / 2) ?? cap).trimEnd()}\n\n${CUT}`
}

/** The lists with every description at most `cap` characters: only the long ones lose any. */
export function shortenedLists(fields: AtlasLists['fields'], cap: number): AtlasLists['fields'] {
  return Object.fromEntries(
    Object.entries(fields).map(([key, entries]) => [
      key,
      entries.map(entry => (entry.desc ? { ...entry, desc: cutText(entry.desc, cap) } : entry)),
    ]),
  )
}

interface Inputs {
  sheet: Sheet
  json: VaultCharacterJson | null
  /** Feats switched on in the vitals, which the Features tab lists too. */
  feats: string[]
}

function inputsOf(markdown: string): Inputs | null {
  const sheet = readSheetFromNote(markdown, fromYaml)
  if (!sheet) return null
  return { sheet, json: readVaultCharacterFromNote(markdown), feats: extractVitalsFromNote(markdown).feats }
}

/** Everything in a note the lists depend on, as one string. */
export function listInputs(markdown: string): string {
  return JSON.stringify(inputsOf(markdown))
}

type DetailOf = { detail(id: string): Promise<{ fence?: unknown; prose: string } | null> }

/** Notes by id, each read once, all at once. */
async function detailsOf(catalog: DetailOf, ids: readonly string[]): Promise<Map<string, { fence: unknown; prose: string }>> {
  const unique = [...new Set(ids)]
  const read = await Promise.all(unique.map(id => catalog.detail(id)))
  return new Map(unique.flatMap((id, i) => (read[i] ? [[id, { fence: read[i].fence ?? null, prose: read[i].prose }] as const] : [])))
}

/** A spell by its slug, else by its name, as the sheet's own panel finds it. */
function spellFinder(catalogs: ListCatalogs): FindSpell {
  return (name, id) => (id ? catalogs.spells.byId(id) : undefined) ?? catalogs.spells.byName(name) ?? null
}

/**
 * A character's lists, from its note and the rules notes it names. Throws where
 * a rules note cannot be read: half a list written over a whole one would read
 * as the character losing the rest.
 */
export async function readAtlasLists(markdown: string, catalogs: ListCatalogs): Promise<AtlasLists | null> {
  const from = inputsOf(markdown)
  if (!from) return null
  const { sheet, json } = from
  const classRows = catalogs.classes.list()
  const subclassRows = catalogs.subclasses.list()
  const featRows = catalogs.feats.list()
  const sources = featureSources(
    sheet,
    { classes: classRows, subclasses: subclassRows, species: catalogs.species.list(), feats: { byName: name => byFeatName(featRows, name) } },
    from.feats,
  )

  const [classes, subclasses, species, feats] = await Promise.all([
    // A Vault character's own ids too: its casting is asked by id, not by name.
    detailsOf(catalogs.classes, [
      ...sources.classes.filter(s => s.kind === 'class').map(s => s.id),
      ...(json?.classes ?? []).flatMap(c => (c?.id ? [c.id] : [])),
    ]),
    detailsOf(catalogs.subclasses, [
      ...sources.classes.filter(s => s.kind === 'subclass').map(s => s.id),
      ...(json?.classes ?? []).flatMap(c => (c?.subclass?.id ? [c.subclass.id] : [])),
    ]),
    detailsOf(catalogs.species, sources.species ? [sources.species.id] : []),
    detailsOf(catalogs.feats, sources.feats.map(f => f.id)),
  ])

  const fields: AtlasLists['fields'] = {}
  const several = sources.classes.length > 1
  fields.class_features = sources.classes.flatMap(src => {
    const items = classFeatureItems(src, (src.kind === 'class' ? classes : subclasses).get(src.id)?.fence as FeatureFence, {
      sheet,
      json,
      owner: src.kind === 'class' ? src.name : (subclassRows.find(r => r.id === src.id)?.className ?? ''),
      spellbook: keepsSpellbook(src, classRows, subclassRows, id => classes.get(id)?.fence),
    })
    // One list for them all, so each says whose it is and when it came.
    return items.map(item =>
      featureEntry({ ...item, name: item.level === null ? item.name : `${item.name} (${several ? `${src.name} ` : 'level '}${item.level})` }),
    )
  })
  fields.species_traits = sources.species
    ? speciesTraitItems(species.get(sources.species.id)?.fence as Parameters<typeof speciesTraitItems>[0], json).map(featureEntry)
    : []
  const lines = featLines(sheet, json, sources.feats.map(f => ({ id: f.id, name: f.name, kind: f.kind, fence: feats.get(f.id)?.fence })))
  fields.feats = [
    ...sources.feats.map(f =>
      featureEntry({
        name: f.name,
        picks: lines.byId.get(f.id)?.picks ?? [],
        details: [],
        // A feat's text is its whole note, title and source line included.
        markdown: stripPreamble(feats.get(f.id)?.prose ?? ''),
      }),
    ),
    // A feat no note answers is still one the character has.
    ...[...new Set([...(sheet.feats ?? []), ...from.feats])]
      .filter(name => sources.missing.includes(name))
      .map(name => ({ name })),
  ]

  const find = spellFinder(catalogs)
  const fencesOf = <F>(m: Map<string, { fence: unknown }>) => new Map([...m].map(([id, d]) => [id, d.fence as F | null]))
  const spells = readySpells(sheet, json, { classes: fencesOf(classes), subclasses: fencesOf(subclasses) }, find)
  const prose = await detailsOf(catalogs.spells, spells.flatMap(s => find(s.name, s.id)?.id ?? []))
  SPELL_LISTS.forEach((key, level) => {
    fields[key] = spells
      .filter(s => s.level === level)
      .map(s => {
        const row = find(s.name, s.id)
        return spellEntry(s, row, (row && prose.get(row.id)?.prose) ?? null, sheet, json)
      })
  })

  // An empty catalog is one not loaded yet (Obsidian still indexing, the web
  // build still fetching), not a character with nothing: say nothing about it.
  if (classRows.length === 0) delete fields.class_features
  if (catalogs.species.list().length === 0) delete fields.species_traits
  if (featRows.length === 0) delete fields.feats
  if (catalogs.spells.list().length === 0) for (const key of SPELL_LISTS) delete fields[key]

  return { inputs: JSON.stringify(from), fields }
}

/**
 * `readAtlasLists`, remembered per note until the character or a rules note
 * changes: a hit point lost changes neither, and a level 20 Wizard's lists are
 * sixty notes. Without a change journal to ask, nothing is remembered.
 */
export function atlasListReader(catalogs: ListCatalogs): (path: string, markdown: string) => Promise<AtlasLists | null> {
  const last = new Map<string, { generation: number; lists: AtlasLists | null }>()
  const read = [catalogs.spells, catalogs.classes, catalogs.subclasses, catalogs.species, catalogs.feats]
  return async (path, markdown) => {
    const journal = catalogs.changes?.() ?? null
    // Before the read: a note changed during it is then one behind, and asked about next time.
    const generation = journal?.generation() ?? 0
    const seen = last.get(path)
    if (journal && seen) {
      // The journal is the whole vault's, and this character's own write is in it.
      const changed = journal.since(seen.generation)
      const rulesMoved = changed === 'all' || [...changed].some(p => read.some(c => c.watchesPath?.(p) ?? true))
      if (!rulesMoved && seen.lists?.inputs === listInputs(markdown)) {
        seen.generation = generation
        return seen.lists
      }
    }
    const lists = await readAtlasLists(markdown, catalogs)
    if (journal) last.set(path, { generation, lists })
    return lists
  }
}

