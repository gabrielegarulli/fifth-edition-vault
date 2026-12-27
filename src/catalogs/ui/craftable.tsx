import { createContext, useContext, type ReactNode } from 'react'

import type { InventoryItem } from '../../characterModel'
import type { MagicItemRow } from '../../compendium'

/** Every row in the party's bags, answered with which magic items they can make. */
export type CraftableFrom = (bag: readonly InventoryItem[]) => (item: MagicItemRow) => boolean

/**
 * The Magic items page's Craftable filter (MYDND-452): a slot, filled by a
 * domain above this one that knows what a harvested part makes. Empty, the page
 * draws no Craftable box and reads no bags.
 */
const CraftableContext = createContext<CraftableFrom | null>(null)

export function CraftableProvider({ craftableFrom, children }: { craftableFrom: CraftableFrom; children: ReactNode }) {
  return <CraftableContext.Provider value={craftableFrom}>{children}</CraftableContext.Provider>
}

/** `null` where nothing fills the slot, which is not a wiring bug. */
export function useCraftableFrom(): CraftableFrom | null {
  return useContext(CraftableContext)
}
