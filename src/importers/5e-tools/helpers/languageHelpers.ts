/**
 * Record interpretation for 5etools' `language` array (`languages.json`,
 * MYDND-332), into the note `compendium/model/languages.ts` reads.
 *
 * A record is `name`, `source`, `page`, `type` (standard, rare, exotic,
 * secret, or none), `script`, `origin`, `typicalSpeakers` (tagged:
 * `{@creature Githyanki Warrior||githyanki warriors}`), `dialects` and
 * optional `entries`. The 2024 book has no prose for most of them, so a
 * note is often its heading and the facts list and nothing else.
 */
import { editionOf, type Edition } from './edition'
import type { FiveEToolsRecord } from '../types'
import { renderEntries } from './entries'
import { firstNumber, stringValue } from './mapperHelpers'
import { renderTags } from './tags'

export type LanguageType = 'standard' | 'rare' | 'secret' | 'exotic'

const TYPES: readonly LanguageType[] = ['standard', 'rare', 'secret', 'exotic']

export interface LanguageMarkdownData {
  name: string
  source: string
  edition: Edition
  page: number | null
  /** The table it is on; null when the record has no `type`, as most pre-2024 ones. */
  languageType: LanguageType | null
  script: string | null
  /** Plain names, their tags rendered: "githyanki warriors". */
  typicalSpeakers: string[]
  origin: string | null
  dialects: string[]
  text: string
}

/** A record's `type`, if it is one of the four tables. */
export function languageTypeOf(value: unknown): LanguageType | null {
  const v = stringValue(value)?.toLowerCase() ?? ''
  return (TYPES as readonly string[]).includes(v) ? (v as LanguageType) : null
}

function plainList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(v => (typeof v === 'string' ? renderTags(v).trim() : ''))
    .filter(Boolean)
}

/**
 * Normalises a record for the markdown builder.
 *
 * @param record A resolved `language` record.
 * @param source The record's source code.
 * @returns The builder's input.
 */
export function languageData(record: FiveEToolsRecord, source: string): LanguageMarkdownData {
  const script = stringValue(record.script)
  return {
    name: record.name,
    source,
    edition: editionOf(record),
    page: firstNumber(record.page),
    languageType: languageTypeOf(record.type),
    // 5etools writes "—" for a language with no script (Thieves' Cant).
    script: script && script !== '—' && script !== '-' ? renderTags(script) : null,
    typicalSpeakers: plainList(record.typicalSpeakers),
    origin: stringValue(record.origin) ? renderTags(stringValue(record.origin) ?? '') : null,
    dialects: plainList(record.dialects),
    text: renderEntries(record.entries ?? [], { tags: text => renderTags(text, { links: true }), names: 'bold' }),
  }
}
