/**
 * Pure parsing and normalization helpers for 5etools gear and food records.
 *
 * These helpers intentionally avoid Obsidian and vault dependencies so gear
 * mapping remains deterministic and directly unit-testable.
 */
import type { Edition } from '../edition'
import {
  itemCostCopper,
  itemEntriesText,
  itemExportHash,
  itemSource,
  itemTags,
  itemTypeCode,
  itemWeight,
  cleanItemTags,
} from '../itemHelpers'
import { isRecord } from '../mapperHelpers'

/**
 * Normalized gear values consumed by the Markdown builder.
 */
export interface GearMarkdownData {
  /** Canonical gear name. */
  name: string
  /** Canonical display source. */
  source: string
  edition: Edition
  /** Human-readable gear category. */
  itemType: string
  /** Cost in copper pieces. */
  costCp: number | null
  /** Weight in pounds. */
  weight: number | null
  /** Whether the item is consumable. */
  consumable: boolean
  /** Clean rendered description text. */
  bodyText: string
  /** Spellcasting focus kind (`arcane`, `druid`, `holy`); the builder's focus picks read it. */
  scfType: string | null
  /** A pack's manifest, `"<quantity> <name>"` lines; the builder's kits read it. */
  packContents: string[]
}

const SCF_TYPES: ReadonlySet<string> = new Set(['arcane', 'druid', 'holy'])

/**
 * The spellcasting focus kind, as dnd-rules-engine's `scfTypeOf` (MYDND-292).
 *
 * @param record Raw gear record.
 * @returns `arcane`, `druid` or `holy`, or null.
 */
export function scfTypeOf(record: Record<string, unknown>): string | null {
  return typeof record.scfType === 'string' && SCF_TYPES.has(record.scfType) ? record.scfType : null
}

/**
 * A pack's contents as `"<quantity> <name>"` lines, as dnd-rules-engine's
 * `packContentsOf` (MYDND-292): a bare `name|source` is one, an
 * `{ item, quantity }` its quantity, the name lower-case as 5etools writes it,
 * and a `{ special }` entry dropped because it names no item.
 *
 * @param record Raw gear record.
 * @returns The manifest lines, empty for anything but a pack.
 */
export function packContentsOf(record: Record<string, unknown>): string[] {
  if (!Array.isArray(record.packContents)) return []
  const refName = (ref: unknown): string => (typeof ref === 'string' ? ref.split('|')[0]?.trim() ?? '' : '')
  const out: string[] = []
  const contents: unknown[] = record.packContents
  for (const entry of contents) {
    if (typeof entry === 'string') {
      const name = refName(entry)
      if (name) out.push(`1 ${name}`)
    } else if (isRecord(entry)) {
      const name = refName(entry.item)
      const quantity = typeof entry.quantity === 'number' && Number.isFinite(entry.quantity) ? entry.quantity : 1
      if (name) out.push(`${quantity} ${name}`)
    }
  }
  return out
}

/**
 * Converts a 5etools gear type code into a human-readable item type.
 *
 * @param value Raw `type` field.
 * @returns `Food and Drink`, `Adventuring Gear`, or a suitable gear fallback.
 */
export function gearTypeName(value: unknown): string {
  const code = itemTypeCode(value)
  if (code === 'FD' || code === 'FOOD') return 'Food and Drink'
  if (code === 'G' || code === 'GEAR') return 'Adventuring Gear'
  if (code === 'EXP') return 'Explosives'
  if (code === 'MNT') return 'Mount'
  if (code === 'P' || code === 'POTION') return 'Potion'
  if (code === 'RG' || code === 'RING') return 'Ring'
  if (code === 'RD' || code === 'ROD') return 'Rod'
  if (code === 'SC' || code === 'SCROLL') return 'Scroll'
  if (code === 'SCF') return 'Spellcasting Focus'
  if (code === 'ST' || code === 'STAFF') return 'Staff'
  if (code === 'TAH') return 'Tack and Harness'
  if (code === 'WD' || code === 'WAND') return 'Wand'
  return 'Adventuring Gear'
}

/**
 * Resolves the display source label for a gear record.
 *
 * @param record Raw 5etools gear record.
 * @returns The record's 5etools source code, such as `XPHB`, or `unknown`.
 */
export function sourceForGear(record: Record<string, unknown>): string {
  return itemSource(record)
}

/**
 * Converts a 5etools value field into copper pieces.
 *
 * @param record Raw 5etools gear record.
 * @returns Cost in copper pieces or `null` when value is absent.
 */
export function gearCostCopper(record: Record<string, unknown>): number | null {
  return itemCostCopper(record)
}

/**
 * Reads weight in pounds from a gear record.
 *
 * @param record Raw 5etools gear record.
 * @returns Numeric weight or `null`.
 */
export function gearWeight(record: Record<string, unknown>): number | null {
  return itemWeight(record)
}

/**
 * Detects whether a gear item is consumable.
 *
 * @param record Raw 5etools gear record.
 * @returns True when explicit or conventional consumable fields are set.
 */
export function isConsumableGear(record: Record<string, unknown>): boolean {
  if (record.consumable === true || record.expendable === true) return true
  return typeof record.entries === 'object'
    && Array.isArray(record.entries)
    && record.entries.some(entry => typeof entry === 'string' && /\bconsume\b|expend|single use/i.test(entry))
}

/**
 * Recursively renders nested 5etools entries as clean prose.
 *
 * @param entries Raw `entries` field.
 * @returns Clean readable text paragraphs.
 */
export function gearEntriesText(entries: unknown): string {
  return itemEntriesText(entries)
}

/**
 * Replaces 5etools inline markup with clean readable text.
 *
 * @param value Raw 5etools text.
 * @returns Plain text with DC, damage, action, item, and hazard tags cleaned.
 */
export function cleanGearTags(value: string): string {
  return cleanItemTags(value)
}

/**
 * Builds stable frontmatter tags for a gear item.
 *
 * @param itemType Human-readable gear item type.
 * @param source Canonical source label.
 * @returns Ordered tag list.
 */
export function gearTags(itemType: string, source: string): string[] {
  return itemTags(itemType, source)
}

/**
 * Computes a stable export fingerprint for a gear body.
 *
 * @param body Markdown body excluding frontmatter.
 * @returns SHA-256 fingerprint prefixed with `sha256-`.
 */
export function gearExportHash(body: string): Promise<string> {
  return itemExportHash(body)
}
