import { markedEdition, publicationDatesIn, type Edition, type PublicationDates } from './helpers/edition'
import { INDEXED_KEYS, isSpellSources, type IndexedArrays, type IndexedKey } from './recordIndex'
import type { FiveEToolsCategory, FiveEToolsRecord } from './types'
import { withVariantSource } from './helpers/items/magicVariants'

export interface VaultAdapter {
  exists(path: string, sensitive?: boolean): Promise<boolean>
  list(path: string): Promise<{ files: string[]; folders: string[] }>
  read(path: string): Promise<string>
}

/**
 * One parsed 5etools JSON file, as the first pass of an import keeps it.
 * The file's other content (`_meta`, fluff, …) is dropped after parsing.
 */
export interface ParsedImportFile {
  path: string
  /**
   * The category to import: the requested one, or the first the file holds.
   * `null` for a file that is only indexed (`races.json`, `spells/sources.json`).
   */
  category: FiveEToolsCategory | null
  /** The records of every importable category in the file, unresolved. */
  records: FiveEToolsRecord[]
  /** Every recognized array in the file (`INDEXED_KEYS`). */
  arrays: IndexedArrays
  /** The file itself when it is `spells/sources.json`: the spell → class lists. */
  spellSources?: Record<string, unknown>
  /**
   * A homebrew file's own feature-type labels, `_meta.optionalFeatureTypes`
   * (`"KT:OR": "Order Talent"`), for its optional features (MYDND-330).
   */
  featureTypeLabels?: Record<string, string>
  /** The edition a homebrew file states for all it holds, `_meta.edition` (MYDND-477). */
  edition?: Edition
}

export const IMPORT_CATEGORIES: readonly { value: FiveEToolsCategory; label: string }[] = [
  { value: 'spells', label: 'Spells' },
  { value: 'bestiary', label: 'Monsters' },
  { value: 'items', label: 'Items' },
  { value: 'feats', label: 'Feats' },
  { value: 'conditionsdiseases', label: 'Conditions & diseases' },
  { value: 'optionalfeatures', label: 'Optional features' },
  { value: 'languages', label: 'Languages' },
  { value: 'backgrounds', label: 'Backgrounds' },
  { value: 'species', label: 'Species' },
  { value: 'classes', label: 'Classes' },
]

/**
 * The 5etools arrays each importer category reads. Every other array in
 * `INDEXED_KEYS` is loaded and indexed but writes no note yet. Add a
 * category here as an importer is added for it.
 */
export const CATEGORY_KEYS: Readonly<Record<FiveEToolsCategory, readonly IndexedKey[]>> = {
  spells: ['spell'],
  bestiary: ['monster'],
  items: ['item', 'baseitem', 'itemGroup', 'magicvariant'],
  feats: ['feat'],
  conditionsdiseases: ['condition', 'disease'],
  optionalfeatures: ['optionalfeature'],
  languages: ['language'],
  backgrounds: ['background'],
  species: ['race'],
  classes: ['class', 'subclass'],
}

/**
 * Collects `.json` file paths for a single-file or directory import without
 * reading or parsing file contents.
 */
export async function collectImportPaths(adapter: VaultAdapter, inputPath: string): Promise<string[]> {
  const path = normalisePath(inputPath)
  if (!path) throw new Error('Enter a 5etools JSON file or folder path.')

  if (!(await adapter.exists(path, true))) {
    throw new Error(`The path was not found: ${path}`)
  }

  if (isFoundryData(path)) throw new Error(`${path} holds Foundry VTT data, not 5etools records.`)
  if (isJson(path)) return [path]

  const jsonFiles = await collectJsonFilesRecursively(adapter, path)
  if (jsonFiles.length === 0) {
    throw new Error('The folder contains no recognized 5etools JSON files.')
  }
  return jsonFiles
}

/**
 * Reads and parses one 5etools JSON file once, keeping every recognized
 * top-level array, not just the first. A file with several (`items.json`:
 * `item` and `itemGroup`; a class file: four) keeps them all. A
 * `spells/sources.json` is recognized by its shape.
 *
 * @param adapter Vault adapter.
 * @param filePath JSON file to read.
 * @param explicitCategory The category asked for, for a single-file import.
 *   Its records are then read from the first named array when the file has
 *   none of the category's own keys.
 * @returns The parsed file, or `null` when it holds nothing recognized and no
 *   category was asked for.
 */
export async function readImportFile(
  adapter: VaultAdapter,
  filePath: string,
  explicitCategory?: FiveEToolsCategory,
): Promise<ParsedImportFile | null> {
  const text = await adapter.read(filePath)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    if (explicitCategory) throw new Error(`Could not parse JSON: ${filePath}`)
    return null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (explicitCategory) throw new Error(`The JSON file has no 5etools records: ${filePath}`)
    return null
  }

  const data = parsed as Record<string, unknown>
  if (!explicitCategory && isSpellSources(data)) {
    return { path: filePath, category: null, records: [], arrays: {}, spellSources: data }
  }

  const arrays = indexedArrays(data)
  if (explicitCategory && !CATEGORY_KEYS[explicitCategory].some(key => arrays[key]?.length)) {
    arrays[CATEGORY_KEYS[explicitCategory][0]] = firstNamedArray(data, filePath)
  }

  const category = explicitCategory ?? IMPORT_CATEGORIES.map(option => option.value).find(value => CATEGORY_KEYS[value].some(key => arrays[key]?.length)) ?? null
  const records = categoryRecords(arrays, explicitCategory)
  if (!category && !Object.keys(arrays).length) return null
  const featureTypeLabels = metaFeatureTypeLabels(data._meta)
  const edition = isObject(data._meta) ? markedEdition(data._meta.edition) : null
  return {
    path: filePath, category, records, arrays,
    ...(featureTypeLabels ? { featureTypeLabels } : {}),
    ...(edition ? { edition } : {}),
  }
}

