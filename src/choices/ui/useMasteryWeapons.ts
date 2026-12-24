// Every weapon note naming a mastery, for the class's picker and Weapon Master's.

import type { ItemRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useDetails } from '../../platform/host'
import { masteryWeaponOf, WEAPON_ITEM_TYPES, type MasteryWeapon } from '../model/choices'

/**
 * The mastery is in each weapon's fence, so the weapon notes are read, and only
 * when something asks (`wanted`). `weapons` is null while they are, and when one
 * could not be (`error`): a short list would read as "no such mastery".
 */
export interface MasteryWeaponsState {
  weapons: MasteryWeapon[] | null
  error: string | null
}

export function useMasteryWeapons(items: readonly ItemRow[], wanted: boolean): MasteryWeaponsState {
  const compendium = useCompendium()
  const rows = items.filter(i => WEAPON_ITEM_TYPES.includes(i.itemType ?? ''))
  const { details, loading, error } = useDetails(compendium.items, wanted ? rows.map(w => w.id) : [])
  if (!wanted) return { weapons: [], error: null }
  return { weapons: loading ? null : rows.flatMap(w => masteryWeaponOf(w, details.get(w.id)?.fence) ?? []), error }
}
