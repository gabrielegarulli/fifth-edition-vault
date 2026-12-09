import type { NoteFoldersSettings } from '../../../platform'
import { mapSpell } from '../mappers/spellMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type SpellVault = WritableVault
export type SpellImportReport = ImportCounts

/**
 * Imports current spells from one 5etools JSON file.
 */
export class SpellImporter extends EntityImporter {
  protected readonly recordKeys = ['spell']
  protected readonly entityName = 'spell'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapSpell(record)
  }

  protected readonly kinds = ['spell'] as const

  protected kindFor(): FiveEToolsEntityKind {
    return 'spell'
  }
}

/**
 * Imports current spells from one 5etools JSON file.
 *
 * @param vault Writable vault adapter.
 * @param jsonPath Vault path to a spell JSON file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importSpells(
  vault: SpellVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<SpellImportReport> {
  return new SpellImporter(vault, folders, context).import(source, onRecord)
}