/**
 * When 5etools' books came out, from every `books.json` and `adventures.json`
 * among the files to import or in a folder above them (MYDND-477): an import
 * of `data/bestiary` finds them in `data/`, and one of a file on its own may
 * find none. It never leaves the vault, a path being relative to its root.
 * One that cannot be read is passed over, as the built-in lists still answer.
 *
 * @param adapter Vault adapter.
 * @param inputPath The path the import was given.
 * @param paths The files `collectImportPaths` found under it.
 * @returns Dates by upper-cased source code.
 */
export async function readPublicationDates(adapter: VaultAdapter, inputPath: string, paths: readonly string[]): Promise<PublicationDates> {
  const files = new Set(paths.filter(path => DATE_FILES.some(name => path === name || path.endsWith(`/${name}`))))
  const segments = normalisePath(inputPath).split('/')
  for (let depth = segments.length - 1; depth >= 0; depth -= 1) {
    for (const name of DATE_FILES) files.add([...segments.slice(0, depth), name].join('/'))
  }
  const dates = new Map<string, string>()
  for (const file of files) {
    try {
      if (!(await adapter.exists(file, true))) continue
      for (const [source, published] of publicationDatesIn(JSON.parse(await adapter.read(file)))) dates.set(source, published)
    } catch {
      // Not readable, or not JSON: another file or the built-in lists answer.
    }
  }
  return dates
}

const DATE_FILES = ['books.json', 'adventures.json'] as const

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

/**
 * The records of a file's importable categories: one category when it was
 * asked for, every one otherwise.
 *
 * @param arrays A file's recognized arrays.
 * @param only The one category to read, if any.
 * @returns The records, in category order.
 */
function categoryRecords(arrays: IndexedArrays, only?: FiveEToolsCategory): FiveEToolsRecord[] {
  const categories = only ? [only] : IMPORT_CATEGORIES.map(option => option.value)
  return categories.flatMap(category => CATEGORY_KEYS[category].flatMap(key => arrays[key] ?? []))
}

/**
 * A file's `_meta.optionalFeatureTypes`, its string entries only, or
 * `undefined` when it names none. 5etools' own files carry none: their codes
 * are labelled in the importer (`FEATURE_TYPE_LABELS`).
 */
function metaFeatureTypeLabels(meta: unknown): Record<string, string> | undefined {
  if (!meta || typeof meta !== 'object') return undefined
  const types = (meta as Record<string, unknown>).optionalFeatureTypes
  if (!types || typeof types !== 'object' || Array.isArray(types)) return undefined
  const labels = Object.fromEntries(
    Object.entries(types as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== ''),
  )
  return Object.keys(labels).length ? labels : undefined
}

/**
 * Recursively traverses a folder and returns all `.json` file paths, skipping
 * non-JSON files and 5etools' Foundry VTT data.
 */
async function collectJsonFilesRecursively(adapter: VaultAdapter, dirPath: string): Promise<string[]> {
  const listed = await adapter.list(dirPath)
  const results: string[] = listed.files.filter(path => isJson(path) && !isFoundryData(path))

  for (const subFolder of listed.folders) {
    const nested = await collectJsonFilesRecursively(adapter, subFolder)
    results.push(...nested)
  }

  return results
}

export function isJson(path: string): boolean {
  return path.toLowerCase().endsWith('.json')
}

/**
 * 5etools' data for Foundry VTT: `class/foundry.json`, `foundry-items.json`.
 * Each file reuses the array keys, names and sources of the real records and
 * holds automation instead of their text, so indexed it *replaces* them: 425
 * class and subclass features came out blank (MYDND-451).
 */
function isFoundryData(path: string): boolean {
  return /(?:^|\/)foundry(?:-[^/]*)?\.json$/i.test(path)
}

/**
 * Keeps every recognized array of named records.
 */
function indexedArrays(data: Record<string, unknown>): IndexedArrays {
  const arrays: IndexedArrays = {}
  for (const key of INDEXED_KEYS) {
    const value = data[key]
    if (!Array.isArray(value)) continue
    const named = value.filter(isNamedRecord)
      // A magic variant keeps its source under `inherits`; a `_copy` names it.
      .map(record => key === 'magicvariant' ? withVariantSource(record) : record)
    if (named.length) arrays[key] = named
  }
  return arrays
}

/**
 * The fallback for an explicit category: the file's first array, which must
 * be all named records.
 */
function firstNamedArray(data: Record<string, unknown>, path: string): FiveEToolsRecord[] {
  const records = Object.values(data).find(value => Array.isArray(value))
  if (!Array.isArray(records) || !records.every(isNamedRecord)) {
    throw new Error(`The JSON file has no named 5etools records: ${path}`)
  }
  return records
}

function isNamedRecord(record: unknown): record is FiveEToolsRecord {
  return Boolean(record && typeof record === 'object' && typeof (record as Record<string, unknown>).name === 'string')
}

function normalisePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/')
}
