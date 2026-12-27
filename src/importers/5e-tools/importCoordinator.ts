import { CopyResolver } from './copyResolver'
import { CATEGORY_KEYS, collectImportPaths, IMPORT_CATEGORIES, isJson, readImportFile, readPublicationDates, type ParsedImportFile, type VaultAdapter } from './fileHandler'
import { bookEdition, markedEdition } from './helpers/edition'
import { classesFromRecord } from './helpers/spellHelpers'
import { collectItemEntries, expandRecordItemEntries, flattenMagicVariant } from './helpers/items/magicVariants'
import { importFeats } from './importers/featImporter'
import { importSpells } from './importers/spellImporter'
import { importMonsters } from './importers/monsterImporter'
import { importItems } from './importers/itemImporter'
import { importConditions } from './importers/conditionImporter'
import { importOptionalFeatures } from './importers/optionalFeatureImporter'
import { importLanguages } from './importers/languageImporter'
import { importBackgrounds } from './importers/backgroundImporter'
import { importSpecies } from './importers/speciesImporter'
import { importClasses } from './importers/classImporter'
import type { ImportContext, ImportCounts, WritableVault } from './importers/entityImporter'
import { DISEASE_MARK, EDITION_MARK, FEATURE_TYPE_LABELS_MARK, ITEM_GROUP_MARK } from './types'
import { DEFAULT_NOTE_FOLDERS, type NoteFoldersSettings } from '../../platform'
import { RecordIndex, type IndexedKey } from './recordIndex'
import type { FiveEToolsCategory, FiveEToolsRecord } from './types'

export interface ImportProgress {
  file: string
  current: number
  total: number
}

/**
 * What one import did. `records` counts what the JSON files held, and each of
 * them lands in exactly one of the other five when the vault is writable, so
 * `imported + updated + skipped + reprinted + unresolved === records`:
 *
 * - `imported`, the notes created;
 * - `updated`, the notes an earlier import wrote and nobody has edited since,
 *   rewritten because the importer now writes them differently (MYDND-294);
 * - `skipped`, the records that wrote nothing: SRD 5.2.1 records (the plugin
 *   bundles those), notes already up to date, notes edited since they were
 *   imported, and records a rules folder already holds, so it grows on a
 *   second run;
 * - `reprinted`, the records a newer printing supersedes (`reprintedAs`) when
 *   that printing is present, in the import or in a rules folder: never
 *   written, and the same on every run;
 * - `unresolved`, the copies (`_copy`) whose base record was not among the
 *   files read, which are not written rather than written without the stats
 *   they inherit.
 *
 * `unknownBooks`, there only when it names one, is the books whose edition
 * nothing said, so their notes were written `5.0e` (MYDND-477).
 */
export interface ImportReport {
  files: number
  records: number
  imported: number
  updated: number
  skipped: number
  reprinted: number
  unresolved: number
  unknownBooks?: string[]
}

type CategoryImporter = (
  vault: WritableVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
) => Promise<ImportCounts>

const CATEGORY_ORDER = IMPORT_CATEGORIES.map(option => option.value)

const CATEGORY_IMPORTERS: Record<FiveEToolsCategory, CategoryImporter> = {
  feats: importFeats,
  spells: importSpells,
  bestiary: importMonsters,
  items: importItems,
  conditionsdiseases: importConditions,
  optionalfeatures: importOptionalFeatures,
  languages: importLanguages,
  backgrounds: importBackgrounds,
  species: importSpecies,
  classes: importClasses,
}

export class FiveEToolsImportCoordinator {
  constructor(
    private readonly adapter: VaultAdapter,
    private readonly notify: (message: string) => void = () => {},
    private readonly folders: () => NoteFoldersSettings = () => DEFAULT_NOTE_FOLDERS,
  ) {}

