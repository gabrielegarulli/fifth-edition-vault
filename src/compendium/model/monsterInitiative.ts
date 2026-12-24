// A stat block's Initiative: the modifier to roll, and whether the roll has
// Advantage or Disadvantage, off the fence's `"+7 (17)"` or its Dexterity.

import { abilityMod } from '@vault/derive/dnd5e.js'

import { abilitiesOf, type StatblockFence } from './monsters'

/**
 * `"+7 (17)"` → `7`. The modifier out of the fence's initiative string.
 *
 * The notes write it as a signed modifier followed by the passive score in
 * brackets, so the bracketed number is the one that must **not** be read as the
 * modifier: it is the passive initiative, and rolling `1d20+17` for a creature
 * with a +7 modifier is a plausible-looking ten-point error.
 */
export function initiativeMod(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const m = /^\s*([+-]?\s*\d+)/.exec(String(value ?? ''))
  if (!m) return null
  const n = Number(m[1].replace(/\s+/g, ''))
  return Number.isFinite(n) ? n : null
}

/**
 * How far the bracketed passive score is from `10 + modifier`, when that is the
 * 5 the 2024 rules add for Advantage or take for Disadvantage: `"+2 (17)"` → 5.
 * Any other distance is a typo or a homebrew score, and says nothing: 0.
 */
export function initiativePassiveShift(value: unknown): 5 | -5 | 0 {
  const mod = initiativeMod(value)
  const passive = /\((-?\d+)\)/.exec(String(value ?? ''))
  if (mod === null || !passive) return 0
  const shift = Number(passive[1]) - 10 - mod
  return shift === 5 || shift === -5 ? shift : 0
}

export interface MonsterInitiative {
  /** What the roll adds. `null` when the block has neither an Initiative nor scores. */
  mod: number | null
  /** The creature's own Advantage or Disadvantage on the roll. */
  mode: 'advantage' | 'disadvantage' | null
}

/**
 * The Initiative a stat block rolls. A block with no `initiative:` line rolls
 * its Dexterity modifier (MYDND-404): the line is optional in a homebrew note.
 * It used to roll at +0.
 */
export function monsterInitiative(fence: StatblockFence | null | undefined): MonsterInitiative {
  const written = initiativeMod(fence?.initiative)
  if (written !== null) {
    const shift = initiativePassiveShift(fence?.initiative)
    return { mod: written, mode: shift === 5 ? 'advantage' : shift === -5 ? 'disadvantage' : null }
  }
  const dex = Number(abilitiesOf(fence ?? null)?.dex ?? NaN)
  return { mod: Number.isFinite(dex) ? abilityMod(dex) : null, mode: null }
}
