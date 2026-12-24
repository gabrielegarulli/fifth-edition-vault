// Whose space a creature may move through, and which tokens are on its side
// (MYDND-409).

import type { RawToken } from './beam'

/**
 * 2024, *Moving around Other Creatures*: you can pass through the space of an
 * ally, an Incapacitated creature, a Tiny one, or one two sizes larger or smaller
 * than you. That space is Difficult Terrain "unless that creature is Tiny or your
 * ally". You can never end a move there, which `reachableCells` holds to.
 */
export type SpaceRule = 'blocked' | 'difficult' | 'clear'

/** The conditions under which a creature is Incapacitated: itself, and the four that include it. */
export const INCAPACITATING: readonly string[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const

/** Atlas' footprint multiplier for each size, in `SIZES`' order. */
const FOOTPRINTS = [0.75, 0.875, 1, 1.5, 2, 2.5] as const

/** A token's size by its footprint alone; one with none is Medium, as Atlas draws it. */
function footprintRank(size: unknown): number {
  const n = typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 1
  let rank = 0
  FOOTPRINTS.forEach((footprint, i) => {
    if (Math.abs(footprint - n) < Math.abs(FOOTPRINTS[rank] - n)) rank = i
  })
  return rank
}

/**
 * A creature's size, 0 for Tiny to 5 for Gargantuan. Its note says first, as it
 * does for a push: a Huge statblock on a token left at the default size is still
 * Huge. A note that names several (`Small/Medium`, 160 in Lore) is settled by the
 * token where its footprint is one of them, and by the first named where it is not.
 */
export function sizeRank(noteSize: unknown, tokenSize: unknown): number {
  const byToken = footprintRank(tokenSize)
  const named = typeof noteSize === 'string' ? noteSize.toLowerCase().split(/[^a-z]+/) : []
  const ranks = named.map(word => (SIZES as readonly string[]).indexOf(word)).filter(rank => rank >= 0)
  if (ranks.length === 0 || ranks.includes(byToken)) return byToken
  return ranks[0]
}

/**
 * The side a token fights on, as Atlas decides it (`sideOf` in its initiative):
 * the one the GM set, else the players' for a token that sees or is a character's.
 */
export function sideOf(token: RawToken, isCharacter: boolean): string {
  if (typeof token.side === 'string' && token.side !== '') return token.side
  const vision = token.vision as { enabled?: unknown } | null | undefined
  return isCharacter || vision?.enabled === true ? 'players' : 'opponents'
}

/** What decides whether a creature's space can be moved through. */
export interface Occupant {
  side: string
  /** `sizeRank`'s. */
  size: number
  incapacitated: boolean
}

/** How `mover` meets the space of `other`. */
export function spaceRule(mover: Pick<Occupant, 'side' | 'size'>, other: Occupant): SpaceRule {
  if (other.side === mover.side || other.size === 0) return 'clear'
  if (other.incapacitated || Math.abs(other.size - mover.size) >= 2) return 'difficult'
  return 'blocked'
}
