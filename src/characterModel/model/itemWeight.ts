// What a bag's rows weigh, by the notes of the items they name.

import type { InventoryItem } from './inventory'

/** What a weight is read from: a catalog row's name and its pounds. */
export interface WeighedRow {
  name?: string | null
  weight?: number | null
}

/** The item catalogs, by id. `byId` is synchronous: the Atlas mirror runs inside a write's transform. */
export interface WeighedCatalogs {
  items?: { byId(id: string): WeighedRow | null | undefined }
  magicItems?: { byId(id: string): WeighedRow | null | undefined }
}

/**
 * A bag row's catalog name and weight. A magic item with no weight of its own
 * weighs what its base item does (a +1 longsword, a longsword).
 */
export function catalogEntryOf(item: InventoryItem, catalogs: WeighedCatalogs | undefined): { name: string | null; weight: number | null } {
  const magic = item.magic_item_id ? catalogs?.magicItems?.byId(item.magic_item_id) : null
  const mundane = item.content_item_id ? catalogs?.items?.byId(item.content_item_id) : null
  const base = item.base_content_item_id ? catalogs?.items?.byId(item.base_content_item_id) : null
  const weight = [magic?.weight, mundane?.weight, base?.weight].find(
    (w): w is number => typeof w === 'number' && Number.isFinite(w) && w > 0,
  )
  return { name: magic?.name || mundane?.name || null, weight: weight ?? null }
}

/**
 * What the bag weighs, and how many rows no note gives a weight for
 * (MYDND-408): 383 of the 603 real item notes have one, so a total without
 * that count would pass for the whole. Coins are not weighed.
 */
export function bagWeight(items: readonly InventoryItem[], catalogs: WeighedCatalogs): { pounds: number; unweighed: number } {
  let pounds = 0
  let unweighed = 0
  for (const item of items) {
    const quantity = Number(item.quantity)
    if (!(quantity > 0)) continue
    const { weight } = catalogEntryOf(item, catalogs)
    if (weight === null) unweighed += 1
    else pounds += weight * quantity
  }
  // An arrow is 0.05 lb., so a sum of them is not a round number in binary.
  return { pounds: Math.round(pounds * 100) / 100, unweighed }
}
