// The attacks a spell's note makes as it is cast: how many, at whom, on which critical, and what is left for the GM (MYDND-447, MYDND-479).

import { cantripTier } from '../../compendium'
import type { SaveAbility } from './area'
import { shapeIn } from './areaShape'
import type { AttackKind } from './reaction'
import { countOf, type SpellTargets } from './targets'

/** An explosion round the target of a hit. Nothing here resolves it: the cast says it, for the GM. */
export interface Burst {
  feet: number
  save: SaveAbility
  /** It comes hit or miss, and the target saves too: what it deals, `2d6 Cold` (Ice Knife's wording). */
  dice?: string
}

export interface SpellStrike {
  /** As the note says it; null where it leaves the choice, or says neither. */
  kind: AttackKind | null
  /** How many attacks the cast makes at the spell's own level. */
  count: number
  /** The slot level past which each level is one more attack. */
  above?: number
  /** The most it ever makes, where a higher slot stops adding. */
  most?: number
  /** One more at each cantrip tier: levels 5, 11 and 17. */
  tiers?: true
  /** "Up to": the caster may stop with fewer. */
  upTo?: true
  /** Each attack has a target of its own, and how close those stand. */
  targets?: SpellTargets
  /** The lowest face that is a critical hit, where it is not 20. */
  critFrom?: number
  /** That face is one lower at each cantrip tier. */
  critTiers?: true
  burst?: Burst
  /** More damage a hit deals at the end of the target's next turn, `2d4 Acid`. */
  later?: string
  /** A miss still deals half of the damage. */
  missHalf?: true
}

/** As a word: a digit is a level, a range or a die (`Level 2 Evocation`). */
const NUMBER = '(?:two|three|four|five|six|seven)'

/**
 * "Make a melee spell attack", "make up to two melee spell attacks", "make a
 * separate ranged spell attack roll", "make two spell attack rolls", "making a
 * ranged spell attack". Not "*whether* you make": that spell offers a save instead.
 */
const ATTACKS = new RegExp(
  `\\b(?<!\\bwhether\\s+you\\s+)mak(?:e|ing)\\s+(up\\s+to\\s+)?(?:an?(?:\\s+separate)?|one|(${NUMBER}))\\s+(?:(melee|ranged)(\\s+or\\s+ranged)?\\s+)?spell\\s+attacks?\\b(?:\\s+rolls?)?`,
  'i',
)

/** An option's bold label. An attack under one is a choice, or comes with a later action. */
const LABEL = /^\s*\*\*[^*\n]+\*\*/m

/** Where a higher slot's or level's text starts; the merged notes have lost its bold. */
const HIGHER = /(?:\*\*)?\b(?:Using\s+a\s+Higher-Level\s+Spell\s+Slot|At\s+Higher\s+Levels|Cantrip\s+Upgrade)\./i

/**
 * What an attack that is not the cast's follows, in its own paragraph: an
 * action, a Bonus Action or a Reaction of its own, somebody else's hand, or a
 * list of effects to choose from.
 */
const LATER =
  /\b(?:as|use|take)\s+(?:an?|your)\s+(?:(?:bonus|magic)\s+)?(?:re)?action\b|\bor\s+someone\s+else\s+can\b|\bone\s+of\s+the\s+following\s+effects\b/i

/** "When you cast this spell and as a Bonus Action on later turns": the first of them is the cast's. */
const ON_CAST = /\bwhen\s+you\s+cast\s+(?:this|the)\s+spell\b(?![^.]*\bone\s+of\s+the\s+following\b)/i

/**
 * Damage no key of the note holds: Hit Dice expended on the cast, or dice that
 * grow with each hit. Rolling to hit for the wrong dice would take the wrong
 * hit points off.
 */
const UNREADABLE = /\bexpend\s+\w+\s+Hit\s+Point\s+Dice\b|\bon\s+the\s+(?:first|second)\s+hit\b/i

/** "On a hit, the target ... explodes in a 5-foot Emanation. Each creature other than the target ... makes a Dexterity saving throw". */
const BURSTS = /\bexplo(?:des|sion)\b[^.]*?\b(\d+)-foot\s+Emanation\b[^.]*\.\s+Each\s+creature\s+other\s+than\s+the\s+target\b[^.]*?\b(Str|Dex|Con|Int|Wis|Cha)\w+\s+saving\s+throw\b/i

