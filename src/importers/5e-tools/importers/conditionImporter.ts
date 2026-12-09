import type { NoteFoldersSettings } from '../../../platform'
import { mapCondition } from '../mappers/conditionMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

/**
 * Imports conditions and diseases (MYDND-330): a condition into the
 * conditions folder, a disease into the diseases folder, as the exporter
 * splits them. The coordinator marks a disease (`DISEASE_MARK`), since a
 * record does not say which array it came from.
 */
export class ConditionImporter extends EntityImporter {
  protected readonly recordKeys = ['condition', 'disease']
  protected readonly entityName = 'condition'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapCondition(record)
  }

  protected readonly kinds = ['condition', 'disease'] as const

  protected kindFor(note: MappedNote): FiveEToolsEntityKind {
    return note.kind === 'disease' ? 'disease' : 'condition'
  }
}

/**
 * Imports conditions and diseases from resolved records.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, or a parsed file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importConditions(
  vault: WritableVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<ImportCounts> {
  return new ConditionImporter(vault, folders, context).import(source, onRecord)
}
