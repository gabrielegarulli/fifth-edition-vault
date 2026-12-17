// Pure shop shelf search, item mapping, and custom price parsing (MYDND-313).

import { copperLabel, kindOf, kindShelf, type ItemRow, type MagicItemRow } from '../../compendium'
import type { MagicShopItem, MundaneShopItem } from '../store/shop'

export type ShelfFilter = 'all' | 'gear' | 'magic'

export type CoinUnit = 'pp' | 'gp' | 'sp' | 'cp'

export type ShelfEntry =
  | { kind: 'mundane'; row: ItemRow }
  | { kind: 'magic'; row: MagicItemRow }

const COIN_CP: Record<CoinUnit, number> = {
  pp: 1000,
  gp: 100,
  sp: 10,
  cp: 1,
}

export const COIN_UNITS: readonly CoinUnit[] = ['gp', 'sp', 'cp', 'pp']

/**
 * Convert a human-typed price + coin unit into an integer copper count.
 *
 * Accepts positive integers or decimals that resolve to whole copper pieces
 * (`"2.5"` in `gp` → `250`, `"1.5"` in `sp` → `15`). Rejects empty input,
 * zero/negative values, and fractional copper (`"1.5"` in `cp` → `null`)
 * because copper is the smallest coin the purse can hold.
 */
export function parsePriceToCp(amountText: string, unit: CoinUnit): number | null {
  const trimmed = amountText.trim()
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null
  const amount = Number(trimmed)
  if (!Number.isFinite(amount) || amount <= 0) return null
  const rawCp = amount * COIN_CP[unit]
  const rounded = Math.round(rawCp)
  if (rounded <= 0 || Math.abs(rawCp - rounded) > 1e-6) return null
  return rounded
}

/**
 * Format a unit or line price in copper for shelf and till display.
 * Unlike `copperLabel` (which maps `0` to `—`), a free `0 cp` item prints
 * `"Free"` on the shelf or `"0 cp"` in totals.
 */
export function shelfPriceLabel(cp: number | null, zeroText = 'Free'): string {
  if (cp == null) return '—'
  if (cp === 0) return zeroText
  return copperLabel(cp) ?? '—'
}

/** Build the `ShopItem` shape for a magic-item catalog row. */
export function magicRowToShopItem(row: MagicItemRow): MagicShopItem {
  return {
    kind: 'magic',
    id: row.id,
    name: row.name,
    rarity: row.rarity,
    // The shape `magicItemValue.js` reads, spelled exactly as `MagicItemsPage`
    // spells it — one mapping, so a price quoted on the shelf is the price
    // charged at the till.
    row: { rarity_id: row.rarity, value_cp: row.valueCp, component_type: null, item_type: row.itemType },
  }
}

/** Build the `ShopItem` shape for a mundane-item catalog row. */
export function mundaneRowToShopItem(row: ItemRow): MundaneShopItem {
  return {
    kind: 'mundane',
    id: row.id,
    name: row.name,
    costCp: row.costCp,
  }
}

/** Subtitle for a mundane item row on the shop shelf (`Mundane · martial melee weapon`). */
export function mundaneShelfSub(row: Pick<ItemRow, 'itemType' | 'weaponCategory'>): string {
  const type = row.itemType?.trim()
  const cat = row.weaponCategory?.trim().toLowerCase()
  if (type) {
    const lowerType = type.toLowerCase()
    const detail = cat && !lowerType.includes(cat) ? `${cat} ${lowerType}` : lowerType
    return `Mundane · ${detail}`
  }
  return `Mundane · ${kindShelf(kindOf(row)).chipLabel.toLowerCase()}`
}

/** Stable till-line key for a custom purchase or service. */
export function customTillKey(name: string, unitCp: number, addToInventory: boolean): string {
  return `buy:custom:${addToInventory ? 'pack' : 'service'}:${unitCp}:${name.trim().toLowerCase()}`
}

/**
 * Search across mundane items, magic items, or both, keeping the 2-character
 * threshold and ranking exact/prefix matches ahead of substring matches.
 */
export function searchShopShelf(
  items: readonly ItemRow[],
  magicItems: readonly MagicItemRow[],
  query: string,
  filter: ShelfFilter,
  limit = 25,
): ShelfEntry[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []

  const matches: ShelfEntry[] = []
  if (filter === 'all' || filter === 'gear') {
    for (const row of items) {
      if (row.name.toLowerCase().includes(q)) matches.push({ kind: 'mundane', row })
    }
  }
  if (filter === 'all' || filter === 'magic') {
    for (const row of magicItems) {
      if (row.name.toLowerCase().includes(q)) matches.push({ kind: 'magic', row })
    }
  }

  const rank = (name: string): number => {
    const lower = name.toLowerCase()
    if (lower === q) return 0
    if (lower.startsWith(q)) return 1
    return 2
  }

  matches.sort(
    (a, b) =>
      rank(a.row.name) - rank(b.row.name) ||
      a.row.name.localeCompare(b.row.name) ||
      (a.kind === b.kind ? 0 : a.kind === 'mundane' ? -1 : 1),
  )

  return matches.slice(0, limit)
}
