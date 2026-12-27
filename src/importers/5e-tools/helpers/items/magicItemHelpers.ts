/**
 * Pure parsing and normalization helpers for 5etools magic-item records.
 *
 * This module deliberately has no Obsidian or vault dependencies.  It owns
 * inline-tag cleanup, structured attunement parsing, spell/charge extraction,
 * table normalization, and stable export metadata.
 */
import type { Edition } from '../edition'
import { firstNumber, itemExportHash, itemSlug, itemSource, itemTypeCode, itemWeight, stringValue } from '../itemHelpers'
import { normaliseTable, renderEntries, tableMarkdown } from '../entries'
import { renderTags } from '../tags'

/** A single 5etools table row normalized for Markdown rendering. */
export interface MagicItemTableRow {
  /** Ordered Markdown cell values. */
  cells: string[]
}

/** A normalized 5etools table. */
export interface MagicItemTable {
  /** Readable table headers. */
  headers: string[]
  /** Ordered table rows. */
  rows: MagicItemTableRow[]
}

/** A spell attached to a magic item and its charge cost. */
export interface MagicItemSpellCharge {
  /** Spell name. */
  name: string
  /** Charge cost, when specified. */
  chargeCost: string
}

/** Normalized values consumed by the magic-item Markdown builder. */
export interface MagicItemMarkdownData {
  /** Canonical item name. */
  name: string
  /** Canonical source label. */
  source: string
  edition: Edition
  /** Human-readable item category. */
  itemType: string
  /** Rarity, including `varies` for item groups. */
  rarity: string
  /** Whether the item requires attunement. */
  requiresAttunement: boolean
  /** Human-readable attunement restriction. */
  attunementRestriction: string
  /** Whether the item is marked cursed. */
  cursed: boolean
  /** Whether the item is wondrous. */
  wondrous: boolean
  /** Weight in pounds. */
  weight: number | null
  /** Short description used in frontmatter. */
  summary: string
  /** Total charges. */
  charges: number | null
  /** Recharge interval, such as `dawn`. */
  recharge: string
  /** Recharge expression, such as `2d8 + 4`. */
  rechargeAmount: string
  /** AC bonus. */
  bonusAc: number | null
  /** Weapon attack/damage bonus. */
  bonusWeapon: string
  /** Saving throw bonus. */
  bonusSavingThrow: number | null
  /** Spell attack bonus. */
  bonusSpellAttack: number | null
  /** Main normalized description, including named sections and tables. */
  description: string
  /** Spells grouped by charge cost. */
  spellCharges: MagicItemSpellCharge[]
  /** Additional 5etools tables found in entries. */
  tables: MagicItemTable[]
  /** Variant items declared by an item group. */
  variants: string[]
  /** 5etools' `staff` flag. */
  staff: boolean
  /** 5etools' `sentient` flag. */
  sentient: boolean
  /** Value in copper (`record.value`), which 5etools already keeps in copper. */
  valueCp: number | null
  /** Spells cast, with costs: `Fireball (1 charge)`; the card's `parseCast` reads them. */
  casts: string[]
  /** The mundane item it is made from, for the sheet's dice and armour class. */
  baseItem: string | null
  /** What it does to its wearer, in the derive vocabulary (`magicItemEffects`). */
  effects: Record<string, unknown>[]
  /** True for a record from 5etools' `itemGroup` array (a variant group). */
  itemGroup: boolean
}

/**
 * Resolves the display source for a magic-item record.
 *
 * @param record Raw 5etools magic-item record.
 * @returns The record's 5etools source code, such as `XPHB`, or `unknown`.
 */
export function sourceForMagicItem(record: Record<string, unknown>): string {
  return itemSource(record)
}

/**
 * Returns the canonical magic-item rarity.
 *
 * @param record Raw 5etools magic-item record.
 * @returns Lowercase rarity or `unknown`.
 */
export function magicItemRarity(record: Record<string, unknown>): string {
  return stringValue(record.rarity)?.toLowerCase() ?? 'unknown'
}

