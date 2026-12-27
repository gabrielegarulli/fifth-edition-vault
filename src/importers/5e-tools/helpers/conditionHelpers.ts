/**
 * Record interpretation for 5etools' `condition` and `disease` arrays
 * (`conditionsdiseases.json`, MYDND-330).
 *
 * Both are prose and nothing else: `name`, `source`, `page` and `entries`,
 * and a disease's optional `type` ("Magical Contagion"). So a note is its
 * heading and the rendered entries, with no fence, as the conditions reader
 * expects (`compendium/model/conditions.ts`).
 */
import { editionOf, type Edition } from './edition'
import { DISEASE_MARK, type FiveEToolsRecord } from '../types'
import { renderEntries } from './entries'
import { firstNumber, stringValue } from './mapperHelpers'
import { renderTags } from './tags'

export type ConditionKind = 'condition' | 'disease'

export interface ConditionMarkdownData {
  kind: ConditionKind
  name: string
  source: string
  edition: Edition
  page: number | null
  /** A disease's `type`, as 5etools prints it: "Magical Contagion". */
  diseaseType: string | null
  text: string
}

/**
 * Which note a record makes. The coordinator marks a record read from the
 * `disease` array; nothing in the record itself says so.
 *
 * @param record A resolved record.
 * @returns `disease` for a marked record, else `condition`.
 */
export function conditionKindOf(record: FiveEToolsRecord): ConditionKind {
  return record[DISEASE_MARK] === true ? 'disease' : 'condition'
}

/**
 * The record's prose, its references linked as a feat's are: a disease names
 * Exhaustion and Incapacitated, which are notes of their own.
 *
 * @param entries The record's `entries`.
 * @returns Markdown blocks.
 */
export function conditionText(entries: unknown): string {
  return renderEntries(entries ?? [], { tags: text => renderTags(text, { links: true }), names: 'bold' })
}

/**
 * Normalises a record for the markdown builder.
 *
 * @param record A resolved `condition` or `disease` record.
 * @param source The record's source code.
 * @returns The builder's input.
 */
export function conditionData(record: FiveEToolsRecord, source: string): ConditionMarkdownData {
  const kind = conditionKindOf(record)
  return {
    kind,
    name: record.name,
    source,
    edition: editionOf(record),
    page: firstNumber(record.page),
    diseaseType: kind === 'disease' ? stringValue(record.type) : null,
    text: conditionText(record.entries),
  }
}
