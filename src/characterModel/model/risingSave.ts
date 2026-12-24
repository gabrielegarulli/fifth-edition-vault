// The save whose DC goes up each time it is used: a Barbarian's Relentless Rage
// (MYDND-406). Read off the class level a sheet already carries, as
// `rollSpends.ts` does for Indomitable, so an older note needs no rebuild.

import { relentlessRage } from '@vault/derive/vaultDerive.js'

import type { Sheet } from './sheet/sheet'

export interface RisingSave {
  /** Its counter in `feature_uses_used`: how many times it was used since a rest. */
  key: string
  name: string
  /** The save's label on the sheet, `CON`. */
  ability: string
  /** The DC of the first use. */
  dc: number
  /** What each use adds. */
  step: number
  detail: string
}

/** The class lines a sheet states, as `classesOfSheet` reads them. */
type ClassLevels = readonly { name: string; level: number }[]

/**
 * Relentless Rage, for a Barbarian of level 11 or more. A sheet that already
 * lists it among its resources keeps that row instead: two rows would share one
 * counter.
 */
export function risingSaveOf(sheet: Sheet | null | undefined, classes: ClassLevels): RisingSave | null {
  const save = relentlessRage(classes.find(c => c.name.toLowerCase() === 'barbarian')?.level ?? 0)
  if (!save) return null
  if ((sheet?.class_resources ?? []).some(r => r.key === save.key)) return null
  return { ...save, ability: save.ability.toUpperCase() }
}

/** The DC the next use is rolled against. */
export function risingDc(save: RisingSave, used: number): number {
  return save.dc + save.step * Math.max(0, used)
}
