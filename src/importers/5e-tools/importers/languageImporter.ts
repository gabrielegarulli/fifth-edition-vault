import type { NoteFoldersSettings } from '../../../platform'
import { mapLanguage } from '../mappers/languageMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

/**
 * Imports languages (MYDND-332) into the languages folder, where the
 * builder's pickers find them.
 */
export class LanguageImporter extends EntityImporter {
  protected readonly recordKeys = ['language']
  protected readonly entityName = 'language'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapLanguage(record)
  }

  protected readonly kinds = ['language'] as const

  protected kindFor(): FiveEToolsEntityKind {
    return 'language'
  }
}

/**
 * Imports languages from resolved records.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, or a parsed file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importLanguages(
  vault: WritableVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<ImportCounts> {
  return new LanguageImporter(vault, folders, context).import(source, onRecord)
}