  /**
   * Imports a 5etools JSON file or folder in two passes. The first reads
   * every file and indexes every recognized array and `spells/sources.json`;
   * the second resolves each record's `_copy` and a spell's classes against
   * that index, then writes the notes, file by file.
   *
   * @param path A JSON file or a folder, vault-relative.
   * @param category For a single file: the category to read it as.
   * @param onProgress Called per record written or skipped.
   * @returns What the import did.
   */
  async import(path: string, category?: FiveEToolsCategory, onProgress?: (progress: ImportProgress) => void): Promise<ImportReport> {
    try {
      const paths = await collectImportPaths(this.adapter, path)
      const isSingleFile = paths.length === 1 && isJson(paths[0]) && isJson(path)
      const explicit = isSingleFile ? category : undefined
      const dates = await readPublicationDates(this.adapter, path, paths)

      // Pass 1: load and index.
      const index = new RecordIndex()
      const loaded: ParsedImportFile[] = []
      for (const filePath of paths) {
        const parsed = await readImportFile(this.adapter, filePath, explicit)
        if (!parsed) {
          if (isSingleFile) throw new Error(`Could not detect a 5etools category for: ${filePath}`)
          continue
        }
        loaded.push(parsed)
        index.addArrays(parsed.arrays)
        if (parsed.spellSources) index.addSpellSources(parsed.spellSources)
      }
      if (loaded.length === 0) {
        throw new Error('The folder contains no recognized 5etools JSON files.')
      }

      // Pass 2: resolve and emit.
      const resolver = new CopyResolver(index)
      const itemEntries = collectItemEntries([...index.records('itemEntry'), ...index.records('itemGroup')])
      // Across files: the first record of a name and source keeps its note.
      const claimed = new Set<string>()
      // A copy resolved, as the importers' own records are: a subclass feature
      // or a subrace can be a `_copy` too (MYDND-451). Once per key, since a
      // class importer asks on every record.
      const lookups = new Map<IndexedKey, FiveEToolsRecord[]>()
      const lookup = (key: IndexedKey): FiveEToolsRecord[] => {
        let records = lookups.get(key)
        if (!records) lookups.set(key, records = index.records(key).flatMap(record => resolver.resolve(record, key) ?? []))
        return records
      }
      const unknownBooks = new Set<string>()
      const report: ImportReport = { files: loaded.length, records: 0, imported: 0, updated: 0, skipped: 0, reprinted: 0, unresolved: 0 }
      for (const file of loaded) {
        const fileName = file.path.split('/').pop() ?? file.path
        for (const fileCategory of explicit ? [explicit] : CATEGORY_ORDER) {
          const resolved: FiveEToolsRecord[] = []
          for (const key of CATEGORY_KEYS[fileCategory]) {
            for (const record of file.arrays[key] ?? []) {
              report.records += 1
              const copied = resolver.resolve(record, key)
              if (!copied) {
                report.unresolved += 1
                continue
              }
              const source = typeof copied.source === 'string' ? copied.source.trim() : ''
              // The record's own mark, not one a `_copy` inherits from an older book.
              const edition = markedEdition(record.edition) ?? file.edition ?? bookEdition(source, dates)
              if (!edition && source) unknownBooks.add(source)
              const result: FiveEToolsRecord = { ...copied, [EDITION_MARK]: edition ?? '5.0e' }
              if (fileCategory === 'spells') resolved.push(withSpellClasses(result, index))
              else if (key === 'itemGroup') resolved.push({ ...result, [ITEM_GROUP_MARK]: true })
              else if (key === 'magicvariant') resolved.push(expandRecordItemEntries(flattenMagicVariant(result), itemEntries))
              else if (fileCategory === 'items') resolved.push(expandRecordItemEntries(result, itemEntries))
              else if (key === 'disease') resolved.push({ ...result, [DISEASE_MARK]: true })
              else if (key === 'optionalfeature' && file.featureTypeLabels) {
                resolved.push({ ...result, [FEATURE_TYPE_LABELS_MARK]: file.featureTypeLabels })
              }
              else resolved.push(result)
            }
          }
          if (!resolved.length || !isWritableVault(this.adapter)) continue
          onProgress?.({ file: fileName, current: 0, total: resolved.length })
          const keys = CATEGORY_KEYS[fileCategory]
          const context: ImportContext = {
            isLoaded: (name, source) => index.has(keys, name, source),
            claimed,
            records: lookup,
          }
          const counts = await CATEGORY_IMPORTERS[fileCategory](this.adapter, resolved, this.folders(), (fileDone, fileTotal) => {
            onProgress?.({ file: fileName, current: fileDone, total: fileTotal })
          }, context)
          report.imported += counts.imported
          report.updated += counts.updated
          report.skipped += counts.skipped
          report.reprinted += counts.reprinted
        }
      }

      if (unknownBooks.size) report.unknownBooks = [...unknownBooks].sort()
      this.notify(describeImport(report))
      return report
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause)
      this.notify(`import failed: ${error}`)
      throw cause
    }
  }
}

