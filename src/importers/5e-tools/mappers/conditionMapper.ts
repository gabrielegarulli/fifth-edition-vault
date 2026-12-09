/**
 * Maps one 5etools `condition` or `disease` record to a note (MYDND-330).
 */
import { conditionData } from '../helpers/conditionHelpers'
import { sourceForRecord } from '../helpers/mapperHelpers'
import { buildConditionMarkdown } from '../mdBuilders/conditionMarkdownBuilder'
import type { FiveEToolsRecord, MappedNote } from '../types'

/**
 * @param record A resolved record; the coordinator has marked a disease.
 * @returns The note, of kind `condition` or `disease`.
 */
export async function mapCondition(record: FiveEToolsRecord): Promise<MappedNote> {
  const data = conditionData(record, sourceForRecord(record))
  return { kind: data.kind, name: record.name, markdown: await buildConditionMarkdown(data) }
}
