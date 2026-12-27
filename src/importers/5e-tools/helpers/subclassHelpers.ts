/**
 * Pure parsing, lookup, and normalization helpers for 5etools subclass records.
 *
 * No helper in this module performs I/O.
 */
import type { Edition } from './edition'
import type { FiveEToolsRecord } from '../types'
import { firstNumber, normalizeCasterProgression, slug, stringValue } from './mapperHelpers'
import { renderEntries } from './entries'
import { renderNestedTags, renderTags } from './tags'

export interface SubclassFeatureRef {
  name: string
  className: string
  classSource: string
  subclassShortName: string
  subclassSource: string
  level: number
  featureSource: string
}

export interface NormalizedSubclassFeature {
  name: string
  level: number
  bodyDescription: string
  fenceDescription: string
}

export interface PreparedSpellRow {
  level: number
  levelLabel: string
  spells: string[]
}

export interface SubclassMarkdownData {
  name: string
  shortName: string
  className: string
  classSource: string
  source: string
  edition: Edition
  subclassTitle: string
  data: Record<string, unknown>
  features: NormalizedSubclassFeature[]
  preparedSpells: PreparedSpellRow[]
}

/**
 * Parses a pipe-delimited 5etools `subclassFeature` reference string:
 * `name|className|classSource|subclassShortName|subclassSource|level[|featureSource]`.
 */
export function parseSubclassFeatureRef(ref: string): SubclassFeatureRef | null {
  const parts = ref.split('|')
  if (parts.length < 6) return null
  const name = parts[0]?.trim()
  const className = parts[1]?.trim()
  const classSource = parts[2]?.trim() || 'PHB'
  const subclassShortName = parts[3]?.trim()
  const subclassSource = parts[4]?.trim() || 'PHB'
  const level = Number(parts[5]?.trim())
  const featureSource = parts[6]?.trim() || subclassSource
  if (!name || !className || !subclassShortName || !Number.isFinite(level)) return null
  return {
    name,
    className,
    classSource,
    subclassShortName,
    subclassSource,
    level,
    featureSource,
  }
}

/**
 * Resolves the parent class's `subclassTitle` (e.g. `"Monk Subclass"`, `"Sacred Oath"`).
 */
export function resolveSubclassTitle(
  subclass: FiveEToolsRecord,
  classes: readonly FiveEToolsRecord[] = [],
): string {
  const className = stringValue(subclass.className)
  if (!className) return 'Subclass'
  const classSource = stringValue(subclass.classSource) ?? 'PHB'
  const wantName = className.toLowerCase()
  const wantSource = classSource.toLowerCase()

  const exact = classes.find(
    c =>
      stringValue(c.name)?.toLowerCase() === wantName &&
      (stringValue(c.source) ?? 'PHB').toLowerCase() === wantSource,
  )
  const match = exact ?? classes.find(c => stringValue(c.name)?.toLowerCase() === wantName)
  return stringValue(match?.subclassTitle) ?? 'Subclass'
}

/**
 * Resolves all `subclassFeature` entries belonging to a subclass, including any
 * nested `refSubclassFeature` references, deduplicated and sorted by level then name.
 */
export function resolveSubclassFeatures(
  subclass: FiveEToolsRecord,
  allSubclassFeatures: readonly FiveEToolsRecord[] = [],
): NormalizedSubclassFeature[] {
  const rawRefs = Array.isArray(subclass.subclassFeatures) ? subclass.subclassFeatures : []
  const queue: string[] = []
  for (const item of rawRefs) {
    if (typeof item === 'string') {
      queue.push(item)
    } else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).subclassFeature === 'string') {
      queue.push((item as Record<string, unknown>).subclassFeature as string)
    }
  }

  const visited = new Set<string>()
  const resolved: NormalizedSubclassFeature[] = []

  while (queue.length > 0) {
    const refStr = queue.shift()!
    const parsed = parseSubclassFeatureRef(refStr)
    if (!parsed) continue

    const dedupeKey = `${parsed.name.toLowerCase()}|${parsed.level}|${parsed.featureSource.toLowerCase()}`
    if (visited.has(dedupeKey)) continue
    visited.add(dedupeKey)

    const feature = findSubclassFeatureRecord(parsed, allSubclassFeatures)
    if (!feature) continue

    collectNestedFeatureRefs(feature.entries, queue)

    const level = firstNumber(feature.level) ?? parsed.level
    resolved.push({
      name: feature.name,
      level,
      bodyDescription: renderSubclassEntries(feature.entries, true),
      fenceDescription: renderSubclassEntries(feature.entries, false),
    })
  }

  return resolved.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

function findSubclassFeatureRecord(
  ref: SubclassFeatureRef,
  allSubclassFeatures: readonly FiveEToolsRecord[],
): FiveEToolsRecord | undefined {
  const name = ref.name.toLowerCase()
  const className = ref.className.toLowerCase()
  const classSource = ref.classSource.toLowerCase()
  const shortName = ref.subclassShortName.toLowerCase()
  const subclassSource = ref.subclassSource.toLowerCase()
  const featureSource = ref.featureSource.toLowerCase()

  return allSubclassFeatures.find(f => {
    if (f.name.trim().toLowerCase() !== name) return false
    if (firstNumber(f.level) !== ref.level) return false
    if ((stringValue(f.className) ?? '').toLowerCase() !== className) return false
    if ((stringValue(f.classSource) ?? 'PHB').toLowerCase() !== classSource) return false
    if ((stringValue(f.subclassShortName) ?? '').toLowerCase() !== shortName) return false
    if ((stringValue(f.subclassSource) ?? 'PHB').toLowerCase() !== subclassSource) return false
    return (stringValue(f.source) ?? 'PHB').toLowerCase() === featureSource
  })
}

