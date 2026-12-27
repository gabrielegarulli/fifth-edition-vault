/**
 * Pure parsing and normalization helpers for 5e-tools background records.
 *
 * No helper in this module performs I/O. The returned structures are consumed
 * by the Markdown builder and are intentionally straightforward to test.
 */
import type { Edition } from './edition'
import {
  ABILITY_NAMES,
  slug,
  stringValue,
  titleCase,
} from './mapperHelpers'
import { renderEntries } from './entries'
import { renderNestedTags, renderTags } from './tags'

export { slug, titleCase }


/** A background trait (overview summary + optional named sections). */
export interface BackgroundTrait {
  key: string
  name?: string
  text: string
}

export interface BackgroundMarkdownData {
  name: string
  source: string
  edition: Edition
  abilities: string[]
  originFeat: string | null
  skillProficiencies: string[]
  rawAbility: unknown
  rawSkillProficiencies: unknown
  rawToolProficiencies: unknown
  rawStartingEquipment: unknown
  traits: BackgroundTrait[]
}

/**
 * Generates the flat tags used to classify a background note.
 *
 * @param abilities  Lowercase ability abbreviations offered by this background.
 * @param originFeat Display name of the origin feat, or null.
 * @param source     Canonical source code (e.g. `'SRD 5.2.1'`, `'XPHB'`).
 * @returns Ordered tags beginning with `background`.
 */
export function backgroundTags(abilities: string[], originFeat: string | null, source: string): string[] {
  const tags: string[] = ['background']
  for (const ability of abilities) {
    tags.push(`ability/${ability}`)
  }
  if (originFeat) {
    tags.push(`feat/${slug(originFeat)}`)
  }
  if (source.toLowerCase().startsWith('srd')) {
    tags.push('srd-5-2-1')
  }
  return tags
}

/**
 * Extracts the sorted, deduplicated lowercase ability abbreviations from a
 * 5e-tools `ability` array (choose.weighted.from entries).
 *
 * @param value Raw 5e-tools `ability` field.
 * @returns Sorted unique ability keys, or empty array when absent.
 */
export function abilitiesFromRecord(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    if (e.choose && typeof e.choose === 'object') {
      const choose = e.choose as Record<string, unknown>
      if (choose.weighted && typeof choose.weighted === 'object') {
        const weighted = choose.weighted as Record<string, unknown>
        const from = Array.isArray(weighted.from) ? weighted.from : []
        for (const ab of from) {
          if (typeof ab === 'string' && ABILITY_NAMES[ab.toLowerCase()]) {
            seen.add(ab.toLowerCase())
          }
        }
      }
      if (Array.isArray(choose.from)) {
        for (const ab of choose.from) {
          if (typeof ab === 'string' && ABILITY_NAMES[ab.toLowerCase()]) {
            seen.add(ab.toLowerCase())
          }
        }
      }
    }
    // Direct ability-key entries (older format): { cha: 1 }
    for (const [key, val] of Object.entries(e)) {
      if (key !== 'choose' && typeof val === 'number' && ABILITY_NAMES[key.toLowerCase()]) {
        seen.add(key.toLowerCase())
      }
    }
  }
  // Sort canonically to match the template order: int < wis < cha etc.
  return Array.from(seen).sort()
}

/**
 * Parses the display name of the origin feat from the 5e-tools `feats` field.
 *
 * The field is a list of objects like `{ "magic initiate; cleric|xphb": true }`
 * or category entries like `{ "anyFromCategory": true }`.
 *
 * @param value Raw 5e-tools `feats` field.
 * @returns Display name string, or null when absent or category-only.
 */
export function originFeatFromRecord(value: unknown): string | null {
  if (!Array.isArray(value)) return null
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    for (const [key, val] of Object.entries(entry as Record<string, unknown>)) {
      // Skip category-choice entries
      if (key.toLowerCase().startsWith('any') || val !== true) continue
      return parseFeatDisplayName(key)
    }
  }
  return null
}

/**
 * Converts a 5e-tools feat key such as `"magic initiate; cleric|xphb"` into a
 * display name `"Magic Initiate (Cleric)"`.
 *
 * Format: `<name>[; <sub>][|<source>]`
 */
function parseFeatDisplayName(key: string): string {
  // Strip source: everything after `|`
  const withoutSource = key.split('|')[0].trim()
  // Check for semicolon-separated subtype: `magic initiate; cleric`
  const semicolonIdx = withoutSource.indexOf(';')
  if (semicolonIdx !== -1) {
    const base = withoutSource.slice(0, semicolonIdx).trim()
    const sub = withoutSource.slice(semicolonIdx + 1).trim()
    return `${titleCase(base)} (${titleCase(sub)})`
  }
  return titleCase(withoutSource)
}

