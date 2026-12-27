/**
 * The dice a spell rolls, as the flat derived frontmatter keys the spell
 * reader turns into the Cast button (MYDND-49, MYDND-233).
 *
 * A port of `dnd-rules-engine`'s `scripts/lib/spellDice.ts` (MYDND-292), so a
 * spell imported here rolls what the same spell exported there rolls. The
 * engine is another repository, so this is a copy and not an import: change
 * one, change the other.
 *
 * - the damage is the first `{@damage …}` tag in `entries` that the cast deals,
 *   not a rider, a heal or later damage (`castDamage`, MYDND-468), and never
 *   the first dice in the prose, which may be a duration;
 * - a heal has no `{@damage}`, a `{@dice …}` and the words "regain(s) … hit
 *   points"; it adds the spellcasting modifier when the prose says so;
 * - upcasting is `{@scaledamage base|ranks|step}` (or `{@scaledice …}`) in
 *   `entriesHigherLevel`, kept only when a base is the die rolled, or plain dice
 *   in the sentence that raises that die (MYDND-448);
 * - a cantrip's growth is `scalingLevelDice`, read **positionally** at
 *   character levels 1, 5, 11 and 17 with `""` for a tier that adds nothing
 *   (True Strike has no level 1). Toll the Dead has two scalings; the first is
 *   its ordinary damage;
 * - a second kind of damage that lands with the first (Flame Strike's
 *   `{@damage 5d6} Fire damage and {@damage 5d6} Radiant damage`) has its own
 *   dice, types and growth (MYDND-441).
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
  extra_damage_dice?: string
  extra_damage_types?: string[]
  extra_upcast_dice?: string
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

/**
 * The first scaling tag. `bases` is a list because one tag can scale two rolls:
 * Acid Arrow's `4d4;2d4` is its first damage and its later one (MYDND-448).
 */
function scaleTag(text: string): { bases: string[]; ranks: string; step: string; sentence: string } | null {
  const m = /\{@scale(?:damage|dice) ([^|}]+)\|([^|}]+)\|([^|}]+)\}/.exec(text)
  return m
    ? { bases: m[1].split(';').map(normaliseDice), ranks: m[2], step: normaliseDice(m[3]), sentence: sentenceAt(text, m.index) }
    : null
}