function collectNestedFeatureRefs(value: unknown, queue: string[]): void {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    if (obj.type === 'refSubclassFeature' && typeof obj.subclassFeature === 'string') {
      queue.push(obj.subclassFeature)
    }
    if (Array.isArray(obj.entries)) collectNestedFeatureRefs(obj.entries, queue)
    if (Array.isArray(obj.items)) collectNestedFeatureRefs(obj.items, queue)
  }
}

/**
 * Converts 5etools inline tags through the shared converter (MYDND-333).
 * The body links conditions, as the exporter's class and subclass notes do;
 * a fence's text links nothing.
 *
 * @param value Raw 5etools prose string.
 * @param linkConditions When true, links `{@condition …}`.
 */
export function cleanSubclassTags(value: string, linkConditions = false): string {
  return renderTags(value, { links: linkConditions ? ['condition'] : false }).replace(/[ \t]+/g, ' ').trim()
}

/**
 * A class or subclass record with the tags in every string rendered to plain
 * text, however deep: table headings and cells, `multiclassing`, equipment
 * (MYDND-472). Run on the record rather than on the finished fence, because
 * the normalizers cut a string at its first `|` and would leave half a tag.
 * A string with no tag is returned as it is.
 */
export function renderRecordTags(record: FiveEToolsRecord): FiveEToolsRecord {
  return renderNestedTags(record) as FiveEToolsRecord
}

/**
 * Renders a feature's `entries` through the shared renderer.
 */
export function renderSubclassEntries(entries: unknown, linkConditions = false): string {
  return renderEntries(entries, { tags: value => cleanSubclassTags(value, linkConditions), names: 'bold' })
}

/**
 * Extracts level-sorted always-prepared spell rows from `additionalSpells[].prepared`.
 */
export function extractPreparedSpellTable(additionalSpells: unknown): PreparedSpellRow[] {
  if (!Array.isArray(additionalSpells)) return []
  const byLevel = new Map<number, string[]>()

  for (const block of additionalSpells) {
    if (!block || typeof block !== 'object') continue
    const prepared = (block as Record<string, unknown>).prepared
    if (!prepared || typeof prepared !== 'object' || Array.isArray(prepared)) continue

    for (const [levelKey, spellList] of Object.entries(prepared as Record<string, unknown>)) {
      const level = Number(levelKey)
      if (!Number.isFinite(level) || !Array.isArray(spellList)) continue
      const existing = byLevel.get(level) ?? []
      for (const rawSpell of spellList) {
        if (typeof rawSpell !== 'string') continue
        const cleanName = rawSpell.split('|')[0]?.split('#')[0]?.trim()
        if (cleanName && !existing.includes(cleanName)) existing.push(cleanName)
      }
      byLevel.set(level, existing)
    }
  }

  return [...byLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([level, spells]) => ({
      level,
      levelLabel: ordinal(level),
      spells,
    }))
}

/**
 * Extracts structured `vault-subclass` fence `data` fields from a 5etools subclass record,
 * preserving spellcasting progression, `additionalSpells` (including Monk `Ki` / `Focus Point`
 * resource grants), and `subclassFeatures` references. Holds no `{@…}` markup.
 */
export function buildSubclassData(record: FiveEToolsRecord): Record<string, unknown> {
  const subclass = renderRecordTags(record)
  const data: Record<string, unknown> = {}
  const keys = [
    'casterProgression',
    'spellcastingAbility',
    'preparedSpellsProgression',
    'spellsKnownProgression',
    'cantripProgression',
    'preparedSpellsChange',
    'spellList',
    'optionalfeatureProgression',
    'subclassTableGroups',
    'additionalSpells',
    'subclassFeatures',
  ] as const

  for (const key of keys) {
    if (subclass[key] !== undefined) {
      data[key] = subclass[key]
    }
  }

  if (data.casterProgression !== undefined) {
    data.casterProgression = normalizeCasterProgression(
      data.casterProgression,
      stringValue(subclass.className) ?? undefined,
    )
  }

  if (typeof data.spellList !== 'string' || !data.spellList.trim()) {
    const derivedList = extractSubclassSpellList(subclass.additionalSpells)
    if (derivedList) {
      data.spellList = derivedList
    }
  }

  return data
}

/**
 * Extracts the first `class=<Name>` filter from `additionalSpells[].expanded`
 * so third-caster subclasses know which class spell list they learn from.
 */
export function extractSubclassSpellList(additionalSpells: unknown): string | null {
  if (!Array.isArray(additionalSpells)) return null
  for (const block of additionalSpells) {
    if (!block || typeof block !== 'object') continue
    const expanded = (block as Record<string, unknown>).expanded
    if (!expanded || typeof expanded !== 'object' || Array.isArray(expanded)) continue
    for (const entries of Object.values(expanded as Record<string, unknown>)) {
      if (!Array.isArray(entries)) continue
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue
        const all = (entry as Record<string, unknown>).all
        const match = /(?:^|\|)class=([^|]+)/i.exec(String(all ?? ''))
        if (match && match[1].trim()) {
          return match[1].trim()
        }
      }
    }
  }
  return null
}

/**
 * Builds frontmatter tags for a subclass note.
 */
export function subclassTags(className: string, source: string): string[] {
  const tags = ['subclass', `subclass/${slug(className)}`]
  if (source.toLowerCase().startsWith('srd')) {
    tags.push('srd-5-2-1')
  }
  return tags
}

/**
 * Formats an integer level as an English ordinal (`3rd`, `7th`, `15th`, `20th`).
 */
export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}
