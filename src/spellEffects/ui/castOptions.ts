// Spell cast option calculation (`castOptions`) and aiming state types shared
// by `CastButton.tsx`, `aimedCast.ts`, and `castMenus.ts`.

import type { SpellRow } from '../../compendium'
import { rollText, spellRoll, type CastCost, type PactSlots, type SpellRoll } from '../../characterModel'
import type { SpellConditionSpec } from '../model/condition'
import type { CoverChoice } from '../model/cover'
import { whyNotTarget, type SpellTargets } from '../model/targets'
import type { ReadyAim } from '../obsidian/bridge'

export interface CastOption {
  label: string
  detail: string
  cost: CastCost
  /** What this rank rolls, or null. */
  roll: SpellRoll | null
  /** The rank it is cast at, 0 for a cantrip: Scorching Ray has a ray per rank. */
  rank: number
}

/** A cast waiting on its targets. Nothing has been paid while one exists. */
export interface Aiming {
  option: CastOption
  aim: ReadyAim
  /** How many attacks this cast makes, or null for a spell that makes none. */
  attacks: number | null
  /** How many targets save against it at this rank, where that is more than one (MYDND-419); else null. */
  several: number | null
  /** The tokens chosen so far, one per attack or per target. */
  picks: string[]
  /** Whether a hit, or a failed save, pushes, where this spell can. */
  pushing: boolean
  /** Whether the attack a smite adds to was a critical hit (MYDND-417): the player says, no roll here can. */
  critical: boolean
  /** Whether a hit pulls, where this spell can (MYDND-319). */
  pulling: boolean
  /** Condition spec parsed from the spell note, if any (MYDND-323). */
  condition: SpellConditionSpec | null
  /** Whether to apply the spell's condition(s) on a hit / failed save. */
  applyingCondition: boolean
  /** Selected option for choice-condition spells (`Blinded or Deafened`). */
  chosenCondition: string | null
  /** The cover its targets are judged with (MYDND-409). */
  cover: CoverChoice
}

/** How many tokens this cast asks for, at most. */
export const wantedPicks = ({ several, attacks }: Aiming): number => several ?? attacks ?? 1

/** Whether each token may be chosen once: a save's targets, and the attacks of a note that says *each target* (MYDND-479). */
export const ownTargets = ({ several, attacks, condition }: Aiming): SpellTargets | null =>
  (several !== null ? condition?.targets : attacks !== null ? condition?.attack?.targets : null) ?? null

/** Why a token cannot be this cast's next target, or null. Most attacks may take the same one again; a save may not. */
export const refusalOf = (aiming: Aiming, id: string): string | null => {
  const targets = ownTargets(aiming)
  return targets ? whyNotTarget(targets, aiming.picks, id, (to, feet, from) => aiming.aim.within(to, feet, from)) : null
}

/** Whether the player may cast at the tokens chosen so far: a save's targets, or attacks the note counts as "up to". */
export const mayStop = ({ several, attacks, condition, picks }: Aiming): boolean =>
  picks.length > 0 && (several !== null || (attacks !== null && condition?.attack?.upTo === true))

/** Whether there is nobody left to ask for: every target is chosen, or no other token can be one. */
export const isAimed = (aiming: Aiming): boolean =>
  aiming.picks.length >= wantedPicks(aiming) || (aiming.picks.length > 0 && aiming.aim.targets.every(t => refusalOf(aiming, t.id) !== null))

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

/**
 * The ways this spell can be cast right now, cheapest first.
 *
 * @param level the spell's level; 0 is a cantrip
 * @param max   slot maxima, index `rank - 1`, pact slots left out
 * @param used  slots spent, keyed by rank
 * @param pact  the Pact Magic slots and how many are left (MYDND-401): an option
 *   of their own, before the ordinary slots of the same rank
 * @param prepared false for a spellbook spell that is not prepared — it can
 *   still be cast as a ritual, and only that way
 * @param row the spell's note, for its dice; null rolls nothing
 * @param damageBonus a flat amount on its damage (Agonizing Blast, MYDND-178)
 * @param extraBonus the same on its second kind of damage, where the feature
 *   names that type (MYDND-441)
 * @param healBonus what a heal adds at a rank, cast with a slot or not
 *   (Disciple of Life, MYDND-285)
 */
export function castOptions({
  name,
  level,
  concentration,
  ritual,
  prepared = true,
  max,
  used,
  pact = null,
  row = null,
  characterLevel = 1,
  spellMod = 0,
  damageBonus = 0,
  extraBonus = 0,
  healBonus,
}: {
  name: string
  level: number
  concentration: boolean
  ritual: boolean
  prepared?: boolean
  max: readonly number[]
  used: Readonly<Record<string, number>>
  pact?: { slots: PactSlots; left: number } | null
  row?: SpellRow | null
  characterLevel?: number
  spellMod?: number
  damageBonus?: number
  extraBonus?: number
  healBonus?: (rank: number, slot: boolean) => number
}): CastOption[] {
  const conc = concentration ? name : null
  const rollAt = (rank: number, slot: boolean): SpellRoll | null =>
    row
      ? spellRoll({ ...row, level }, { rank, characterLevel, spellMod, damageBonus, extraBonus, healBonus: healBonus?.(rank, slot) ?? 0 })
      : null
  const withDice = (detail: string, roll: SpellRoll | null): string => (roll ? `${detail} · ${rollText(roll)}` : detail)

  if (level <= 0) {
    const roll = rollAt(0, false)
    return [{ label: 'Cast', detail: withDice('at will', roll), cost: { concentration: conc }, roll, rank: 0 }]
  }

  const out: CastOption[] = []
  if (prepared) {
    // Named only beside ordinary slots: a Warlock's are the only ones there are.
    const pactName = max.some(n => n > 0) ? ' (Pact)' : ''
    for (let rank = level; rank <= max.length; rank += 1) {
      const cast = rank === level ? `Cast at ${ORDINAL[rank]}` : `Upcast to ${ORDINAL[rank]}`
      if (pact && pact.slots.rank === rank && pact.left > 0) {
        const roll = rollAt(rank, true)
        out.push({
          label: `${cast}${pactName}`,
          detail: withDice(`${pact.left} left`, roll),
          cost: { slot: { rank, max: pact.slots.max, pact: pact.slots }, concentration: conc },
          roll,
          rank,
        })
      }
      const left = (max[rank - 1] ?? 0) - (used[String(rank)] ?? 0)
      if (left <= 0) continue
      const roll = rollAt(rank, true)
      out.push({
        label: cast,
        detail: withDice(`${left} left`, roll),
        cost: { slot: { rank, max: max[rank - 1] }, concentration: conc },
        roll,
        rank,
      })
    }
  }
  // A ritual takes ten minutes longer and no slot (and, for a wizard, need not
  // be prepared). It is cast at the spell's own level.
  if (ritual) {
    const roll = rollAt(level, false)
    out.push({
      label: 'As a ritual',
      detail: withDice('+10 min, no slot', roll),
      cost: { concentration: conc },
      roll,
      rank: level,
    })
  }
  return out
}
