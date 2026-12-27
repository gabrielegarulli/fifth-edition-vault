/**
 * Pure parsing and normalization helpers for 5e-tools race/species records.
 *
 * No helper in this module performs I/O. The returned structures are consumed
 * by the Markdown builder and are intentionally straightforward to test.
 */
import type { Edition } from './edition'
import {
  isUnknownArray,
  slug,
  stringValue,
  titleCase,
} from './mapperHelpers'
import { renderEntries } from './entries'
import { renderTags } from './tags'

export { slug, titleCase }

/** A single species trait rendered for the vault-species fence. */
export interface SpeciesTrait {
  key: string
  name: string
  text: string
  level?: number
}

/** A single spell granted by a species or lineage. */
export interface SpeciesSpell {
  id: string
  name: string
  level: number
  cantrip?: boolean
  kind: 'known' | 'innate'
  uses?: number
}

/** Optional cantrip replacement choice on a lineage (e.g. High Elf). */
export interface SpeciesCantripChoice {
  spellList: string
  level: number
  count: number
  replaces: string | null
}

/** A 2024 species lineage option parsed from a lineage table. */
export interface SpeciesLineage {
  name: string
  benefit: string
  spells: SpeciesSpell[]
  cantripChoice?: SpeciesCantripChoice | null
}

/** Spellcasting ability, granted spells, and lineage metadata for a species. */
export interface SpeciesSpellcastingData {
  trait: string
  ability: string | { choose: string[] }
  spells?: SpeciesSpell[]
  lineages?: SpeciesLineage[]
}

/** All normalized data needed to build a species Markdown note. */
export interface SpeciesMarkdownData {
  name: string
  source: string
  edition: Edition
  size: string
  speed: string
  creatureType: string | null
  darkvision: number | null
  traits: SpeciesTrait[]
  speciesSpellcasting?: SpeciesSpellcastingData | null
  /** The subraces this species offers as lineages (`speciesChoices.lineageOptions`). */
  subraces?: SpeciesSubrace[]
}

/**
 * A subrace, as the `data.subraces` shape derive's `lineageOptions` reads and
 * the exporter writes: its name and its own traits (MYDND-333).
 */
export interface SpeciesSubrace {
  name: string
  traits: SpeciesTrait[]
}

const SIZE_LABELS: Readonly<Record<string, string>> = {
  T: 'Tiny',
  S: 'Small',
  M: 'Medium',
  L: 'Large',
  H: 'Huge',
  G: 'Gargantuan',
}

/**
 * Converts an array of 5e-tools size codes to a human-readable size string.
 *
 * @param codes Array of size-code strings (e.g. `['M']`, `['S', 'M']`).
 * @returns A label like `"Medium"` or `"Small or Medium"`.
 */
export function sizeLabel(codes: string[]): string {
  const labels = codes
    .map(c => SIZE_LABELS[c.toUpperCase()] ?? titleCase(c))
    .filter(Boolean)
  if (labels.length === 0) return 'Medium'
  if (labels.length === 1) return labels[0]
  return labels.slice(0, -1).join(', ') + ' or ' + labels[labels.length - 1]
}

/**
 * Converts an array of 5e-tools size codes to vault tag strings.
 *
 * @param codes Array of size-code strings.
 * @returns Tags like `['size/medium']`, one per unique size code.
 */
export function sizeTags(codes: string[]): string[] {
  return codes
    .map(c => SIZE_LABELS[c.toUpperCase()])
    .filter(Boolean)
    .map(label => `size/${label.toLowerCase()}`)
}

/**
 * Converts a 5e-tools `speed` field to a human-readable string.
 *
 * @param speed Raw 5e-tools `speed` field.
 * @returns Human-readable speed string.
 */
export function speedLabel(speed: unknown): string {
  if (typeof speed === 'number') return `${speed} ft.`
  if (!speed || typeof speed !== 'object' || Array.isArray(speed)) return '30 ft.'

  const s = speed as Record<string, unknown>
  const walk = typeof s.walk === 'number' ? s.walk : 30
  const parts: string[] = [`${walk} ft.`]

  const addSpeed = (key: string, value: unknown) => {
    if (typeof value === 'number' && value > 0) {
      parts.push(`${titleCase(key)} ${value} ft.`)
    } else if (value === true) {
      parts.push(`${titleCase(key)} ${walk} ft.`)
    }
  }

  for (const key of ['fly', 'swim', 'climb', 'burrow']) {
    if (key in s) addSpeed(key, s[key])
  }

  return parts.join(', ')
}

/**
 * Extracts the first creature type from the `creatureTypes` array.
 *
 * @param value Raw 5e-tools `creatureTypes` field.
 * @returns First creature type string, or null when absent.
 */
