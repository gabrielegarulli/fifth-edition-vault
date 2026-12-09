/**
 * The dice a spell rolls, as the flat derived frontmatter keys the spell
 * reader turns into the Cast button (MYDND-49, MYDND-233).
 *
 * A port of `dnd-rules-engine`'s `scripts/lib/spellDice.ts` (MYDND-292), so a
 * spell imported here rolls what the same spell exported there rolls. The
 * engine is another repository, so this is a copy and not an import: change
 * one, change the other.
 *
 * - the damage is the first `{@damage …}` tag in `entries`, never the first
 *   dice in the prose, which may be a duration or a heal;
 * - a heal has no `{@damage}`, a `{@dice …}` and the words "regain(s) … hit
 *   points"; it adds the spellcasting modifier when the prose says so;
 * - upcasting is `{@scaledamage base|ranks|step}` (or `{@scaledice …}`) in
 *   `entriesHigherLevel`, kept only when its base is the die rolled;
 * - a cantrip's growth is `scalingLevelDice`, read **positionally** at
 *   character levels 1, 5, 11 and 17 with `""` for a tier that adds nothing
 *   (True Strike has no level 1). Toll the Dead has two scalings; the first is
 *   its ordinary damage.
 */
import { isRecord } from './mapperHelpers'

/** The derived keys, each absent when the spell rolls nothing of the kind. */
export interface SpellDice {
  damage_dice?: string
  heal_dice?: string
  heal_mod?: boolean
  upcast_dice?: string
  upcast_every?: number
  cantrip_dice?: string[]
}

/** The character levels a cantrip's `cantrip_dice` are read at, in order. */
export const CANTRIP_TIERS = [1, 5, 11, 17] as const

/**
 * Strips the whitespace from a dice formula, which the roll parser wants.
 *
 * @param formula Raw dice text such as `1d4 + 1`.
 * @returns The unspaced formula.
 */
export function normaliseDice(formula: string): string {
  return formula.replace(/\s+/g, '').trim()
}

function firstTag(text: string, tag: string): string | null {
  const match = new RegExp(`\\{@${tag} ([^}|]+)`).exec(text)
  return match ? normaliseDice(match[1]) : null
}

function scaleTag(text: string): { base: string; ranks: string; step: string } | null {
  const match = /\{@scale(?:damage|dice) ([^|}]+)\|([^|}]+)\|([^|}]+)\}/.exec(text)
  return match ? { base: normaliseDice(match[1]), ranks: match[2], step: normaliseDice(match[3]) } : null
}

/**
 * The slot levels each upcast step takes: the steady gap between the ranks a
 * scaling lists (`3,5,7,9` is 2), else 2 when the prose says "every two slot
 * levels", else 1.
 *
 * @param ranks The scale tag's rank list, `3-9` or `3,5,7,9`.
 * @param higherText The serialized higher-level entries.
 * @returns The slot levels per step, at least 1.
 */
export function upcastEvery(ranks: string, higherText: string): number {
  const levels = ranks.split(',').map(rank => rank.trim())
  let gap = 1
  if (levels.length > 1 && levels.every(level => /^\d+$/.test(level))) {
    const numbers = levels.map(Number)
    const gaps = new Set(numbers.slice(1).map((value, index) => value - numbers[index]))
    if (gaps.size === 1) gap = [...gaps][0]
  }
  if (gap > 1) return gap
  return /\b(?:every|each) two (?:spell )?slot levels\b/i.test(higherText) ? 2 : 1
}

/**
 * A cantrip's dice at the four character-level tiers.
 *
 * @param scaling Raw `scalingLevelDice`, one object or an array of them.
 * @returns Four formulas with `""` for an empty tier, or undefined.
 */
export function cantripDice(scaling: unknown): string[] | undefined {
  const first: unknown = Array.isArray(scaling) ? scaling[0] : scaling
  if (!isRecord(first) || !isRecord(first.scaling)) return undefined
  const map = first.scaling
  const tiers = CANTRIP_TIERS.map(level => {
    const value = map[String(level)]
    return typeof value === 'string' ? normaliseDice(value) : ''
  })
  return tiers.some(Boolean) ? tiers : undefined
}

/**
 * Reads every dice key a spell record supports.
 *
 * @param record Raw spell record (`entries`, `entriesHigherLevel`, `scalingLevelDice`).
 * @returns The derived keys; empty when the spell rolls nothing.
 */
export function spellDice(record: Record<string, unknown>): SpellDice {
  const text = JSON.stringify(record.entries ?? [])
  const higher = JSON.stringify(record.entriesHigherLevel ?? [])
  const out: SpellDice = {}

  const damage = firstTag(text, 'damage')
  const scale = scaleTag(higher)
  if (damage) {
    out.damage_dice = damage
  } else if (/regains? (?:a number of )?(?:\{@variantrule )?hit points/i.test(text)) {
    const heal = scale?.base ?? firstTag(text, 'dice')
    if (heal) {
      out.heal_dice = heal
      if (/spellcasting ability modifier/i.test(text)) out.heal_mod = true
    }
  }

  const rolled = out.damage_dice ?? out.heal_dice
  if (scale && rolled && scale.base === rolled) {
    out.upcast_dice = scale.step
    const every = upcastEvery(scale.ranks, higher)
    if (every > 1) out.upcast_every = every
  }

  const cantrip = cantripDice(record.scalingLevelDice)
  if (cantrip) out.cantrip_dice = cantrip
  return out
}
