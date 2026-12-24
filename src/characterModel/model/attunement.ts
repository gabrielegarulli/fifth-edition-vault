// How many magic items a character may attune to, read off their sheet
// (MYDND-407): three, or what a class or subclass feature raises it to.

import { attunementLimit } from '@vault/derive/attunement.js'

import type { Sheet } from './sheet/sheet'

/**
 * The limit on this sheet.
 *
 * Read off the whole bake, not `feature_effects`: nothing here is switched on
 * or rolled, and a feat that granted it would be left out of that list. It is
 * never read off a class name, so a homebrew feature raises it the same way. A
 * D&D Beyond sheet has no bake, and one projected before its feature carried
 * the effect has none until it is rebuilt; both read as three.
 */
export function attunementLimitOf(sheet: Pick<Sheet, 'vault_bake'> | null | undefined): number {
  // A hand-edited fence can say anything here.
  const effects: unknown = sheet?.vault_bake?.effects
  return attunementLimit(Array.isArray(effects) ? (effects as Record<string, unknown>[]) : [])
}
