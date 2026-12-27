// What wearing something does that no item's note says: the seam a domain above
// this one fills, so the overlay can lay its effects and rows over the sheet.

import type { Effect } from '@vault/derive/effects.js'

import type { VaultCharacterJson } from '../vaultCharacter/fence'
import type { EquippedRow, ItemBenefitOpts } from './equipment'
import type { SheetAbility, SheetAttack } from './sheet'
import type { ActiveCampaignRules } from '../../../campaign'

/**
 * Features that depend on what a character wears (MYDND-345): a technique that
 * holds while a suit of armour is on, a fitting on that one suit.
 *
 * **Worked out on read, as everything worn is.** The overlay asks before it
 * derives the sheet, adds the effects to the derivation, and asks for the rows
 * afterwards, once the scores and the proficiency bonus are known. Nothing here
 * is written to a fence but the rows, and those go out as `source: 'item'`,
 * which the next read drops before it adds them again.
 *
 * The rules themselves are elsewhere: this is the shape, so the overlay imports
 * nothing above it. With no source given there are no such features.
 */
export interface WornFeatures {
  /** Already narrowed to what is worn. Each names its own `source`. */
  effects: readonly Effect[]
  /** Combat rows, from the finished numbers. */
  rows?: (numbers: WornFeatureNumbers) => SheetAttack[]
}

export interface WornFeatureNumbers {
  abilities: readonly SheetAbility[]
  proficiencyBonus: number
  /** The character's Unarmed Strike: what it adds to hit and to its die, and what puts it at Disadvantage. */
  unarmed: { attack: number; damageBonus: number; disadvantage: readonly string[] } | null
}

/** Synchronous, because a write's transform is: whatever it reads was read by `load`. */
export type WornFeatureResolver = (worn: readonly EquippedRow[], opts: ItemBenefitOpts) => WornFeatures

export interface WornFeatureSource {
  /** One character's features, read once. `null` when it has none. */
  load(json: VaultCharacterJson): Promise<WornFeatureResolver | null>
  /** Whether a change at this path can change what `load` reads. Without it, any may (MYDND-465). */
  watchesPath?(path: string): boolean
}

/** The campaign's rules as the sheet reads them, and the features they turn on. */
export interface SheetRules extends ActiveCampaignRules {
  wornFeatures?: WornFeatureSource | null
}
