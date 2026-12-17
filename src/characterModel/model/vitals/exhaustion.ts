// Exhaustion as a level (MYDND-310): the 2024 rules' one numeric condition.

/**
 * The 2024 rules' ceiling. Each level is −2 to every d20 Test and −5 ft of
 * speed; at **6 the character dies**. A long rest removes one level.
 */
export const MAX_EXHAUSTION = 6

/** Any number, clamped to a whole level from 0 to 6. */
export function clampExhaustion(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(MAX_EXHAUSTION, Math.floor(n))
}

/**
 * The level a condition string names, or `null` when it is not Exhaustion.
 *
 * Before MYDND-310 the only place a level could live was `conditions`, as
 * `"exhaustion"` (one level) or a hand-typed `"exhaustion 3"`. The same pattern
 * `spellEffects/model/movementSpeed.ts` has read since MYDND-320: `exhaustion 3`,
 * `exhaustion-3`, `exhaustion: 3`, `exhaustion (3)`.
 */
export function exhaustionInCondition(raw: string): number | null {
  const m = /^exhaust(?:ion|ed)(?:\s*[-:(]?\s*(\d+)\s*\)?)?$/i.exec(raw.trim())
  if (!m) return null
  return m[1] ? clampExhaustion(Number(m[1])) : 1
}

/**
 * Fold the old spelling into the level: the highest of the stored number and
 * every Exhaustion string, and `conditions` without them.
 *
 * On read, so a note written before MYDND-310 shows its level at once; nothing
 * is written until the note's next mutation, which then carries `exhaustion:`
 * and no string.
 */
export function foldExhaustion(level: number, conditions: readonly string[]): { exhaustion: number; conditions: string[] } {
  let exhaustion = clampExhaustion(level)
  const rest: string[] = []
  for (const c of conditions) {
    const lvl = exhaustionInCondition(c)
    if (lvl === null) rest.push(c)
    else exhaustion = Math.max(exhaustion, lvl)
  }
  return { exhaustion, conditions: rest }
}

/** −2 per level, the 2024 rule for every d20 Test. */
export function exhaustionD20Penalty(level: number): number {
  return -2 * clampExhaustion(level)
}
