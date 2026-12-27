// A cast at several targets that each make their own save: how many, and how close (MYDND-419).

/**
 * Read from the note's words, because the shape is common and the names are
 * not: a bolt that *leaps from that target to as many as three other targets*
 * (Chain Lightning), or *one additional creature for each spell slot level
 * above 2* (Hold Person cast with a higher slot). What a target suffers is the
 * cast spec's (`condition.ts`); this only says who may be one.
 *
 * "Up to three creatures" counts only where the note has those targets save
 * (MYDND-445): the same words choose who is healed, or is willing.
 */
export interface SpellTargets {
  /** How many the spell has at its own level; `any` is as many as the caster says (MYDND-447). */
  count: number | 'any'
  /** The slot level past which each level is one more. */
  above: number | null
  /**
   * How close they must stand. `first`: to the first one, which the bolts leap
   * from, so range and cover are that target's to give. `all`: to each other.
   */
  near: { feet: number; of: 'first' | 'all' } | null
}

const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }

/** A number as a note writes it, `three` or `3`; null for any other word. */
export const countOf = (word: string): number | null => NUMBERS[word.toLowerCase()] ?? (/^\d+$/.test(word) ? Number(word) : null)

const LEAPS = /\bleaps?\s+from\s+that\s+target\s+to\s+as\s+many\s+as\s+(\w+)\s+other\s+targets\b[^.]*?\bwithin\s+(\d+)\s+feet\s+of\s+the\s+first\s+target\b/i

/** "Target one additional Humanoid", "choose an additional target", "one additional bolt leaps", each per slot (level) above N. */
const ONE_MORE =
  /\b(?:(?:target|affect|choose)\s+(?:one|an)\s+additional\s+\w+|one\s+additional\s+(?:\w+\s+leaps\s+from\s+the\s+first\s+target\s+to\s+another\s+target|creature\s+can\s+be\s+targeted))\s+for\s+each\s+(?:spell\s+)?slot\s+(?:level\s+)?above\s+(\d+)/i

/** "Up to ten creatures of your choice"; "up to eight willing creatures" has a word between, and is not read. */
const UP_TO = /\bup\s+to\s+(\w+)\s+creatures\b/i

/** "Each target must make an Intelligence saving throw", "Targets with more than 50 Hit Points make a ...". */
const EACH_SAVES = /\b(?:each\s+target|targets)\b[^.]*?\b(?:makes?|must\s+succeed\s+on)\s+an?\s+\w+\s+saving\s+throw\b/i

/** "When the illusion appears, any enemy that can see it makes a Wisdom saving throw": who sees it, the caster says. */
const WHO_SEES_IT = /\b(?:any|each|every)\s+(?:enemy|creature)\s+that\s+can\s+see\s+(?:it|the\s+\w+)\s+(?:makes?|must\s+(?:make|succeed\s+on))\s+an?\s+\w+\s+saving\s+throw\b/i

const TOGETHER = /\bmust\s+be\s+within\s+(\d+)\s+feet\s+of\s+each\s+other\b/i

/** Who a spell may be cast at beyond its one target, or null where it has only the one. */
export function parseSpellTargets(note: string): SpellTargets | null {
  const leaps = LEAPS.exec(note)
  const others = leaps ? countOf(leaps[1]) : null
  const more = ONE_MORE.exec(note)
  const above = more ? Number(more[1]) : null
  if (leaps && others !== null) return { count: 1 + others, above, near: { feet: Number(leaps[2]), of: 'first' } }
  const upTo = EACH_SAVES.test(note) ? UP_TO.exec(note) : null
  const count = upTo ? countOf(upTo[1]) : null
  if (above === null && count === null) return WHO_SEES_IT.test(note) ? { count: 'any', above: null, near: null } : null
  const together = TOGETHER.exec(note)
  return { count: count ?? 1, above, near: together ? { feet: Number(together[1]), of: 'all' } : null }
}

/** How many targets it has, cast with a slot of this rank; `onMap` is how many there are to choose from. */
export const targetsAt = ({ count, above }: SpellTargets, rank: number, onMap = 1): number =>
  count === 'any' ? onMap : count + (above === null ? 0 : Math.max(0, rank - above))

/** Whether the next target is reached from the first one, and not from the caster. */
export const leapsFromFirst = (targets: SpellTargets | null | undefined, picks: readonly string[]): boolean =>
  targets?.near?.of === 'first' && picks.length > 0

/** Why a token cannot be the next target, or null where it can. `within` measures between two tokens on the map. */
export function whyNotTarget(
  targets: SpellTargets,
  picks: readonly string[],
  id: string,
  within: (id: string, feet: number, fromId: string) => boolean,
): string | null {
  if (picks.includes(id)) return 'already a target'
  const { near } = targets
  if (!near) return null
  if (near.of === 'first') return picks.length === 0 || within(id, near.feet, picks[0]) ? null : `over ${near.feet} ft from the first target`
  return picks.every(from => within(id, near.feet, from)) ? null : `over ${near.feet} ft from another target`
}
