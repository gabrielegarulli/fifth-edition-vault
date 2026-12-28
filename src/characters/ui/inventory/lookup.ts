import { type HydratedRow, type InventoryCatalogs, type InventoryItem, rowLabel } from '../../../characterModel'
import type { MagicItemRow } from '../../../compendium'

// What a bag's row is called, and the catalog's row behind it.
// One file of the sheet's inventory (MYDND-197); CharacterInventory.tsx says what it is.

/** An item as the bag names it. */
export function labelOf(item: InventoryItem, rowById: Map<string, HydratedRow>): string {
  const row = rowById.get(item.id)
  const name = rowLabel(item, row?.magic_item?.name ?? row?.content_item?.name ?? null)
  // Two creatures' Hearts are two rows (MYDND-452), so each says whose it is,
  // on screen and in its buttons' names.
  return item.creature_type ? `${name} (${item.creature_type})` : name
}

/** The catalog's row for a magic item, by its id or by its name. */
export function magicItemOf(
  item: InventoryItem,
  magicItems: InventoryCatalogs['magicItems'],
): MagicItemRow | null {
  if (!item.magic_item_id || !magicItems) return null
  const found =
    magicItems.byId(item.magic_item_id) ??
    magicItems.byName?.(item.magic_item_id) ??
    (item.name ? magicItems.byName?.(item.name) : undefined) ??
    null
  return (found as MagicItemRow | null) ?? null
}