/** "Hit or miss, the shard then explodes. The target and each creature within 5 feet of it must succeed on a Dexterity saving throw or take 2d6 Cold damage". */
const BURSTS_ALWAYS =
  /\bhit\s+or\s+miss,[^.]*\bexplodes\.\s+The\s+target\s+and\s+each\s+creature\s+within\s+(\d+)\s+feet\s+of\s+it\b[^.]*?\b(Str|Dex|Con|Int|Wis|Cha)\w+\s+saving\s+throw\s+or\s+take\s+(\d+d\d+\s+\w+)\s+damage\b/i

/** "and 2d4 Acid damage at the end of its next turn". */
const LATER_DAMAGE = /\bon\s+a\s+hit,[^.]*\band\s+(\d+d\d+\s+\w+)\s+damage\s+at\s+the\s+end\s+of\s+its\s+next\s+turn\b/i

const MISS_HALF = /\bon\s+a\s+miss,[^.]*\bhalf\s+as\s+much\b/i

/** "Critical Hit if the number on the d20 is 18 or higher", "Critical Hit with this spell if you roll a 19 or higher". */
const CRIT_FROM = /\bcritical\s+hit\b[^.]*?\b(1\d)\s+or\s+higher\b/i

/** "The minimum roll you need on the d20 to score a Critical Hit decreases by 1 when you reach". */
const CRIT_TIERS = /\bcritical\s+hit\s+decreases\s+by\s+1\s+when\s+you\s+reach\b/i

/** "One additional ray for each spell slot level above 2", "one more dart, ..., for each slot level above 1st", "an additional blast". */
const ONE_MORE = /\b(?:creates?|makes?)\s+(?:an|one)\s+(?:additional|more)\s+(?:\w+\s+){0,3}?\w+(?:,[^.]*?,)?\s+for\s+each\s+(?:spell\s+)?slot\s+level\s+above\s+(\d+)/i

const MOST = /\bto\s+a\s+maximum\s+of\s+(\d+)\b/i

/** "An additional attack when you reach levels 5 (2 attacks)", "two sparks at 5th level, three sparks at 11th level". */
const ONE_MORE_A_TIER =
  /\b(?:make|creates?)\s+an\s+additional\s+\w+[^.]*?\bwhen\s+you\s+reach\s+levels?\s+5\b|\btwo\s+\w+\s+at\s+(?:5th\s+level|level\s+5)\b/i

/** "For each ray", "against each target": how many is said before it, of the same thing. Not past "On a hit", which a note may reach with no full stop. */
const FOR_EACH = /^(?:(?!\bon\s+a\s+hit\b)[^.])*?\b(?:for|against)\s+each\s+(\w+)\b/i

const TOGETHER = /\bwithin\s+(\d+)\s+feet\s+of\s+each\s+other\b/i

/** How many of `noun` the prose makes or lets the caster choose, and whether that is "up to". */
function numberOf(noun: string, before: string): { count: number; upTo: boolean } | null {
  // A dart may be a missile a sentence later: any number of made things will do, a number of creatures only for creatures.
  const isTarget = /^(?:target|creature)$/i.test(noun)
  const things = isTarget ? '(?:targets|creatures)' : '(?!targets\\b|creatures\\b|feet\\b|foot\\b)'
  const said = new RegExp(`\\b(up\\s+to\\s+)?(${NUMBER})\\s+${things}`, 'i').exec(before)
  const count = said ? countOf(said[2]) : null
  return said && count !== null ? { count, upTo: said[1] !== undefined } : null
}

/**
 * The attacks a note makes as it is cast, or null: where it makes none, makes
 * them later, or leaves something this cannot settle.
 *
 * A note that names a shape before its attack has an area, whose attack comes
 * later (a sphere whose bolts leap out on a Bonus Action); one that asks a save
 * first is that save's. The table of attack spells (`attackCount`) is still
 * asked before this.
 */