export function creatureTypeFromRecord(value: unknown): string | null {
  if (!isUnknownArray(value) || value.length === 0) return null
  const first = value[0]
  return typeof first === 'string' && first.trim() ? first.trim().toLowerCase() : null
}

/**
 * Extracts the darkvision range from a species record.
 *
 * @param value Raw 5e-tools `darkvision` field.
 * @returns Number (feet) or null when absent.
 */
export function darkvisionFromRecord(value: unknown): number | null {
  return typeof value === 'number' && value > 0 ? value : null
}

/**
 * Generates the flat tags used to classify a species note.
 *
 * @param sizeCodes  5e-tools size codes from the record.
 * @param source     Canonical source code (e.g. `'SRD 5.2.1'`, `'XPHB'`).
 * @returns Ordered tags beginning with `species`.
 */
export function speciesTags(sizeCodes: string[], source: string): string[] {
  return ['species', ...sizeTags(sizeCodes), ...(source.toLowerCase().startsWith('srd') ? ['srd-5-2-1'] : [])]
}

/**
 * Converts 5e-tools inline tags through the shared converter (MYDND-333),
 * with wiki links. A table cell escapes its own `|` (`entries.ts`).
 *
 * @param value Raw 5e-tools prose.
 * @returns Markdown.
 */
export function preprocessSpeciesTags(value: string): string {
  return renderTags(value, { links: true })
}

/**
 * Renders a 5e-tools entry tree for a species through the shared renderer.
 *
 * @param entry A single entry value (string, list, table, entries, etc.)
 * @returns Markdown.
 */
export function renderSpeciesEntry(entry: unknown): string {
  return renderEntries(entry, { tags: preprocessSpeciesTags, names: 'bold' })
}

/** Regex patterns that signal a minimum character level in a trait name or text. */
const LEVEL_PATTERN = /\bcharacter level (\d+)\b/i

/**
 * Detects the minimum character level requirement from trait text, if present.
 *
 * @param text Rendered trait prose.
 * @returns Level number or undefined when not found.
 */
export function detectTraitLevel(text: string): number | undefined {
  const match = LEVEL_PATTERN.exec(text)
  if (!match) return undefined
  const level = parseInt(match[1], 10)
  return Number.isFinite(level) ? level : undefined
}

/**
 * Extracts named traits from a 5e-tools `entries` array.
 *
 * Each named `entries` block becomes one `SpeciesTrait`.
 * Top-level string entries or unnamed blocks are skipped.
 *
 * @param entries Raw 5e-tools `entries` array from a race record.
 * @returns Array of species traits.
 */
export function traitsFromEntries(entries: unknown): SpeciesTrait[] {
  if (!Array.isArray(entries)) return []

  const traits: SpeciesTrait[] = []

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    if ((e.type === 'entries' || e.type === 'section') && stringValue(e.name)) {
      const name = preprocessSpeciesTags(stringValue(e.name) ?? '')
      const key = slug(name, '_')
      const childEntries = Array.isArray(e.entries) ? e.entries : []
      const text = childEntries
        .map((child: unknown) => renderSpeciesEntry(child))
        .filter(Boolean)
        .join('\n\n')
      if (!text) continue
      const level = detectTraitLevel(text)
      const trait: SpeciesTrait = { key, name, text }
      if (level !== undefined) trait.level = level
      traits.push(trait)
    }
  }

  return traits
}

const SPELL_TAG_PATTERN = /\{@spell\s+[^}]+\}/i
const SPELL_TAG_GLOBAL = /\{@spell\s+([^|}]+)(?:\|[^}]*)?\}/gi
const LINEAGE_COL_PATTERN = /^(?:lineage|legacy)$/i
const LEVEL_COL_PATTERN = /^(?:level\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+level)$/i
const CANTRIP_SWAP_FILTER_PATTERN = /replace\s+that\s+cantrip\s+with\s+(?:a|another|different)\b[^.]*?class=([a-z]+)/i
const CANTRIP_SWAP_PROSE_PATTERN = /replace\s+that\s+cantrip\s+with\s+(?:a|another|different)\s+cantrip\s+from\s+the\s+([a-z]+)\s+spell\s+list/i

function makeSpeciesSpell(
  name: string,
  level: number,
  cantrip: boolean,
  kind: 'known' | 'innate',
): SpeciesSpell {
  const spell: SpeciesSpell = {
    id: slug(name),
    name,
    level,
    cantrip,
    kind,
  }
  if (kind === 'innate') spell.uses = 1
  return spell
}

function formatSpellName(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return trimmed === trimmed.toLowerCase() ? titleCase(trimmed) : trimmed
}

function extractSpellNamesFromText(text: string): string[] {
  const names: string[] = []
  const re = new RegExp(SPELL_TAG_GLOBAL.source, 'gi')
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const name = formatSpellName(match[1])
    if (name && !names.some(n => n.toLowerCase() === name.toLowerCase())) {
      names.push(name)
    }
  }
  return names
}

