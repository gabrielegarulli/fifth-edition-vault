/**
 * Maps one 5etools `optionalfeature` record to a note (MYDND-330).
 */
import { sourceForRecord } from '../helpers/mapperHelpers'
import { optionalFeatureData } from '../helpers/optionalFeatureHelpers'
import { buildOptionalFeatureMarkdown } from '../mdBuilders/optionalFeatureMarkdownBuilder'
import type { FiveEToolsRecord, MappedNote } from '../types'

/**
 * @param record A resolved record.
 * @returns The note, of kind `optionalFeature`.
 */
export async function mapOptionalFeature(record: FiveEToolsRecord): Promise<MappedNote> {
  const data = optionalFeatureData(record, sourceForRecord(record))
  return { kind: 'optionalFeature', name: record.name, markdown: await buildOptionalFeatureMarkdown(data) }
}