const TYPE_CODE_TO_NAME: Readonly<Record<string, string>> = {
  M: 'Melee Weapon',
  R: 'Ranged Weapon',
  A: 'Ammunition',
  AF: 'Ammunition',
  AMMO: 'Ammunition',
  LA: 'Light Armor',
  MA: 'Medium Armor',
  HA: 'Heavy Armor',
  S: 'Shield',
  SH: 'Shield',
  P: 'Potion',
  POT: 'Potion',
  POTION: 'Potion',
  RG: 'Ring',
  RING: 'Ring',
  RD: 'Rod',
  ROD: 'Rod',
  SC: 'Scroll',
  SCROLL: 'Scroll',
  WD: 'Wand',
  WAND: 'Wand',
  ST: 'Staff',
  STAFF: 'Staff',
  SCF: 'Spellcasting Focus',
  INS: 'Instrument',
}

const ARMOR_NAMES = new Set([
  'padded armor', 'leather armor', 'studded leather armor', 'hide armor',
  'chain shirt', 'scale mail', 'breastplate', 'half plate armor',
  'ring mail', 'chain mail', 'splint armor', 'plate armor',
])

/**
 * Determines the human-readable category for a magic item.
 *
 * Wondrous items are a subset of magic items (`wondrous === true`), not the
 * default category for all magic items.
 *
 * @param record Raw 5etools magic-item record.
 * @returns Item category such as `Wondrous Item`, `Staff`, `Weapon`, `Armor`, or `Magic Item`.
 */
export function magicItemTypeName(record: Record<string, unknown>): string {
  if (magicItemRarity(record) === 'varies' && (Array.isArray(record.items) || record.itemType === 'Item Group')) {
    return 'Item Group'
  }
  if (record.staff === true) return 'Staff'
  if (record.wondrous === true) return 'Wondrous Item'
  const code = itemTypeCode(record.type)
  if (code && TYPE_CODE_TO_NAME[code]) return TYPE_CODE_TO_NAME[code]
  if (record.armor === true) return 'Armor'
  if (record.weapon === true || record.weaponCategory === 'simple' || record.weaponCategory === 'martial') return 'Weapon'
  if (record.type === 'Item Group') return 'Item Group'
  if (code === 'GV' || Array.isArray(record.requires)) {
    return magicVariantTypeName(record)
  }
  return 'Magic Item'
}

function magicVariantTypeName(record: Record<string, unknown>): string {
  if (record.ammo === true) return 'Ammunition'
  const reqs = Array.isArray(record.requires)
    ? record.requires.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    : []
  for (const req of reqs) {
    const reqCode = itemTypeCode(req.type)
    if (reqCode === 'A' || reqCode === 'AF' || req.arrow === true || req.bolt === true) return 'Ammunition'
    if (reqCode === 'S') return 'Shield'
    if (req.armor === true || reqCode === 'LA' || reqCode === 'MA' || reqCode === 'HA') return 'Armor'
    if (req.weapon === true || req.sword === true || req.axe === true || req.bow === true
      || req.crossbow === true || req.polearm === true || req.spear === true
      || typeof req.dmgType === 'string' || typeof req.weaponCategory === 'string'
      || reqCode === 'M' || reqCode === 'R') {
      return 'Weapon'
    }
    if (reqCode === 'SCF') return 'Spellcasting Focus'
    if (typeof req.name === 'string') {
      return ARMOR_NAMES.has(req.name.trim().toLowerCase()) ? 'Armor' : 'Weapon'
    }
  }
  return 'Generic Variant'
}

/**
 * Reads the attunement value and whether it requires attunement.
 *
 * @param record Raw 5etools magic-item record.
 * @returns An object containing the boolean and readable restriction.
 */
export function magicItemAttunement(record: Record<string, unknown>): { requiresAttunement: boolean; restriction: string } {
  if (record.reqAttune === true) {
    return { requiresAttunement: true, restriction: magicItemAttunementTags(record) }
  }
  if (typeof record.reqAttune === 'string') {
    const restriction = cleanInlineTags(record.reqAttune)
      .trim()
    return { requiresAttunement: true, restriction }
  }
  const tags = magicItemAttunementTags(record)
  return { requiresAttunement: tags.length > 0, restriction: tags }
}

/**
 * Formats attunement restriction tags and optional prose.
 *
 * @param record Raw 5etools magic-item record.
 * @param prose Optional reqAttune prose.
 * @returns A human-readable attunement restriction.
 */
