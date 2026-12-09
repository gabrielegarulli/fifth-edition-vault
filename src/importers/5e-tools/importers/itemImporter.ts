import type { NoteFoldersSettings } from '../../../platform'
import { mapItem, shouldExcludeItem, isTreasureItem } from '../mappers/itemMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

export type ItemVault = WritableVault

export type ItemImportReport = ImportCounts

/**
 * Imports mundane and magic item records from one 5etools JSON file.
 *
 * Mundane records are routed to the configured items folder and magic records
 * are routed to the configured magic-items folder.
 */
export class ItemImporter extends EntityImporter {
  protected readonly recordKeys = ['item', 'items', 'baseitem', 'magicvariant']
  protected readonly entityName = 'item'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapItem(record)
  }

  protected readonly kinds = ['item', 'magicItem'] as const

  protected kindFor(note: MappedNote): FiveEToolsEntityKind {
    return note.kind === 'magicItem' ? 'magicItem' : 'item'
  }

  /**
   * Skips excluded eras and treasure records.
   *
   * @param record Current item record.
   * @returns True when the record should not become a note.
   */
  protected shouldSkip(record: FiveEToolsRecord): boolean {
    return shouldExcludeItem(record) || isTreasureItem(record)
  }
}

/**
 * Imports records from one 5etools item JSON file.
 *
 * Mundane records are routed to the configured items folder and magic records
 * are routed to the configured magic-items folder.
 *
 * @param vault Writable vault adapter.
 * @param jsonPath Vault path to an item JSON file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importItems(
  vault: ItemVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<ItemImportReport> {
  return new ItemImporter(vault, folders, context).import(source, onRecord)
}
