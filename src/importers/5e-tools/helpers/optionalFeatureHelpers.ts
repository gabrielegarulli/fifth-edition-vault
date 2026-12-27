/**
 * Record interpretation for 5etools' `optionalfeature` array
 * (`optionalfeatures.json`, MYDND-330): Eldritch Invocations, Fighting Styles,
 * Battle Master maneuvers, Metamagic, Artificer Infusions and the rest, keyed
 * by `featureType`.
 *
 * What a list filters on is flat frontmatter (`feature_type`, `kind`,
 * `prerequisite_level`); the rest of the prerequisites and `consumes` go in
 * the `vault-optional-feature` fence, structured, so a later reader (the
 * builder's pickers, MYDND-331) need not parse the prose line.
 */
import { editionOf, type Edition } from './edition'
import { FEATURE_TYPE_LABELS_MARK, type FiveEToolsRecord } from '../types'
import { renderEntries } from './entries'
import { firstNumber, isRecord, stringValue } from './mapperHelpers'
import { renderTags } from './tags'

/** 5etools' own labels (`Parser.OPT_FEATURE_TYPE_TO_FULL`), for the codes it ships. */
export const FEATURE_TYPE_LABELS: Readonly<Record<string, string>> = {
  AI: 'Artificer Infusion',
  ED: 'Elemental Discipline',
  EI: 'Eldritch Invocation',
  MM: 'Metamagic',
  MV: 'Maneuver',
  'MV:B': 'Maneuver, Battle Master',
  'MV:C2-UA': 'Maneuver, Cavalier V2 (UA)',
  'AS:V1-UA': 'Arcane Shot, V1 (UA)',
  'AS:V2-UA': 'Arcane Shot, V2 (UA)',
  AS: 'Arcane Shot',
  OTH: 'Other',
  'FS:F': 'Fighting Style; Fighter',
  'FS:B': 'Fighting Style; Bard',
  'FS:P': 'Fighting Style; Paladin',
  'FS:R': 'Fighting Style; Ranger',
  PB: 'Pact Boon',
  OR: 'Onomancy Resonant',
  RN: 'Rune Knight Rune',
  AF: 'Alchemical Formula',
  TT: "Traveler's Trick",
  RP: 'Renown Perk',
}

/**
 * A feature type's label: the record's own file's (`_meta.optionalFeatureTypes`,
 * a homebrew book's `KT:OR` → "Order Talent"), else 5etools', else the code.
 * Measured 2026-12-05 over the homebrew repository: of 16,785 optional
 * features, the most common codes after `EI` are a book's own.
 *
 * @param code A `featureType` code such as `EI`.
 * @param own The file's labels, if it has any.
 * @returns Its label, or the code.
 */
export function featureTypeLabel(code: string, own: Readonly<Record<string, string>> = {}): string {
  return own[code] ?? FEATURE_TYPE_LABELS[code] ?? code
}

/** The labels the coordinator carried over from the record's file. */
function ownLabels(record: FiveEToolsRecord): Record<string, string> {
  const labels = record[FEATURE_TYPE_LABELS_MARK]
  return isRecord(labels) ? Object.fromEntries(Object.entries(labels).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}
}

/** One alternative of a record's prerequisites: every field must hold. */
export interface OptionalFeaturePrerequisite {
  level?: number
  class?: string
  pact?: string
  spells?: string[]
  features?: string[]
  items?: string[]
  other?: string
}

export interface OptionalFeatureConsumes {
  name: string
  amount?: number
}

export interface OptionalFeatureMarkdownData {
  name: string
  source: string
  edition: Edition
  page: number | null
  featureTypes: string[]
  /** The codes' labels joined, "Eldritch Invocation", or "Optional feature" with none. */
  kind: string
  /** The alternatives, any one of which is enough. Empty when there is none. */
  prerequisites: OptionalFeaturePrerequisite[]
  /** The readable line: alternatives joined by "or". */
  prerequisiteText: string | null
  /** The lowest level any alternative asks for. */
  prerequisiteLevel: number | null
  consumes: OptionalFeatureConsumes | null
  text: string
}

/**
 * The record's `featureType` codes, as strings, in order.
 *
 * @param value Raw `featureType`.
 * @returns Codes; empty when absent.
 */
export function featureTypesOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value]
  return list.flatMap(code => {
    const s = stringValue(code)
    return s ? [s] : []
  })
}

const SMALL_WORDS: ReadonlySet<string> = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with'])

/**
 * A reference as 5etools writes it, `eldritch blast#c` or `pact of the
 * legion|wow`, made a name: the source and the `#c` (cantrip) marker dropped,
 * title-cased as the book prints it ("Pact of the Legion").
 *
 * @param value The reference.
 * @returns The name.
 */
export function referenceName(value: string): string {
  const name = value.split('|')[0].split('#')[0].trim()
  return name
    .split(/\s+/)
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ')
}

/**
 * A list of references (`spell`, `optionalfeature`) or of prose (`item`), each
 * entry a string or a `{ entry, entrySummary }` choice.
 */
function referenceNames(value: unknown, references = true): string[] {
  const list = Array.isArray(value) ? value : []
  return list.flatMap(entry => {
    if (typeof entry === 'string') {
      const text = entry.trim()
      if (!text) return []
      // A homebrew book writes `{@spell Acid Splash}` where 5etools writes
      // `acid splash`: 23 notes kept the markup until this.
      return [references && !text.includes('{@') ? referenceName(text) : renderTags(text)]
    }
    if (isRecord(entry)) {
      const text = stringValue(entry.entrySummary) ?? stringValue(entry.entry)
      return text ? [renderTags(text)] : []
    }
    return []
  })
}