function findLineageTables(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) findLineageTables(item, out)
    return
  }
  const obj = node as Record<string, unknown>
  if (obj.type === 'table' && Array.isArray(obj.colLabels) && Array.isArray(obj.rows)) {
    const firstLabel = preprocessSpeciesTags(String(obj.colLabels[0] ?? '')).trim()
    const hasLevelCol = obj.colLabels.slice(1).some(l => LEVEL_COL_PATTERN.test(String(l ?? '').trim()))
    if (LINEAGE_COL_PATTERN.test(firstLabel) && hasLevelCol) {
      out.push(obj)
    }
  }
  if (Array.isArray(obj.entries)) findLineageTables(obj.entries, out)
  if (Array.isArray(obj.items)) findLineageTables(obj.items, out)
}

/**
 * Extracts 2024 species lineages from lineage tables in `record.entries`
 * (e.g. Elven Lineages, Fiendish Legacies).
 */
export function extractLineagesFromEntries(entries: unknown): SpeciesLineage[] {
  const tables: Array<Record<string, unknown>> = []
  findLineageTables(entries, tables)
  if (tables.length === 0) return []

  const lineages: SpeciesLineage[] = []
  for (const table of tables) {
    const colLabels = table.colLabels as unknown[]
    const rows = table.rows as unknown[]
    const levelCols: Array<{ colIdx: number; level: number }> = []
    for (let i = 1; i < colLabels.length; i += 1) {
      const m = LEVEL_COL_PATTERN.exec(String(colLabels[i] ?? '').trim())
      if (m) {
        const lvl = parseInt(m[1] ?? m[2], 10)
        if (Number.isFinite(lvl)) levelCols.push({ colIdx: i, level: lvl })
      }
    }
    if (levelCols.length === 0) continue

    for (const rawRow of rows) {
      if (!Array.isArray(rawRow) || rawRow.length === 0) continue
      const name = preprocessSpeciesTags(String(rawRow[0] ?? '')).trim()
      if (!name) continue

      const level1Col = levelCols.find(c => c.level === 1) ?? levelCols[0]
      const rawLevel1 = String(rawRow[level1Col.colIdx] ?? '')
      const benefit = preprocessSpeciesTags(rawLevel1).trim()

      const spells: SpeciesSpell[] = []
      for (const { colIdx, level } of levelCols) {
        const cell = String(rawRow[colIdx] ?? '')
        for (const spellName of extractSpellNamesFromText(cell)) {
          if (level === 1) {
            spells.push(makeSpeciesSpell(spellName, 1, true, 'known'))
          } else {
            spells.push(makeSpeciesSpell(spellName, level, false, 'innate'))
          }
        }
      }

      let cantripChoice: SpeciesCantripChoice | null = null
      const swapMatch = CANTRIP_SWAP_FILTER_PATTERN.exec(rawLevel1) ?? CANTRIP_SWAP_PROSE_PATTERN.exec(rawLevel1)
      const firstCantrip = spells.find(s => s.level === 1 && s.cantrip)
      if (swapMatch && firstCantrip) {
        cantripChoice = {
          spellList: titleCase(swapMatch[1]),
          level: 0,
          count: 1,
          replaces: firstCantrip.name,
        }
      }

      const lineage: SpeciesLineage = { name, benefit, spells }
      if (cantripChoice) lineage.cantripChoice = cantripChoice
      lineages.push(lineage)
    }
  }

  return lineages
}

function collectSpellRefsFromBucket(
  bucket: unknown,
  level: number,
  defaultKind: 'known' | 'innate',
  addSpell: (spell: SpeciesSpell) => void,
): void {
  if (Array.isArray(bucket)) {
    for (const item of bucket) {
      if (typeof item !== 'string') continue
      const [base, hashPart] = item.split('#')
      const rawName = base.split('|')[0]?.trim() ?? ''
      const name = formatSpellName(rawName)
      if (!name) continue
      const isCantrip = hashPart?.toLowerCase() === 'c' || (defaultKind === 'known' && level === 1)
      addSpell(makeSpeciesSpell(name, level, isCantrip, isCantrip ? 'known' : defaultKind))
    }
    return
  }
  if (bucket && typeof bucket === 'object') {
    for (const val of Object.values(bucket as Record<string, unknown>)) {
      collectSpellRefsFromBucket(val, level, defaultKind, addSpell)
    }
  }
}