export function parseSpellStrike(note: string): SpellStrike | null {
  const higherAt = HIGHER.exec(note)?.index ?? note.length
  const body = note.slice(0, higherAt)
  const attack = ATTACKS.exec(body)
  if (!attack) return null
  const before = body.slice(0, attack.index)
  const after = body.slice(attack.index + attack[0].length)
  const shape = shapeIn(body)
  if (shape && shape.index < attack.index) return null
  if (LABEL.test(before) || /(?:^|\n)[ \t]*[-*•][^\n]*$/.test(before)) return null
  if (/\bsaving\s+throw\b/i.test(before) || UNREADABLE.test(body)) return null
  const paragraph = before.slice(before.search(/(?:(?!\n\s*\n)[\s\S])*$/))
  if (LATER.test(paragraph) && !ON_CAST.test(paragraph)) return null

  const each = FOR_EACH.exec(after)
  const said = attack[2] ? { count: countOf(attack[2]), upTo: attack[1] !== undefined } : each ? numberOf(each[1], before) : { count: 1, upTo: false }
  if (!said || said.count === null) return null

  const higher = note.slice(higherAt)
  // "The spell creates more than one spark when you reach higher levels" is a paragraph with no label.
  const tiers = ONE_MORE_A_TIER.test(higher) || ONE_MORE_A_TIER.test(after)
  const above = ONE_MORE.exec(higher)
  const most = above ? MOST.exec(higher) : null
  const together = TOGETHER.exec(before)
  const ownTarget = each !== null && /^(?:target|creature)$/i.test(each[1])
  const crit = CRIT_FROM.exec(body)
  const always = BURSTS_ALWAYS.exec(body)
  const onHit = BURSTS.exec(body)
  const burst = always ?? onHit
  const later = LATER_DAMAGE.exec(body)
  return {
    kind: attack[3] && !attack[4] ? (attack[3].toLowerCase() as AttackKind) : null,
    count: said.count,
    ...(above ? { above: Number(above[1]) } : {}),
    ...(most ? { most: Number(most[1]) } : {}),
    ...(tiers ? { tiers: true as const } : {}),
    ...(said.upTo ? { upTo: true as const } : {}),
    ...(ownTarget
      ? { targets: { count: said.count, above: null, near: together ? { feet: Number(together[1]), of: 'all' as const } : null } }
      : {}),
    ...(crit ? { critFrom: Number(crit[1]) } : {}),
    ...(crit && CRIT_TIERS.test(higher) ? { critTiers: true as const } : {}),
    ...(burst
      ? { burst: { feet: Number(burst[1]), save: burst[2].toUpperCase() as SaveAbility, ...(always ? { dice: always[3].replace(/\s+/g, ' ') } : {}) } }
      : {}),
    ...(later ? { later: later[1].replace(/\s+/g, ' ') } : {}),
    ...(MISS_HALF.test(body) ? { missHalf: true as const } : {}),
  }
}

/** How many attacks it makes, cast with a slot of this rank by a character of this level. */
export function strikeCount({ count, above, most, tiers }: SpellStrike, rank: number, characterLevel: number): number {
  const all = count + (above === undefined ? 0 : Math.max(0, rank - above)) + (tiers ? cantripTier(characterLevel) : 0)
  return Math.min(all, most ?? all)
}

/** The lowest face that is a critical hit for a character of this level. */
export const strikeCritFrom = ({ critFrom = 20, critTiers }: SpellStrike, characterLevel: number): number =>
  critFrom - (critTiers ? cantripTier(characterLevel) : 0)

/** What a hit leaves for the GM. */
export const burstLine = ({ feet, save, dice }: Burst, dc: number | null): string => {
  const saves = `makes a ${dc === null ? '' : `DC ${dc} `}${save} save`
  return dice
    ? `Hit or miss, it bursts: the target and each creature within ${feet} ft of it ${saves}, or takes ${dice} damage, before what a higher slot adds. That is the GM's to roll`
    : `It bursts: each other creature within ${feet} ft of the target ${saves}, or takes half the damage. That is the GM's to roll`
}

/** Everything the attacks leave for the GM, given how they went. `landed` counts the hits, and those no AC could judge. */
export function strikeLines({ burst, later, missHalf }: SpellStrike, { landed, missed }: { landed: number; missed: number }, dc: number | null): string[] {
  return [
    burst && (landed > 0 || (burst.dice && missed > 0)) ? burstLine(burst, dc) : null,
    later && landed > 0 ? `${later} damage more at the end of the target's next turn, before what a higher slot adds. That is the GM's to roll` : null,
    missHalf && missed > 0 ? "A miss still deals half the initial damage. That is the GM's to roll" : null,
  ].filter(line => line !== null)
}