/** The sentences of serialized entries: a full stop ends one, and so does the entry's own quote. */
const sentencesOf = (text: string): string[] => text.split(/\.(?=[\s"\\])|"/)

/** The sentence `index` falls in. */
function sentenceAt(text: string, index: number): string {
  let start = 0
  for (const m of text.matchAll(/\.(?=[\s"\\])|"/g)) {
    if (m.index >= index) return text.slice(start, m.index)
    start = m.index + m[0].length
  }
  return text.slice(start)
}

/**
 * The slot levels each upcast step takes: the steady gap between the ranks a
 * scaling lists (`3,5,7,9` is 2), else 2 when the prose says "every two slot
 * levels", else 1.
 *
 * @param ranks The scale tag's rank list, `3-9` or `3,5,7,9`.
 * @param sentence The sentence that raises the dice, not the whole text: White
 *   Water Wall pulls bigger creatures "for each two spell slot levels", and its
 *   damage grows every one (MYDND-448).
 * @returns The slot levels per step, at least 1.
 */
export function upcastEvery(ranks: string, sentence: string): number {
  const levels = ranks.split(',').map(rank => rank.trim())
  let gap = 1
  if (levels.length > 1 && levels.every(level => /^\d+$/.test(level))) {
    const numbers = levels.map(Number)
    const gaps = new Set(numbers.slice(1).map((value, index) => value - numbers[index]))
    if (gaps.size === 1) gap = [...gaps][0]
  }
  if (gap > 1) return gap
  return /\b(?:every|each|per) two (?:spell )?slot levels\b/i.test(sentence) ? 2 : 1
}

const TYPE = '(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)'
/** `Fire`, `Radiant or Necrotic`, `cold, fire, or acid`. */
export const TYPES = `${TYPE}(?:(?:,? or |, )${TYPE})*`
export const typesIn = (text: string): string[] => [...new Set((text.match(new RegExp(`\\b${TYPE}\\b`, 'gi')) ?? []).map(t => t.toLowerCase()))]

/** Damage that comes after the cast: "at the start of each of its turns". */
const LATER = /\bat the (?:start|end) of\b/i

/** Dice one side of the save takes: "On a failed save, the target takes ". */
const SAVE_SIDE = /\bon a (successful|failed) save, (?:it|the (?:target|creature)) (?:instead )?takes $/i

/** The damage a spell deals: its dice, the types beside them, and where its tag starts. */
interface CastDamage {
  dice: string
  types: string[]
  at: number
}

/**
 * The damage a cast deals, or null when the spell deals none. It is the first
 * `{@damage}` tag, but for three things a first tag can be instead (MYDND-468):
 *
 * - **hit points**: Weave Entanglement's "regains {@damage 2d10} hit points" and
 *   Mechamagic's temporary ones are no damage at all;
 * - **later damage**, where other damage lands on the cast: Elemental
 *   Exhalation's fire burns "at the end of its next turn", before the cone's own
 *   dice are named. Alone, later damage is still the spell's (Bloodletter);
 * - **a rider after the spell's own dice**, which the book tagged `{@dice}`: Ice
 *   Claw Prison's "takes {@dice 3d8} slashing or cold damage", Earth Worm's
 *   "damage equal to {@dice 3d8}", Dark Sacrament's "plus {@dice 4d8}. You deal
 *   Necrotic damage equal to the roll's total". Only those wordings: other
 *   `{@dice}` are durations, reductions and growth.
 *
 * With no `{@damage}` at all, `{@dice}` are the spell's only where a creature
 * *takes* them: Accursed Act's "takes Psychic damage equal to {@dice 1d8}", not
 * Terraconstruct's "you can deal Bludgeoning damage equal to {@dice 1d10}", which
 * is what its caster's Unarmed Strikes deal later (MYDND-490).
 *
 * Where a success is named first and a failure takes its own dice, the failure's
 * are the spell's: ten curses deal 2d10 on a success and 4d10 on a failure, say
 * (MYDND-478). The plugin reads the success's from the prose.
 */
function castDamage(text: string): CastDamage | null {
  const found: Array<CastDamage & { later: boolean; side: string | undefined; taken: boolean }> = []
  let tagged = false
  for (const m of text.matchAll(/\{@(damage|dice) ([^}|]+)[^}]*\}/g)) {
    const before = text.slice(0, m.index)
    const after = text.slice(m.index + m[0].length)
    const beside = new RegExp(`^ (${TYPES})\\b`, 'i').exec(after)?.[1]
    const ahead = new RegExp(`\\b(${TYPES}) damage equal to $`, 'i').exec(before)?.[1]
    const total = new RegExp(`^\\. You deal (${TYPE}) damage equal to\\b`, 'i').exec(after)?.[1]
    const taken =
      (/\btakes? $/i.test(before) && new RegExp(`^ (?:${TYPES} )?damage\\b`, 'i').test(after)) ||
      new RegExp(`\\btakes? (?:${TYPES} )?damage equal to $`, 'i').test(before)
    if (m[1] === 'damage') {
      if (/^ (?:\{@variantrule )?(?:temporary )?hit points\b/i.test(after)) continue
      tagged = true
    } else if (!taken && !total && !/\bdamage equal to $/i.test(before)) {
      continue
    }
    found.push({
      dice: normaliseDice(m[2]),
      types: typesIn(beside ?? ahead ?? total ?? ''),
      at: m.index,
      // "1d8 necrotic damage, and at the start of each of its turns, it takes 1d4":
      // the turn is the next dice's (Bolt of Decay, MYDND-491).
      later: LATER.test(/^(?:(?!, and at the (?:start|end) of)[^{.])*/.exec(after)?.[0] ?? ''),
      side: SAVE_SIDE.exec(before)?.[1].toLowerCase(),
      taken,
    })
  }
  const dealt = tagged ? found : found.filter(d => d.taken)
  if (dealt.length === 0) return null
  const first = dealt.find(d => !d.later) ?? dealt[0]
  const failed = first.side === 'successful' ? dealt.find(d => d.side === 'failed' && !d.later) : undefined
  return failed ?? first
}

/**
 * A second kind of damage that lands with the first: `{@damage 5d6} Fire damage
 * and {@damage 5d6} Radiant damage` (MYDND-441). Only right after the first
 * dice, and of another type: Acid Arrow's second dice are more Acid, at
 * the end of the target's next turn.
 */
function secondDamage(text: string, at: number): { dice: string; types: string[] } | null {
  const m = new RegExp(
    `^\\{@(?:damage|dice) [^}]+\\} (${TYPES})(?: damage)?,? (?:and|plus|as well as) \\{@damage ([^}|]+)[^}]*\\} (${TYPES}) damage(?! (?:at|when) )`,
    'i',
  ).exec(text.slice(at))
  if (!m) return null
  const types = typesIn(m[3])
  return typesIn(m[1]).some(t => types.includes(t)) ? null : { dice: normaliseDice(m[2]), types }
}

/**
 * Which of two kinds a higher slot raises, and by what. The sentence names it:
 * Ice Storm's Bludgeoning alone, both of Flame Strike's. "The fire damage or the
 * radiant damage (your choice)" and a sentence that names neither raise the
 * first. The step is the scaling's, or the plain dice many books write; the
 * scaling's base is not compared, because XPHB's Ice Storm has 2014's 2d8 there.
 */
function growthOfTwo(
  higher: string,
  first: readonly string[],
  second: readonly string[],
): { step: string; first: boolean; second: boolean; sentence: string } | null {
  const m = /([^.]*?)\bincreases? by \{@(?:scaledamage [^|}]+\|[^|}]+\||damage |dice )([^|}]+)/i.exec(higher)
  if (!m) return null
  const named = typesIn(m[1])
  const choice = /\bor\b[^.]*\bchoice\b|\bchoice of\b/i.test(m[1])
  // Soul Rend: "Both damage types each increase by 1d6".
  const both = /\bboth damage types\b/i.test(m[1])
  const raisesSecond = !choice && (both || named.some(t => second.includes(t)))
  return {
    step: normaliseDice(m[2]),
    first: !raisesSecond || both || named.some(t => first.includes(t)),
    second: raisesSecond,
    sentence: sentenceAt(higher, m.index + m[0].length),
  }
}

/** `{@damage 1d8}`, `{@dice 1d8}`, or the bare `1d8` one book writes. */
const PLAIN = '(?:\\{@(?:damage|dice) )?(\\d+d\\d+)\\}?'
const dieOf = (dice: string): string | undefined => /^\d*d(\d+)/.exec(dice)?.[1]

/**
 * What a higher slot adds to a spell's one roll where the text has no scaling
 * tag, only `The damage increases by {@dice 1d8} for each spell slot level above
 * 3` (MYDND-448). Null unless the sentence is plainly about the dice the spell
 * holds, because a growth on the wrong dice is worse than none:
 *
 * - it is for each slot level, so not Shadow Blade's "increases to 3d8";
 * - it raises damage, or healing for a heal;
 * - a type it names is the held dice's: Hardlight Blaster adds Lightning to Force;
 * - the die is the same size;
 * - it does not say it raises later damage, as Corrupting Ichor does.
 */
function growthInProse(higher: string, held: string, heal: boolean, types: readonly string[]): { step: string; sentence: string } | null {
  const about = heal ? /\bheal|\bhit points\b/i : /\bdamage\b(?! reduc)/i
  const fits = (step: string, words: string): boolean => {
    const named = typesIn(words)
    return dieOf(step) === dieOf(held) && !LATER.test(words) && (named.length === 0 || named.some(t => types.includes(t)))
  }
  for (const sentence of sentencesOf(higher)) {
    if (!/\b(?:each|every|per)\b.*\bslots?\b/i.test(sentence)) continue
    for (const m of sentence.matchAll(new RegExp(`(.*?)\\bincreases? by ${PLAIN}`, 'gi'))) {
      if (about.test(m[1]) && fits(m[2], m[1])) return { step: m[2], sentence }
    }
    // Wind Strike: "each attack deals an extra 1d8 thunder damage". Tranquility:
    // "Creatures regain 1d8 additional Hit Points".
    const added = heal
      ? new RegExp(`\\bregains? ${PLAIN} additional [^.]*?\\bhit points\\b`, 'i').exec(sentence)
      : new RegExp(`\\bdeals? an (?:extra|additional) ${PLAIN} (${TYPE}) damage`, 'i').exec(sentence)
    if (added && fits(added[1], added[2] ?? '')) return { step: added[1], sentence }
  }
  return null
}

/**
 * A spell's `damage_types` with the type of its first dice at the front, because
 * that is the one the plugin gives them: alphabetical, Meteor Swarm's fire was
 * Bludgeoning (MYDND-441).
 */
export function inDiceOrder(types: readonly string[], entries: unknown): string[] {
  const named = castDamage(JSON.stringify(entries ?? []))?.types ?? []
  const lead = types.length > 0 ? named : []
  return [...lead, ...types.filter(t => !lead.includes(t))]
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

  const damage = castDamage(text)
  const scale = scaleTag(higher)
  if (damage) {
    out.damage_dice = damage.dice
  } else if (/regains? (?:a number of )?(?:\{@variantrule )?hit points/i.test(text)) {
    const heal = scale?.bases[0] ?? firstTag(text, 'dice')
    if (heal) {
      out.heal_dice = heal
      if (/spellcasting ability modifier/i.test(text)) out.heal_mod = true
    }
  }

  const rolled = out.damage_dice ?? out.heal_dice
  const second = damage && secondDamage(text, damage.at)
  if (rolled) {
    // A tag whose bases are some other roll says which dice grow: not these.
    let growth: { step: string; sentence: string } | null = null
    if (scale) growth = scale.bases.includes(rolled) ? scale : null
    else if (!second) growth = growthInProse(higher, rolled, !damage, damage?.types ?? [])
    if (growth) {
      out.upcast_dice = growth.step
      const every = upcastEvery(scale?.ranks ?? '', growth.sentence)
      if (every > 1) out.upcast_every = every
    }
  }

  if (second) {
    out.extra_damage_dice = second.dice
    out.extra_damage_types = second.types
    const growth = growthOfTwo(higher, damage.types, second.types)
    if (growth) {
      if (growth.first) out.upcast_dice = growth.step
      else delete out.upcast_dice
      if (growth.second) out.extra_upcast_dice = growth.step
      const every = upcastEvery(scale?.ranks ?? '', growth.sentence)
      if (every > 1) out.upcast_every = every
    }
  }

  const cantrip = cantripDice(record.scalingLevelDice)
  if (cantrip) out.cantrip_dice = cantrip
  return out
}