/**
 * Extracts fixed skill proficiency slugs from a 5e-tools `skillProficiencies` array.
 *
 * Only entries with `=== true` are returned; `choose` / `any` entries are ignored.????????
 *
 * @param value Raw 5e-tools `skillProficiencies` field.
 * @returns Sorted list of skill name slugs (e.g. `['insight', 'religion']`).
 */
export function fixedSkillsFromRecord(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const skills: string[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    for (const [key, val] of Object.entries(entry as Record<string, unknown>)) {
      if (key === 'choose' || key.toLowerCase().startsWith('any')) continue
      if (val === true) skills.push(key.toLowerCase())
    }
  }
  return skills.sort()
}

/**
 * Converts all supported 5e-tools inline tags to readable Markdown text.
 *
 * @param value Raw 5e-tools prose.
 * @returns Markdown-safe human-readable prose.
 */
export function preprocessBackgroundTags(value: string): string {
  return renderTags(value, { links: true })
}

/**
 * Renders a 5e-tools entry tree for a background through the shared
 * renderer (MYDND-333): wiki links, `**Name.**` run-in names.
 *
 * @param entry A single entry value (string, list, table, entries, etc.)
 * @returns Markdown.
 */
export function renderEntry(entry: unknown): string {
  return renderEntries(entry, { tags: preprocessBackgroundTags, names: 'bold' })
}

/**
 * Extracts the `list-hang-notitle` overview items and any additional named
 * sections from a background's `entries` array.
 *
 * Returns an array of `BackgroundTrait` objects: the first is always the
 * `overview` summary bullet list; subsequent entries correspond to named
 * feature/characteristic sections.
 *
 * @param entries Raw 5e-tools `entries` array.
 * @returns Non-empty array of traits starting with the overview.
 */
export function traitsFromEntries(entries: unknown): BackgroundTrait[] {
  if (!Array.isArray(entries)) return []

  const traits: BackgroundTrait[] = []
  const overviewLines: string[] = []

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      if (typeof entry === 'string') {
        overviewLines.push(preprocessBackgroundTags(entry))
      }
      continue
    }
    const e = entry as Record<string, unknown>

    // The overview summary list
    if (e.type === 'list' && e.style === 'list-hang-notitle') {
      const rendered = renderEntry(e)
      if (rendered) overviewLines.push(rendered)
      continue
    }

    // Named sections (Feature, Suggested Characteristics, etc.)
    if ((e.type === 'entries' || e.type === 'section') && stringValue(e.name)) {
      const sectionName = preprocessBackgroundTags(stringValue(e.name) ?? '')
      const sectionKey = slug(sectionName)
      const childEntries = Array.isArray(e.entries) ? e.entries : []
      const sectionLines = childEntries
        .map((child: unknown) => renderEntry(child))
        .filter(Boolean)
        .join('\n\n')
      if (sectionLines) {
        traits.push({ key: sectionKey, name: sectionName, text: sectionLines })
      }
      continue
    }

    // Any other top-level table or prose
    const rendered = renderEntry(e)
    if (rendered) overviewLines.push(rendered)
  }

  const overviewText = overviewLines.join('\n')
  traits.unshift({ key: 'overview', text: overviewText })
  return traits
}

/**
 * Normalizes 5e-tools `startingEquipment` blocks so single-option equipment
 * keyed as `_` is emitted as `A` (matching the plugin's lettered display),
 * and renders the tags in its strings: a `displayName` can hold one, and the
 * builder shows it and names the inventory row after it (MYDND-489).
 *
 * @param value Raw `startingEquipment` value from a background record.
 * @returns Normalized `startingEquipment` value, or `null` when absent.
 */
export function normalizeStartingEquipment(value: unknown): unknown {
  if (value == null) return null
  const normalizeBlock = (block: unknown): unknown => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) return block
    const record = block as Record<string, unknown>
    if (!Object.prototype.hasOwnProperty.call(record, '_') || 'A' in record || 'a' in record) {
      return block
    }
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(record)) {
      out[key === '_' ? 'A' : key] = val
    }
    return out
  }
  const rendered = renderNestedTags(value)
  return Array.isArray(rendered) ? rendered.map(normalizeBlock) : normalizeBlock(rendered)
}
