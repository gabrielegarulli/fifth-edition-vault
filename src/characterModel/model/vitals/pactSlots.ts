// Pact Magic's slots, spent and given back apart from the others (MYDND-401).

import { nonNegative, type Vitals } from './fence'

/**
 * A Warlock's slots beside whatever else the character casts from.
 *
 * They come back on a Short Rest and the others do not, so they are counted
 * apart: `pact_slots_used` in `vault-vitals`, **one number and no rank**,
 * because pact slots are all of one rank and a level-up moves that rank. Keyed
 * by rank, the two a Warlock 4 spent at rank 2 would come back unspent at 5.
 */
export interface PactSlots {
  rank: number
  max: number
  /** How many ordinary slots the sheet has at the same rank. */
  ordinary: number
}

/**
 * Spent slots of the pact rank that the ordinary ones cannot account for.
 *
 * Before MYDND-401 both kinds were counted together, by rank. A note written
 * then may say five spent at a rank with three ordinary slots: two were pact
 * slots, whichever the player meant. Anything up to the ordinary maximum stays
 * ordinary, which never gives back on a Short Rest a slot it should not.
 */
function overflow(vitals: Vitals, pact: PactSlots): number {
  return Math.max(0, (vitals.spellSlotsUsed[String(pact.rank)] ?? 0) - nonNegative(pact.ordinary))
}

/** Pact slots spent, the old count's overflow included, clamped to the maximum on read. */
export function pactSpent(vitals: Vitals, pact: PactSlots): number {
  return Math.min(nonNegative(pact.max), vitals.pactSlotsUsed + overflow(vitals, pact))
}

/** Ordinary slots spent at a rank, without what `pactSpent` already counts. */
export function ordinarySpent(vitals: Vitals, rank: number, pact: PactSlots | null | undefined): number {
  const stored = vitals.spellSlotsUsed[String(rank)] ?? 0
  return pact?.rank === rank ? Math.min(stored, nonNegative(pact.ordinary)) : stored
}

/**
 * The overflow moved to `pactSlotsUsed`, so the next change counts from one
 * place. The same object when there is none, which every note written since is.
 */
export function settlePact(vitals: Vitals, pact: PactSlots | null | undefined): Vitals {
  if (!pact || overflow(vitals, pact) === 0) return vitals
  const spellSlotsUsed = { ...vitals.spellSlotsUsed }
  const ordinary = nonNegative(pact.ordinary)
  if (ordinary > 0) spellSlotsUsed[String(pact.rank)] = ordinary
  else delete spellSlotsUsed[String(pact.rank)]
  return { ...vitals, spellSlotsUsed, pactSlotsUsed: pactSpent(vitals, pact) }
}

/** Spend one pact slot, if one is left. */
export function spendPact(vitals: Vitals, pact: PactSlots): Vitals {
  const used = pactSpent(vitals, pact)
  if (used >= nonNegative(pact.max)) return vitals
  return { ...settlePact(vitals, pact), pactSlotsUsed: used + 1 }
}

/** Give back one spent pact slot. */
export function refundPact(vitals: Vitals, pact: PactSlots): Vitals {
  const used = pactSpent(vitals, pact)
  return used === 0 ? vitals : { ...settlePact(vitals, pact), pactSlotsUsed: used - 1 }
}
