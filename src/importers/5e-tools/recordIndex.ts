/**
 * The index the first pass of an import builds (MYDND-291).
 *
 * 5etools spreads one entity across files: a monster `_copy`s a base from
 * another book's bestiary, a 2024 spell's class list lives in
 * `spells/sources.json`, and a class file holds four arrays. So an import
 * first reads every file, indexes every array it recognizes, and only then
 * resolves and writes. This module is that index: records by array key and
 * by name + source, and the spell → class join.
 *
 * Pure: no Obsidian, no vault.
 */
import type { FiveEToolsRecord } from './types'

/**
 * Every top-level 5etools array the loader keeps. Only some have an importer
 * today (`importCoordinator.ts`); the rest are indexed so a `_copy` can find
 * its base, and so the background, species and class importers
 * (fifth-edition-vault#38, #39, #40) start from records already loaded.
 */
export const INDEXED_KEYS = [
  'monster',
  'spell',
  'feat',
  'item',
  'baseitem',
  'itemGroup',
  'itemEntry',
  'magicvariant',
  'race',
  'subrace',
  'class',
  'subclass',
  'classFeature',
  'subclassFeature',
  'background',
  'condition',
  'disease',
  'optionalfeature',
  'language',
] as const

export type IndexedKey = (typeof INDEXED_KEYS)[number]

/** The recognized arrays of one file. */
export type IndexedArrays = Partial<Record<IndexedKey, FiveEToolsRecord[]>>

/**
 * Where a `_copy` looks for its base: an item may copy a base item, and the
 * other way round; every other kind copies its own kind.
 */
const COPY_LOOKUP: Readonly<Partial<Record<IndexedKey, readonly IndexedKey[]>>> = {
  item: ['item', 'baseitem'],
  baseitem: ['baseitem', 'item'],
}

/** Everything the first pass loaded, ready for the second. */
export class RecordIndex {
  private readonly byKey = new Map<IndexedKey, Map<string, FiveEToolsRecord>>()
  private readonly spellClassMap = new Map<string, { name: string; source: string }[]>()

  /**
   * Adds one file's arrays. A later file's record with the same name and
   * source replaces an earlier one, as 5etools' own loader does.
   */
  addArrays(arrays: IndexedArrays): void {
    for (const key of INDEXED_KEYS) {
      const records = arrays[key]
      if (!records) continue
      let bucket = this.byKey.get(key)
      if (!bucket) this.byKey.set(key, bucket = new Map<string, FiveEToolsRecord>())
      for (const record of records) bucket.set(recordKey(record), record)
    }
  }

  /**
   * Adds a parsed `spells/sources.json`. Only `class` is read, not
   * `classVariant` (the optional expanded lists), and a class defined in
   * another source (`definedInSource`, e.g. a homebrew setting's "Evoker")
   * is left out.
   */
  addSpellSources(sources: Record<string, unknown>): void {
    for (const [source, spells] of Object.entries(sources)) {
      if (!spells || typeof spells !== 'object' || Array.isArray(spells)) continue
      for (const [name, value] of Object.entries(spells as Record<string, unknown>)) {
        const classes = value && typeof value === 'object' ? (value as Record<string, unknown>).class : null
        if (!Array.isArray(classes)) continue
        const list = classes.flatMap(entry => {
          if (!entry || typeof entry !== 'object') return []
          const { name: className, source: classSource, definedInSource } = entry as Record<string, unknown>
          if (typeof className !== 'string' || definedInSource) return []
          return [{ name: className, source: typeof classSource === 'string' ? classSource : '' }]
        })
        if (list.length) this.spellClassMap.set(lookupKey(name, source), list)
      }
    }
  }

  /** Every record indexed under one array key, in load order. */
  records(key: IndexedKey): FiveEToolsRecord[] {
    return [...(this.byKey.get(key)?.values() ?? [])]
  }

