/**
 * Maps one 5etools `language` record to a note (MYDND-332).
 */
import { languageData } from '../helpers/languageHelpers'
import { sourceForRecord } from '../helpers/mapperHelpers'
import { buildLanguageMarkdown } from '../mdBuilders/languageMarkdownBuilder'
import type { FiveEToolsRecord, MappedNote } from '../types'

/**
 * @param record A resolved record.
 * @returns The note, of kind `language`.
 */
export async function mapLanguage(record: FiveEToolsRecord): Promise<MappedNote> {
  return { kind: 'language', name: record.name, markdown: await buildLanguageMarkdown(languageData(record, sourceForRecord(record))) }
}
