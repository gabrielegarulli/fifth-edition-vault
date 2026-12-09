// Spell cast option calculation (`castOptions`) and aiming state types shared
// by `CastButton.tsx`, `aimedCast.ts`, and `castMenus.ts`.

import type { SpellRow } from '../../compendium'
import { spellRoll, type CastCost, type SpellRoll } from '../../characterModel'
import type { SpellConditionSpec } from '../model/condition'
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
  /** The tokens chosen so far, one per attack. */
  picks: string[]
  /** Whether a hit pushes, where this spell can. */
  pushing: boolean
  /** Whether it pulls, where this spell can (MYDND-319): on a hit, or on the failed save the GM says. */
  pulling: boolean
  /** Condition spec parsed from the spell note, if any (MYDND-323). */
  condition: SpellConditionSpec | null
  /** Whether to apply the spell's condition(s) on a hit / failed save. */
  applyingCondition: boolean
  /** Selected option for choice-condition spells (`Blinded or Deafened`). */
  chosenCondition: string | null
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

/**
 * The ways this spell can be cast right now, cheapest first.
 *
 * @param level the spell's level; 0 is a cantrip
 * @param max   slot maxima, index `rank - 1`
 * @param used  slots spent, keyed by rank
 * @param prepared false for a spellbook spell that is not prepared — it can
 *   still be cast as a ritual, and only that way
 * @param row the spell's note, for its dice; null rolls nothing
 * @param damageBonus a flat amount on its damage (Agonizing Blast, MYDND-178)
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
  row = null,
  characterLevel = 1,
  spellMod = 0,
  damageBonus = 0,
  healBonus,
}: {
  name: string
  level: number
  concentration: boolean
  ritual: boolean
  prepared?: boolean
  max: readonly number[]
  used: Readonly<Record<string, number>>
  row?: SpellRow | null
  characterLevel?: number
  spellMod?: number
  damageBonus?: number
  healBonus?: (rank: number, slot: boolean) => number
}): CastOption[] {
  const conc = concentration ? name : null
  const rollAt = (rank: number, slot: boolean): SpellRoll | null =>
    row
      ? spellRoll({ ...row, level }, { rank, characterLevel, spellMod, damageBonus, healBonus: healBonus?.(rank, slot) ?? 0 })
      : null
  const withDice = (detail: string, roll: SpellRoll | null): string => (roll ? `${detail} · ${roll.formula}` : detail)

  if (level <= 0) {
    const roll = rollAt(0, false)
    return [{ label: 'Cast', detail: withDice('at will', roll), cost: { concentration: conc }, roll, rank: 0 }]
  }

  const out: CastOption[] = []
  if (prepared) {
    for (let rank = level; rank <= max.length; rank += 1) {
      const left = (max[rank - 1] ?? 0) - (used[String(rank)] ?? 0)
      if (left <= 0) continue
      const roll = rollAt(rank, true)
      out.push({
        label: rank === level ? `Cast at ${ORDINAL[rank]}` : `Upcast to ${ORDINAL[rank]}`,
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
