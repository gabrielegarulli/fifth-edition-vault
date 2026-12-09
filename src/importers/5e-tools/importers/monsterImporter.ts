import type { NoteFoldersSettings } from '../../../platform'
import { mapMonster } from '../mappers/monsterMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type MonsterVault = WritableVault

export type MonsterImportReport = ImportCounts

/**
 * Imports monster records from one 5etools bestiary JSON file.
 */
export class MonsterImporter extends EntityImporter {
  protected readonly recordKeys = ['monster']
  protected readonly entityName = 'monster'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapMonster(record)
  }

  protected readonly kinds = ['monster'] as const

  protected kindFor(): FiveEToolsEntityKind {
    return 'monster'
  }
}

/**
 * Imports monster records from one 5etools bestiary JSON file.
 *
 * @param vault Writable vault adapter.
 * @param jsonPath Vault path to a bestiary JSON file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importMonsters(
  vault: MonsterVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<MonsterImportReport> {
  return new MonsterImporter(vault, folders, context).import(source, onRecord)
}