/**
 * Gives a spell with no class list of its own the one `spells/sources.json`
 * holds for it. Every 2024 spell needs this: `spells-xphb.json` carries no
 * classes inline.
 *
 * @param record A resolved spell record.
 * @param index The import's index.
 * @returns The record, or a copy with `classes.fromClassList` set.
 */
export function withSpellClasses(record: FiveEToolsRecord, index: RecordIndex): FiveEToolsRecord {
  if (classesFromRecord(record.classes).length) return record
  const classes = index.classesForSpell(record.name, typeof record.source === 'string' ? record.source : '')
  if (!classes.length) return record
  return { ...record, classes: { ...(record.classes && typeof record.classes === 'object' ? record.classes : {}), fromClassList: classes } }
}

/**
 * The Notice an import ends with: the notes written and updated, the reprints
 * and the records skipped, not the records read, so a second run over the
 * same folder says it wrote nothing. Reprints get their own clause, so a count that falls
 * short of the records read says where the rest went.
 *
 * @param report The finished import.
 * @returns One line for a Notice.
 */
export function describeImport(report: ImportReport): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const reprinted = report.reprinted
    ? `, ${plural(report.reprinted, 'reprint', 'reprints')} skipped (superseded by a newer printing)`
    : ''
  const updated = report.updated ? `, ${plural(report.updated, 'note', 'notes')} updated` : ''
  const skipped = report.skipped
    ? `, ${plural(report.skipped, 'record', 'records')} skipped (in SRD 5.2.1, already up to date, or a note you edited or wrote yourself is kept)`
    : ''
  const unresolved = report.unresolved
    ? `, ${plural(report.unresolved, 'copy', 'copies')} not written (the record it copies is not in the imported files)`
    : ''
  return `5etools import: ${plural(report.imported, 'note', 'notes')} written${updated}${reprinted}${skipped}${unresolved}, from ${plural(report.files, 'JSON file', 'JSON files')}.${describeUnknownBooks(report.unknownBooks ?? [])}`
}

/** The books named before the Notice says how many more there are. */
const NAMED_BOOKS = 5

/**
 * The sentence that names the books nothing could place, so that a 2024 one
 * the importer does not know is not written `5.0e` in silence (MYDND-477).
 */
function describeUnknownBooks(books: readonly string[]): string {
  if (!books.length) return ''
  const more = books.length > NAMED_BOOKS ? ` and ${books.length - NAMED_BOOKS} more` : ''
  return ` Edition not known, so marked 5.0e (2014 rules): ${books.slice(0, NAMED_BOOKS).join(', ')}${more}. If that is wrong, import with 5etools' books.json and adventures.json in the folder or one above it.`
}

/**
 * Checks whether an adapter supports note creation in the vault.
 *
 * @param adapter Candidate vault adapter.
 * @returns True when the adapter is a writable vault.
 */
export function isWritableVault(adapter: VaultAdapter): adapter is WritableVault {
  return 'create' in adapter && typeof adapter.create === 'function' && 'list' in adapter && typeof adapter.list === 'function'
}