export function magicItemAttunementTags(record: Record<string, unknown>, prose = ''): string {
  const restrictions: string[] = []
  if (prose) restrictions.push(prose)
  if (Array.isArray(record.reqAttuneTags)) {
    for (const tag of record.reqAttuneTags) {
      if (!tag || typeof tag !== 'object') continue
      const object = tag as Record<string, unknown>
      for (const key of ['class', 'subclass', 'background', 'race', 'subrace', 'creature']) {
        const value = stringValue(object[key])
        if (value) restrictions.push(key === 'class' ? value : `${titleCase(key)}: ${value}`)
      }
    }
  }
  return [...new Set(restrictions)].join(', ')
}

/**
 * Reads numeric magic-item weight.
 *
 * @param record Raw 5etools magic-item record.
 * @returns Weight in pounds or `null`.
 */
export function magicItemWeight(record: Record<string, unknown>): number | null {
  return itemWeight(record)
}

/**
 * Reads numeric charge and bonus fields.
 *
 * @param record Raw 5etools magic-item record.
 * @returns An object of normalized numeric or string bonus values.
 */
export function magicItemMetrics(record: Record<string, unknown>): {
  charges: number | null
  recharge: string
  rechargeAmount: string
  bonusAc: number | null
  bonusWeapon: string
  bonusSavingThrow: number | null
  bonusSpellAttack: number | null
} {
  const rechargeAmount = typeof record.rechargeAmount === 'string'
    ? cleanInlineTags(record.rechargeAmount)
    : ''
  return {
    charges: firstNumber(record.charges),
    recharge: stringValue(record.recharge)?.toLowerCase() ?? '',
    rechargeAmount,
    bonusAc: signedNumber(record.bonusAc),
    bonusWeapon: stringValue(record.bonusWeapon) ?? '',
    bonusSavingThrow: signedNumber(record.bonusSavingThrow),
    bonusSpellAttack: signedNumber(record.bonusSpellAttack),
  }
}

/**
 * Formats a short frontmatter summary from a summary field or first entry.
 *
 * @param record Raw 5etools magic-item record.
 * @returns A cleaned single-sentence summary or empty text.
 */
export function magicItemSummary(record: Record<string, unknown>): string {
  if (typeof record.summary === 'string') return cleanInlineTags(record.summary, record).trim()
  if (typeof record.entries === 'undefined') return ''
  const first = firstEntryText(record.entries)
  return cleanInlineTags(first, record).replace(/\s+/g, ' ').trim()
}

/**
 * Finds the first readable text in nested entries.
 *
 * @param value Raw entry collection.
 * @returns First readable text or an empty string.
 */
export function firstEntryText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    for (const entry of value) {
      const text = firstEntryText(entry)
      if (text) return text
    }
  }
  if (!value || typeof value !== 'object') return ''
  const entry = value as Record<string, unknown>
  if (typeof entry.entry === 'string') return entry.entry
  if (typeof entry.entries !== 'undefined') return firstEntryText(entry.entries)
  return ''
}

/**
 * Removes 5etools inline tags and converts common tags to readable text.
 *
 * @param value Raw 5etools text.
 * @param record Optional record for interpolating `{=...}` variant template placeholders.
 * @returns Clean Markdown/plain text.
 */
export function cleanInlineTags(value: string, record?: Record<string, unknown>): string {
  return renderTags(expandVariantPlaceholders(value, record)).replace(/\s+/g, ' ').trim()
}

/**
 * Fills a magic variant's `{=key}` placeholders from its record, and reads an
 * `{#itemEntry}` the loader could not expand as its name (fifth-edition-vault#43).
 */
function expandVariantPlaceholders(value: string, record?: Record<string, unknown>): string {
  return value
    .replace(/\{#itemEntry\s+([^}|]+)(?:\|[^}]*)?\}/g, (_match, name: string) => {
      if (name.trim().toLowerCase().startsWith('armor of resistance')) {
        return 'You have resistance to the specified damage type while wearing this armor.'
      }
      return name.trim()
    })
    .replace(/\{=([a-zA-Z0-9_/]+)\}/g, (_match, key: string) => {
      if (record && typeof record[key] === 'string') return record[key]
      if (key === 'dmgType') return 'damage'
      if (key === 'baseName/a') return 'a'
      if (key === 'baseName/at') return 'A'
      if (key === 'baseName/l') return 'weapon'
      return ''
    })
}

/**
 * Converts a 5etools entry tree into readable Markdown.
 *
 * @param entries Raw 5etools `entries` value.
 * @param record Optional record for variant placeholder interpolation.
 * @returns Markdown description.
 */
