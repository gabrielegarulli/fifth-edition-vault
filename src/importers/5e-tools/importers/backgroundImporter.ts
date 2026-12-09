import type { NoteFoldersSettings } from '../../../platform'
import { mapBackground } from '../mappers/backgroundMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type BackgroundVault = WritableVault

export type BackgroundImportReport = ImportCounts

/**
 * Imports backgrounds (fifth-edition-vault#38) into
 * `<homebrew>/5etools/backgrounds`.
 */
export class BackgroundImporter extends EntityImporter {
  protected readonly recordKeys = ['background']
  protected readonly entityName = 'background'
  protected readonly kinds = ['background'] as const

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapBackground(record)
  }

  protected kindFor(): FiveEToolsEntityKind {
    return 'background'
  }
}

/**
 * Imports backgrounds from resolved records, a parsed file or a vault path.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, a parsed container, or a JSON path.
 * @param folders Configured rules-folder settings.
 * @param onRecord Optional per-record progress callback.
 * @param context What the coordinator knows across files.
 * @returns Import counts.
 */
export async function importBackgrounds(
  vault: BackgroundVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<BackgroundImportReport> {
  return new BackgroundImporter(vault, folders, context).import(source, onRecord)
}
