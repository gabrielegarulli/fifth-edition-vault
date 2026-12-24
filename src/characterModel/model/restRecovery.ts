// What a character's own features give back at a rest, beyond what every rest
// does: Human's Resourceful, Ranger's Tireless (MYDND-405).

import { isActivated } from '@vault/derive/effects.js'

import type { Sheet } from './sheet/sheet'

/** Handed to `shortRest` and `longRest`. A key is absent when nothing grants it. */
export interface RestRecovery {
  /** Heroic Inspiration, gained. */
  inspiration?: true
  /** Levels of Exhaustion off, on top of the one a long rest takes. */
  exhaustion?: number
}

/**
 * The `rest_recovery` effects on the sheet, for one kind of rest.
 *
 * Read off `feature_effects`, never a class or species name: a homebrew species
 * with Resourceful's effect gets it, and a sheet projected before MYDND-405 has
 * none until it is rebuilt. An activated one is refused, since a rest is not the
 * moment anybody switches something on.
 */
export function restRecovery(sheet: Sheet | null | undefined, rest: 'short_rest' | 'long_rest'): RestRecovery {
  const out: RestRecovery = {}
  for (const effect of Array.isArray(sheet?.feature_effects) ? sheet.feature_effects : []) {
    if (effect?.type !== 'rest_recovery' || effect.rest !== rest || isActivated(effect)) continue
    if (effect.recovers === 'heroic_inspiration') out.inspiration = true
    if (effect.recovers === 'exhaustion') {
      const levels = typeof effect.amount === 'number' ? Math.max(0, Math.floor(effect.amount)) : 1
      if (levels > 0) out.exhaustion = (out.exhaustion ?? 0) + levels
    }
  }
  return out
}
