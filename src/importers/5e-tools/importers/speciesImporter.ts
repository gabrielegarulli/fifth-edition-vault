import type { NoteFoldersSettings } from '../../../platform'
import { mapSpecies } from '../mappers/speciesMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { isRecord } from '../helpers/mapperHelpers'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type SpeciesVault = WritableVault

export type SpeciesImportReport = ImportCounts

/**
 * Imports species, 5etools' `race` records (fifth-edition-vault#39), into
 * `<homebrew>/5etools/species`. A `subrace` writes no note of its own: it is
 * a lineage in its species' fence (MYDND-333), from the coordinator's index
 * (`ImportContext.records`), or from the file when one is handed in alone.
 */
export class SpeciesImporter extends EntityImporter {
  protected readonly recordKeys = ['race']
  protected readonly entityName = 'species'
  protected readonly kinds = ['species'] as const
  /** A file handed in alone: its `subrace` array. */
  private localSubraces: FiveEToolsRecord[] = []

  override async import(
    source: string | Record<string, unknown> | FiveEToolsRecord[],
    onRecord?: (done: number, total: number) => void,
  ): Promise<ImportCounts> {
    const container = typeof source === 'string' ? parsedObject(await this.vault.read(source)) : Array.isArray(source) ? null : source
    this.localSubraces = Array.isArray(container?.subrace)
      ? container.subrace.filter((record): record is FiveEToolsRecord => isRecord(record) && typeof record.name === 'string' && !record._copy)
      : []
    return super.import(container ?? source, onRecord)
  }

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapSpecies(record, { subraces: this.context.records?.('subrace') ?? this.localSubraces })
  }

  protected kindFor(): FiveEToolsEntityKind {
    return 'species'
  }
}

/**
 * Imports species from resolved records, a parsed file or a vault path.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, a parsed container, or a JSON path.
 * @param folders Configured rules-folder settings.
 * @param onRecord Optional per-record progress callback.
 * @param context What the coordinator knows across files.
 * @returns Import counts.
 */
export async function importSpecies(
  vault: SpeciesVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<SpeciesImportReport> {
  return new SpeciesImporter(vault, folders, context).import(source, onRecord)
}

/** A file's JSON as an object, or null; `EntityImporter` reports a bad file itself. */
function parsedObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}