  /**
   * Finds the base a `_copy` names.
   *
   * @param key The copying record's array key.
   * @param copy The `_copy` object (`name`, `source`, and for a subrace `raceName`/`raceSource`).
   * @returns The base record, or `undefined` when it was not loaded.
   */
  findBase(key: IndexedKey, copy: Record<string, unknown>): FiveEToolsRecord | undefined {
    const wanted = recordKey(copy as FiveEToolsRecord)
    for (const candidate of COPY_LOOKUP[key] ?? [key]) {
      const found = this.byKey.get(candidate)?.get(wanted)
      if (found) return found
    }
    return undefined
  }

  /**
   * Whether the import read a record of this name, under one of these keys:
   * the reprint test (MYDND-294). With no source, any source matches, as a
   * `reprintedAs` that names none means the kind's default book.
   *
   * @param keys The array keys to look under.
   * @param name The record's name.
   * @param source The record's source code, if known.
   * @returns True when such a record was loaded.
   */
  has(keys: readonly IndexedKey[], name: string, source?: string): boolean {
    for (const key of keys) {
      const bucket = this.byKey.get(key)
      if (!bucket) continue
      const wanted = String(name).trim().toLowerCase()
      const wantedSource = source?.trim().toLowerCase()
      for (const record of bucket.values()) {
        if (record.name.trim().toLowerCase() !== wanted) continue
        if (!wantedSource || String(record.source ?? '').trim().toLowerCase() === wantedSource) return true
      }
    }
    return false
  }

  /**
   * The classes `spells/sources.json` gives a spell, if any.
   */
  classesForSpell(name: string, source: string): readonly { name: string; source: string }[] {
    return this.spellClassMap.get(lookupKey(name, source)) ?? []
  }
}

/**
 * Recognizes a parsed `spells/sources.json`: an object of source codes, each
 * an object of spell names, each with a `class` array. Nothing else in
 * 5etools' data has that shape.
 *
 * @param data A parsed JSON file.
 * @returns True for a spell-sources file.
 */
export function isSpellSources(data: Record<string, unknown>): boolean {
  const sources = Object.values(data)
  if (!sources.length) return false
  return sources.every(spells => {
    if (!spells || typeof spells !== 'object' || Array.isArray(spells)) return false
    const values = Object.values(spells as Record<string, unknown>)
    return values.length > 0 && values.every(value =>
      Boolean(value && typeof value === 'object' && !Array.isArray(value)
        && (Array.isArray((value as Record<string, unknown>).class) || Array.isArray((value as Record<string, unknown>).classVariant))))
  })
}

/**
 * A record's identity, all lowercase, as 5etools hashes it: name and source,
 * plus whichever parents the record names. A subrace names its race; a
 * subclass its class, since 5etools prints a 2014 subclass a second time for
 * the 2024 class under the same name and source; a feature its class, its
 * subclass and its level, since "Ability Score Improvement" is one name at
 * five levels (MYDND-333). A `_copy` names the same fields, so it finds its
 * base by the same key.
 */
function recordKey(record: FiveEToolsRecord): string {
  const parts = [lookupKey(record.name, typeof record.source === 'string' ? record.source : '')]
  for (const [name, source] of PARENT_FIELDS) {
    const value = record[name]
    if (typeof value === 'string') parts.push(lookupKey(value, typeof record[source] === 'string' ? record[source] : ''))
  }
  if (typeof record.level === 'number' && (record.className !== undefined || record.subclassShortName !== undefined)) {
    parts.push(String(record.level))
  }
  return parts.join('|')
}

/** The parent a record may name, as a name field and its source field. */
const PARENT_FIELDS: readonly (readonly [string, string])[] = [
  ['raceName', 'raceSource'],
  ['className', 'classSource'],
  ['subclassShortName', 'subclassSource'],
]

function lookupKey(name: string, source: string): string {
  return `${String(name).trim().toLowerCase()}|${source.trim().toLowerCase()}`
}