export function magicItemEntriesMarkdown(entries: unknown, record?: Record<string, unknown>): string {
  return renderEntries(entries, { tags: value => cleanInlineTags(value, record), names: 'bold' })
}

/**
 * Extracts tables from entry objects.
 *
 * @param entries Raw 5etools entries.
 * @returns Ordered normalized tables.
 */
export function magicItemTables(entries: unknown): MagicItemTable[] {
  const tables: MagicItemTable[] = []
  visitTableEntries(entries, tables)
  return tables
}

/**
 * Visits entries recursively and collects table objects.
 *
 * @param value Raw entry value.
 * @param tables Destination table collection.
 * @returns No return value.
 */
function visitTableEntries(value: unknown, tables: MagicItemTable[]): void {
  if (Array.isArray(value)) {
    for (const entry of value) visitTableEntries(entry, tables)
    return
  }
  if (!value || typeof value !== 'object') return
  const entry = value as Record<string, unknown>
  if (Array.isArray(entry.rows) && Array.isArray(entry.colLabels)) tables.push(normalizeMagicItemTable(entry))
  if (Array.isArray(entry.entries)) visitTableEntries(entry.entries, tables)
}

/**
 * Converts a raw 5etools table object into normalized headers and rows.
 *
 * @param table Raw 5etools table object.
 * @returns Normalized table.
 */
export function normalizeMagicItemTable(table: Record<string, unknown>, record?: Record<string, unknown>): MagicItemTable {
  const { headers, rows } = normaliseTable(table, value => cleanInlineTags(value, record))
  return { headers, rows }
}

/**
 * Builds Markdown for a normalized 5etools table.
 *
 * @param table Normalized table.
 * @returns Markdown table with separator row.
 */
export function magicItemTableMarkdown(table: MagicItemTable): string {
  if (!table.headers.length) return ''
  return tableMarkdown({ caption: '', ...table })
}

/**
 * Extracts attached spells and their charge costs.
 *
 * @param record Raw 5etools magic-item record.
 * @returns Ordered spell-charge entries.
 */
export function magicItemSpellCharges(record: Record<string, unknown>): MagicItemSpellCharge[] {
  const attached = record.attachedSpells
  const casts = record.casts
  const chargesObject = attached && typeof attached === 'object'
    ? (attached as Record<string, unknown>).charges
    : undefined
  const source = chargesObject && typeof chargesObject === 'object'
    ? chargesObject
    : casts && typeof casts === 'object' && !Array.isArray(casts)
      ? casts
      : null
  if (!source) return []
  const spells: MagicItemSpellCharge[] = []
  for (const [cost, value] of Object.entries(source as Record<string, unknown>).sort((a, b) => {
    const first = Number(a[0])
    const second = Number(b[0])
    return Number.isFinite(first) && Number.isFinite(second) ? first - second : a[0].localeCompare(b[0])
  })) {
    if (!Array.isArray(value)) continue
    for (const spell of value) {
      if (typeof spell !== 'string') continue
      const name = spell.split('|', 1)[0]?.replace(/^[^|]*?\./, '').trim() ?? ''
      spells.push({ name: name ? titleCase(name) : spell, chargeCost: cost })
    }
  }
  return spells
}

/**
 * Builds a Markdown spell-charge table.
 *
 * @param spells Ordered attached spell entries.
 * @returns Markdown table or empty string.
 */
export function magicItemSpellTable(spells: MagicItemSpellCharge[]): string {
  if (!spells.length) return ''
  return magicItemTableMarkdown({
    headers: ['Spell', 'Charge Cost'],
    rows: spells.map(spell => ({ cells: [spell.name, spell.chargeCost] })),
  })
}

/**
 * Reads variant item names from an item-group record.
 *
 * @param record Raw 5etools magic-item record.
 * @returns Ordered unique variant names.
 */
export function magicItemVariants(record: Record<string, unknown>): string[] {
  if (!Array.isArray(record.items)) return []
  return [...new Set(record.items.flatMap(item => {
    if (typeof item !== 'string') return []
    const name = item.split('|', 1)[0]?.trim()
    return name ? [name] : []
  }))]
}

/**
 * Builds stable frontmatter tags for a magic item.
 *
 * @param data Normalized magic-item data.
 * @returns Ordered tag list.
 */