/**
 * One alternative of a record's `prerequisite`. The keys measured on
 * 2026-12-05 over `optionalfeatures.json` (233 records): `level` 77, `pact`
 * 15, `item` 15, `spell` 10, `optionalfeature` 8, `otherSummary` 4. Any other
 * key is dropped.
 */
function prerequisiteOf(raw: Record<string, unknown>): OptionalFeaturePrerequisite {
  const out: OptionalFeaturePrerequisite = {}
  const level = raw.level
  if (typeof level === 'number') out.level = level
  else if (isRecord(level)) {
    const n = firstNumber(level.level)
    if (n !== null) out.level = n
    const className = isRecord(level.class) ? stringValue(level.class.name) : null
    if (className) out.class = className
  }
  const pact = stringValue(raw.pact)
  if (pact) out.pact = pact
  const spells = referenceNames(raw.spell)
  if (spells.length) out.spells = spells
  const features = referenceNames(raw.optionalfeature)
  if (features.length) out.features = features
  const items = referenceNames(raw.item, false)
  if (items.length) out.items = items
  if (isRecord(raw.otherSummary)) {
    const other = stringValue(raw.otherSummary.entrySummary) ?? stringValue(raw.otherSummary.entry)
    if (other) out.other = renderTags(other)
  } else {
    const other = stringValue(raw.other)
    if (other) out.other = renderTags(other)
  }
  return out
}

/**
 * The record's prerequisites, one entry per alternative, the empty ones
 * dropped.
 *
 * @param value Raw `prerequisite`.
 * @returns The alternatives.
 */
export function prerequisitesOf(value: unknown): OptionalFeaturePrerequisite[] {
  const list = Array.isArray(value) ? value : []
  return list.flatMap(raw => {
    if (!isRecord(raw)) return []
    const p = prerequisiteOf(raw)
    return Object.keys(p).length ? [p] : []
  })
}

/** One alternative as a reader sees it: "Level 5+ Warlock, Pact of the Blade". */
function describePrerequisite(p: OptionalFeaturePrerequisite): string {
  const parts: string[] = []
  if (p.level !== undefined) parts.push(`Level ${p.level}+${p.class ? ` ${p.class}` : ''}`)
  else if (p.class) parts.push(p.class)
  if (p.pact) parts.push(`Pact of the ${p.pact}`)
  for (const spell of p.spells ?? []) parts.push(spell)
  for (const feature of p.features ?? []) parts.push(feature)
  for (const item of p.items ?? []) parts.push(item)
  if (p.other) parts.push(p.other)
  return parts.join(', ')
}

/**
 * The prerequisites as one line, or `null` when there is none.
 *
 * @param prerequisites The alternatives.
 * @returns Alternatives joined by "or".
 */
export function prerequisiteLine(prerequisites: readonly OptionalFeaturePrerequisite[]): string | null {
  const line = prerequisites.map(describePrerequisite).filter(Boolean).join('; or ')
  return line || null
}

/**
 * The lowest level any alternative asks for: what a character must reach
 * before the feature can be taken at all.
 *
 * @param prerequisites The alternatives.
 * @returns A level, or `null` when no alternative names one.
 */
export function prerequisiteLevelOf(prerequisites: readonly OptionalFeaturePrerequisite[]): number | null {
  const levels = prerequisites.flatMap(p => (p.level !== undefined ? [p.level] : []))
  return levels.length ? Math.min(...levels) : null
}

/**
 * `consumes`: `{ name: "Superiority Die" }`, and `amount` when it says one.
 *
 * @param value Raw `consumes`.
 * @returns The resource, or `null`.
 */
export function consumesOf(value: unknown): OptionalFeatureConsumes | null {
  if (!isRecord(value)) return null
  const name = stringValue(value.name)
  if (!name) return null
  const amount = firstNumber(value.amount)
  return amount !== null ? { name, amount } : { name }
}

/**
 * The record's prose, references linked as a feat's are.
 *
 * @param entries The record's `entries`.
 * @returns Markdown blocks.
 */
export function optionalFeatureText(entries: unknown): string {
  return renderEntries(entries ?? [], { tags: text => renderTags(text, { links: true }), names: 'bold' })
}

/**
 * Normalises a record for the markdown builder.
 *
 * @param record A resolved `optionalfeature` record.
 * @param source The record's source code.
 * @returns The builder's input.
 */
export function optionalFeatureData(record: FiveEToolsRecord, source: string): OptionalFeatureMarkdownData {
  const prerequisites = prerequisitesOf(record.prerequisite)
  const featureTypes = featureTypesOf(record.featureType)
  const own = ownLabels(record)
  return {
    name: record.name,
    source,
    edition: editionOf(record),
    page: firstNumber(record.page),
    featureTypes,
    kind: featureTypes.map(code => featureTypeLabel(code, own)).join(' · ') || 'Optional feature',
    prerequisites,
    prerequisiteText: prerequisiteLine(prerequisites),
    prerequisiteLevel: prerequisiteLevelOf(prerequisites),
    consumes: consumesOf(record.consumes),
    text: optionalFeatureText(record.entries),
  }
}
