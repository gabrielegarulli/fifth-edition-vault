import type { NoteFoldersSettings } from '../../../platform'
import { mapOptionalFeature } from '../mappers/optionalFeatureMapper'
import type { FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { EntityImporter, type ImportContext, type ImportCounts, type WritableVault } from './entityImporter'

/**
 * Imports optional features (MYDND-330) into the `optional-features` rules
 * folder: invocations, fighting styles, maneuvers, metamagic, infusions.
 */
export class OptionalFeatureImporter extends EntityImporter {
  protected readonly recordKeys = ['optionalfeature']
  protected readonly entityName = 'optional feature'

  protected map(record: FiveEToolsRecord): Promise<MappedNote> {
    return mapOptionalFeature(record)
  }

  protected readonly kinds = ['optionalFeature'] as const

  protected kindFor(): FiveEToolsEntityKind {
    return 'optionalFeature'
  }
}

/**
 * Imports optional features from resolved records.
 *
 * @param vault Writable vault adapter.
 * @param source Resolved records, or a parsed file.
 * @param folders Configured rules-folder settings.
 * @returns Import counts.
 */
export async function importOptionalFeatures(
  vault: WritableVault,
  source: string | Record<string, unknown> | FiveEToolsRecord[],
  folders: NoteFoldersSettings,
  onRecord?: (done: number, total: number) => void,
  context?: ImportContext,
): Promise<ImportCounts> {
  return new OptionalFeatureImporter(vault, folders, context).import(source, onRecord)
}