export function magicItemTags(data: MagicItemMarkdownData): string[] {
  const tags = ['magic-item', `item/${itemSlug(data.itemType)}`, `rarity/${itemSlug(data.rarity)}`]
  if (data.requiresAttunement) tags.push('attunement')
  if (data.cursed) tags.push('cursed')
  if (data.itemGroup) tags.push('variant-group')
  return tags
}

/**
 * Determines whether a record is marked as cursed.
 *
 * @param record Raw 5etools magic-item record.
 * @returns True for an explicit cursed flag.
 */
export function magicItemIsCursed(record: Record<string, unknown>): boolean {
  return record.curse === true || record.cursed === true
}

/**
 * Computes a stable export fingerprint for a magic-item body.
 *
 * @param body Complete Markdown body excluding frontmatter.
 * @returns SHA-256 fingerprint prefixed with `sha256-`.
 */
export function magicItemExportHash(body: string): Promise<string> {
  return itemExportHash(body)
}

/**
 * Reads a signed numeric field represented as a number or 5etools string.
 *
 * @param value Numeric or signed-string candidate.
 * @returns Parsed finite number or `null`.
 */
function signedNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * Applies title case to a short identifier.
 *
 * @param value Raw identifier.
 * @returns Title-cased text.
 */
function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(?:^|\s)[a-z]/g, letter => letter.toUpperCase())
}

const SMALL_WORDS: ReadonlySet<string> = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with'])

/**
 * `magic missile|xphb` → `Magic Missile`; `bigby's hand#9` → `Bigby's Hand`,
 * as dnd-rules-engine's `spellName` (MYDND-292): title case, short words small.
 *
 * @param ref A 5etools spell reference.
 * @returns The spell's display name.
 */
export function attachedSpellName(ref: string): string {
  const bare = renderTags(ref).split('|')[0].split('#')[0].trim()
  return bare
    .split(/\s+/)
    .map((word, index) => (index > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ')
}

/**
 * Every spell the item casts with its cost, as dnd-rules-engine's `castsOf`
 * (MYDND-292): `Fireball (1 charge)`, `Fly (1/day)`, `Mage Hand (at will)`, and
 * the name alone where the cost is in the prose. The card reads it back with
 * `parseCast`.
 *
 * @param attached Raw `attachedSpells`, a list or a bucketed object.
 * @returns The frontmatter `casts` list.
 */
export function magicItemCasts(attached: unknown): string[] {
  if (Array.isArray(attached)) {
    return [...new Set(attached.filter((ref): ref is string => typeof ref === 'string').map(attachedSpellName).filter(Boolean))]
  }
  if (!attached || typeof attached !== 'object') return []
  const buckets: Record<string, unknown> = { ...attached }
  const out: string[] = []
  const add = (refs: unknown, cost: string | null): void => {
    for (const ref of Array.isArray(refs) ? refs : []) {
      const name = typeof ref === 'string' ? attachedSpellName(ref) : ''
      if (name) out.push(cost ? `${name} (${cost})` : name)
    }
  }
  const each = (value: unknown, cost: (key: string) => string): void => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, refs] of Object.entries(value)) add(refs, cost(key))
    }
  }
  const per = (key: string, unit: string): string => {
    const count = Number(key.replace(/e$/, ''))
    return Number.isFinite(count) ? `${count}/${unit}` : unit
  }
  add(buckets.will, 'at will')
  each(buckets.charges, key => `${key} ${Number(key) === 1 ? 'charge' : 'charges'}`)
  each(buckets.daily, key => per(key, 'day'))
  each(buckets.rest, key => per(key, 'rest'))
  add(buckets.ritual, 'ritual')
  for (const bucket of ['limited', 'other', 'ability']) {
    const value = buckets[bucket]
    if (Array.isArray(value)) add(value, null)
    else if (value && typeof value === 'object') for (const refs of Object.values(value)) add(refs, null)
  }
  return [...new Set(out)]
}

/**
 * The mundane item a magic one is made from, for its dice or armour class: the
 * name of `baseItem` (`longsword|phb` → `longsword`), or a quarterstaff for a
 * staff that is a melee weapon, as dnd-rules-engine's `baseItemOf`.
 *
 * @param record Raw 5etools magic-item record.
 * @returns The base item's name, or null.
 */
export function magicItemBaseItem(record: Record<string, unknown>): string | null {
  if (typeof record.baseItem === 'string') return renderTags(record.baseItem.split('|')[0]).trim() || null
  return record.staff === true && itemTypeCode(record.type) === 'M' ? 'quarterstaff' : null
}
