import type { NoteFoldersSettings } from '../../../platform'
import { mapClass } from '../mappers/classMapper'
import { mapSubclass } from '../mappers/subclassMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import { CopyResolver } from '../copyResolver'
import { RecordIndex, type IndexedKey } from '../recordIndex'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type ClassVault = WritableVault

export type ClassImportReport = ImportCounts

/**
 * Imports classes and subclasses (fifth-edition-vault#40): a `class` record
 * into `<homebrew>/5etools/classes`, a `subclass` into `…/subclasses` as
 * `<class>-<subclass>.md`.
 *
 * A class's `classFeature`s and a subclass's `subclassFeature`s and parent
 * class come from the coordinator's index (`ImportContext.records`), so a
 * subclass whose features sit in another book's file resolves. A `_copy`
 * subclass reaches this importer already resolved. Handed a file alone, it
 * indexes and resolves that file's four arrays itself.
 */
export class ClassImporter extends EntityImporter {
  protected readonly recordKeys = ['class', 'subclass']
  protected readonly entityName = 'class'
  protected readonly kinds = ['class', 'subclass'] as const
  /** A file handed in alone: its arrays, indexed, and their copies resolved. */
  private local: { index: RecordIndex; resolver: CopyResolver } | null = null

  override async import(
    source: string | Record<string, unknown> | FiveEToolsRecord[],
    onRecord?: (done: number, total: number) => void,
  ): Promise<ImportCounts> {
    const container = typeof source === 'string'
      ? await this.readContainer(source)
      : Array.isArray(source) ? null : source
    if (!container) {
      this.local = null
      return super.import(source, onRecord)
    }
    const index = new RecordIndex()
    index.addArrays(Object.fromEntries(LOCAL_KEYS.map(key => [key, asRecordArray(container[key])])))
    this.local = { index, resolver: new CopyResolver(index) }
    // A copy whose base is not in this file is left out, as the coordinator
    // leaves it out of a folder import.
    return super.import([...this.resolved('class'), ...this.resolved('subclass')], onRecord)
  }

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return typeof record.className === 'string'
      ? mapSubclass(record, { classes: this.loaded('class'), subclassFeatures: this.loaded('subclassFeature') })
      : mapClass(record, { classFeatures: this.loaded('classFeature') })
  }

  protected kindFor(note: MappedNote): FiveEToolsEntityKind {
    return note.kind === 'subclass' ? 'subclass' : 'class'
  }

  /**
   * A subclass's `reprintedAs` is `shortName|className|classSource|source`
   * (80 of them in 5etools' data); the newer printing is the loaded subclass
   * of that short name, class and source.
   */
  protected override reprintTargetsOf(record: FiveEToolsRecord): { name: string; source?: string }[] {
    if (typeof record.className !== 'string') return super.reprintTargetsOf(record)
    const uids = (Array.isArray(record.reprintedAs) ? record.reprintedAs : [record.reprintedAs])
      .filter((uid): uid is string => typeof uid === 'string')
    return uids.flatMap(uid => {
      const [shortName, className, classSource, source] = uid.split('|').map(part => part.trim().toLowerCase())
      const match = this.loaded('subclass').find(subclass =>
        String(subclass.shortName ?? '').toLowerCase() === shortName
        && String(subclass.className ?? '').toLowerCase() === className
        && (!classSource || String(subclass.classSource ?? '').toLowerCase() === classSource)
        && (!source || String(subclass.source ?? '').toLowerCase() === source))
      return match ? [{ name: match.name, ...(typeof match.source === 'string' ? { source: match.source } : {}) }] : []
    })
  }

  /** A class file read alone, as a parsed container. */
  private async readContainer(path: string): Promise<Record<string, unknown>> {
    let parsed: unknown
    try {
      parsed = JSON.parse(await this.vault.read(path)) as unknown
    } catch {
      throw new Error(`Could not parse JSON: ${path}`)
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`The JSON file has no class records: ${path}`)
    }
    return parsed as Record<string, unknown>
  }

  /** The records loaded under one key: the index's, else the parsed file's. */
  private loaded(key: IndexedKey): FiveEToolsRecord[] {
    if (this.context.records) return this.context.records(key)
    return this.resolved(key)
  }

  private resolved(key: IndexedKey): FiveEToolsRecord[] {
    if (!this.local) return []
    const { index, resolver } = this.local
    return index.records(key).flatMap(record => resolver.resolve(record, key) ?? [])
  }
}

const LOCAL_KEYS: readonly IndexedKey[] = ['class', 'subclass', 'classFeature', 'subclassFeature']

function asRecordArray(value: unknown): FiveEToolsRecord[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is FiveEToolsRecord =>
      Boolean(item) && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string',
  )
}

/**
 * Imports classes and subclasses from resolved records, a parsed file or a
 * vault path.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, a parsed container, or a JSON path.
 * @param folders Configured rules-folder settings.
 * @param onRecord Optional per-record progress callback.
 * @param context What the coordinator knows across files.
 * @returns Import counts.
 */
export async function importClasses(
  vault: ClassVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<ClassImportReport> {
  return new ClassImporter(vault, folders, context).import(source, onRecord)
}
