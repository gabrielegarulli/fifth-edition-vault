// Every effect that can touch a character's rolls, from the three places they
// are kept: the feat catalog, the sheet and the vitals fence.

import type { ResolvedEffect } from '../../compendium'
import type { Sheet } from './sheet/sheet'
import { declaredEffects } from './strikes'
import type { Vitals } from './vitals'

/** What the Defences tab lists as `worn_defenses` already, and would list twice. */
const WORN_DEFENSE_TYPES = new Set(['resistance', 'immunity', 'vulnerability', 'condition_immunity'])

/**
 * The sheet page's effects, for anything that rolls for a character without
 * being its sheet: the encounter's initiative asks here (MYDND-404), so it
 * cannot see a different Feral Instinct than the sheet does.
 *
 * - `fromCatalog`: the feats', resolved by the caller, which has the catalog.
 *   They come first, so a hand-written effect never displaces a published one,
 *   and `interventions()` offers them in this order.
 * - `feature_effects`: a Vault character's baked class and species effects that
 *   switch on and off or grant a defence (MYDND-48), Rage among them. Already
 *   enveloped by the bake, so they go in as they are.
 * - `worn_effects`: what the worn items add (MYDND-278): Boots of Elvenkind's
 *   Stealth advantage, armour's Stealth disadvantage, the unproficient-armour
 *   penalty, a worn item's dice intervention. Laid over by the loadout overlay,
 *   already gated on attunement or the slot.
 * - the declared ones in `vault-vitals`, for what the catalog does not model.
 */
export function rollEffects(
  sheet: Sheet | null | undefined,
  vitals: Vitals,
  fromCatalog: readonly ResolvedEffect[],
): ResolvedEffect[] {
  return [
    ...fromCatalog,
    ...(Array.isArray(sheet?.feature_effects) ? (sheet.feature_effects as ResolvedEffect[]) : []),
    ...(Array.isArray(sheet?.worn_effects)
      ? (sheet.worn_effects as ResolvedEffect[]).filter(e => !WORN_DEFENSE_TYPES.has(e.type))
      : []),
    ...declaredEffects(vitals.effects),
  ]
}