function extractSpellsFromEntriesFallback(
  entries: unknown,
  addSpell: (spell: SpeciesSpell) => void,
): void {
  if (!Array.isArray(entries)) return
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    if (e.type === 'table') continue
    const childEntries = Array.isArray(e.entries) ? e.entries : e.entry ? [e.entry] : []
    const nonTableText = childEntries
      .filter(c => !c || typeof c !== 'object' || (c as Record<string, unknown>).type !== 'table')
      .map(c => (typeof c === 'string' ? c : JSON.stringify(c)))
      .join(' ')
    const spellNames = extractSpellNamesFromText(nonTableText)
    if (spellNames.length === 0) continue

    const level = detectTraitLevel(nonTableText) ?? 1
    const isCantrip = level === 1 && /\bcantrip\b/i.test(nonTableText)
    for (const name of spellNames) {
      addSpell(makeSpeciesSpell(name, level, isCantrip, isCantrip ? 'known' : 'innate'))
    }
  }
}

function extractSpeciesSpells(
  record: Record<string, unknown>,
  excludeSpellNames: Set<string>,
): SpeciesSpell[] {
  const seen = new Set<string>()
  const spells: SpeciesSpell[] = []

  const addSpell = (spell: SpeciesSpell) => {
    const key = `${spell.name.toLowerCase()}@${spell.level}`
    if (excludeSpellNames.has(spell.name.toLowerCase()) || seen.has(key)) return
    seen.add(key)
    spells.push(spell)
  }

  const additionalSpells = Array.isArray(record.additionalSpells) ? record.additionalSpells : []
  for (const rawBlock of additionalSpells) {
    if (!rawBlock || typeof rawBlock !== 'object') continue
    const block = rawBlock as Record<string, unknown>
    const processMap = (map: unknown, kind: 'known' | 'innate') => {
      if (!map || typeof map !== 'object' || Array.isArray(map)) return
      for (const [lvlKey, bucket] of Object.entries(map as Record<string, unknown>)) {
        const parsed = parseInt(lvlKey, 10)
        const level = Number.isFinite(parsed) && parsed > 0 ? parsed : 1
        collectSpellRefsFromBucket(bucket, level, kind, addSpell)
      }
    }
    processMap(block.known, 'known')
    processMap(block.innate, 'innate')
    processMap(block.prepared, 'innate')
  }

  extractSpellsFromEntriesFallback(record.entries, addSpell)
  return spells
}

function containsSpellTag(value: unknown): boolean {
  if (typeof value === 'string') return SPELL_TAG_PATTERN.test(value)
  if (Array.isArray(value)) return value.some(containsSpellTag)
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(containsSpellTag)
  }
  return false
}

function findSpellTraitName(entries: unknown): string | null {
  if (!Array.isArray(entries)) return null
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const name = stringValue(e.name)
    if (name && containsSpellTag(e.entries ?? e.entry ?? e)) {
      return preprocessSpeciesTags(name)
    }
  }
  return null
}

/**
 * Extracts `speciesSpellcasting` metadata when spells appear in the species text
 * or `additionalSpells` field.
 *
 * @param record Raw 5e-tools race record.
 * @param traits Parsed species traits.
 * @returns `speciesSpellcasting` block or null when the species grants no spells.
 */
export function speciesSpellcastingFromRecord(
  record: Record<string, unknown>,
  traits: SpeciesTrait[],
): SpeciesSpellcastingData | null {
  const hasSpellInText = containsSpellTag(record.entries)
  const additionalSpells = Array.isArray(record.additionalSpells) ? record.additionalSpells : []
  if (!hasSpellInText && additionalSpells.length === 0) return null

  const trait =
    findSpellTraitName(record.entries) ??
    traits.find(t => /\[\[spells\//i.test(t.text))?.name ??
    stringValue(record.name) ??
    'Species'

  let ability: string | { choose: string[] } = { choose: ['int', 'wis', 'cha'] }
  for (const block of additionalSpells) {
    if (!block || typeof block !== 'object') continue
    const rawAbility = (block as Record<string, unknown>).ability
    if (typeof rawAbility === 'string' && rawAbility.trim()) {
      ability = rawAbility.trim().toLowerCase()
      break
    }
    if (rawAbility && typeof rawAbility === 'object') {
      const choose = (rawAbility as Record<string, unknown>).choose
      if (Array.isArray(choose)) {
        const options = choose.filter((opt): opt is string => typeof opt === 'string' && opt.trim() !== '')
        if (options.length > 0) {
          ability = { choose: options.map(opt => opt.trim().toLowerCase()) }
          break
        }
      }
    }
  }

  const lineages = extractLineagesFromEntries(record.entries)
  const lineageSpellNames = new Set(
    lineages.flatMap(l => l.spells.map(s => s.name.toLowerCase())),
  )
  const spells = extractSpeciesSpells(record, lineageSpellNames)

  const result: SpeciesSpellcastingData = { trait, ability }
  if (spells.length > 0) result.spells = spells
  if (lineages.length > 0) result.lineages = lineages
  return result
}
