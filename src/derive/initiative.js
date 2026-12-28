// @ts-check
// Initiative order for an encounter.
//
// Pure: the tracker owns the list and the persistence, this owns the rules. The
// die roll is injected so a test can pin an order instead of hoping for one.

export const D20 = () => Math.floor(Math.random() * 20) + 1

// A combatant is `{ id, name, initiative, dexMod, ... }`. Anything else the
// tracker wants to carry (hit points, a monster id, a token) rides along
// untouched — this module only ever reads the three fields above.
/**
 * @param {number} [dexMod]
 * @param {() => number} [roll]
 * @returns {number}
 */
export function rollInitiative(dexMod = 0, roll = D20) {
  return roll() + dexMod
}

// The tiebreak is a house choice, not a rule. In 2024 a tie is the table's to
// settle: the GM decides between monsters, the players among themselves, and the
// GM between the two. This gives them a sensible order to start from, the higher
// Initiative modifier first (`dexMod` holds the whole modifier, Alert's bonus
// included, whatever its name says), and `swapCombatants` changes it. Sorting by
// name last makes the order stable: without it React reshuffles equal rows on
// every re-render and the GM loses their place.
/**
 * @template {{ initiative?: number | null, dexMod?: number | null, name?: unknown }} T
 * @param {readonly T[] | null | undefined} combatants
 * @returns {T[]}
 */
export function sortCombatants(combatants) {
  return [...(combatants ?? [])].sort(compareCombatants)
}

/**
 * Turn order as a comparator: negative when `a` acts before `b`.
 *
 * @param {{ initiative?: number | null, dexMod?: number | null, name?: unknown }} a
 * @param {{ initiative?: number | null, dexMod?: number | null, name?: unknown }} b
 * @returns {number}
 */
export function compareCombatants(a, b) {
  return (b.initiative ?? 0) - (a.initiative ?? 0)
    || (b.dexMod ?? 0) - (a.dexMod ?? 0)
    || String(a.name ?? '').localeCompare(String(b.name ?? ''))
}

// Joining a fight already under way (MYDND-378). The list is sorted once, at
// Start; after that a creature that joins, or one whose initiative is
// corrected, takes its place by `compareCombatants` instead of going to the
// bottom. Only that one row moves: the rest is not re-sorted, so a list the GM
// has been living with does not reshuffle under them.
//
//   * it goes before the first row it sorts ahead of, or last; a full tie goes
//     after the rows already there;
//   * landing at or before the acting combatant moves the pointer down one, so
//     the same combatant keeps the turn. A joiner who out-rolls the actor waits
//     for the next round, which is what "joins mid-round" means.
/**
 * @template {{ initiative?: number | null, dexMod?: number | null, name?: unknown }} T
 * @param {readonly T[]} combatants
 * @param {T} combatant
 * @param {number} turnIndex
 * @returns {{ combatants: T[], turnIndex: number, index: number }}
 */
export function placeCombatant(combatants, combatant, turnIndex) {
  const found = combatants.findIndex(other => compareCombatants(combatant, other) < 0)
  const index = found === -1 ? combatants.length : found
  const next = [...combatants.slice(0, index), combatant, ...combatants.slice(index)]
  const nextTurnIndex = combatants.length > 0 && index <= turnIndex ? turnIndex + 1 : turnIndex
  return { combatants: next, turnIndex: nextTurnIndex, index }
}

// A corrected initiative mid-fight: take the row out and place it again. The
// acting combatant keeps the turn even when it is their own number that moved,
// so the pointer follows them; whoever they jump past this round is skipped or
// acts twice, which is the price of a correction and the GM's to adjust.
/**
 * @template {{ id?: unknown, initiative?: number | null, dexMod?: number | null, name?: unknown }} T
 * @param {readonly T[]} combatants
 * @param {unknown} id
 * @param {number} turnIndex
 * @returns {{ combatants: T[], turnIndex: number }}
 */
export function repositionCombatant(combatants, id, turnIndex) {
  const at = combatants.findIndex(c => c.id === id)
  if (at === -1) return { combatants: [...combatants], turnIndex }
  const moved = combatants[at]
  const rest = combatants.filter((_, i) => i !== at)
  const restTurn = at < turnIndex ? turnIndex - 1 : turnIndex
  const placed = placeCombatant(rest, moved, restTurn)
  return at === turnIndex
    ? { combatants: placed.combatants, turnIndex: placed.index }
    : { combatants: placed.combatants, turnIndex: placed.turnIndex }
}

// Two combatants trade places in the order (MYDND-404). Each takes the other's
// slot and the number that goes with it, which is two rules in one:
//
//   * a tie the table settles the other way: the numbers are equal, so only the
//     places change;
//   * Alert's Initiative Swap: "you can swap your Initiative with the Initiative
//     of one willing ally".
//
// The turn stays on the slot, so there is no pointer to correct. Swapped at the
// top of round 1, when Alert is used, whoever moved into the first slot acts;
// following the old actor down the list would skip everybody in between.
/**
 * @template {{ id?: unknown, initiative?: number | null }} T
 * @param {readonly T[]} combatants
 * @param {unknown} id
 * @param {unknown} otherId
 * @returns {T[]}
 */
export function swapCombatants(combatants, id, otherId) {
  const at = combatants.findIndex(c => c.id === id)
  const to = combatants.findIndex(c => c.id === otherId)
  const next = [...combatants]
  if (at === -1 || to === -1) return next
  next[at] = { ...combatants[to], initiative: combatants[at].initiative }
  next[to] = { ...combatants[at], initiative: combatants[to].initiative }
  return next
}

// Advancing the turn. Wrapping past the last combatant starts a new round,
// which is the only place `round` ever changes.
/**
 * Where the turn pointer stands, and how many combatants it walks.
 *
 * @typedef {{ turnIndex?: number, round?: number, count?: number | null }} TurnPosition
 */

/**
 * @param {TurnPosition} position
 * @returns {{ turnIndex: number, round: number }}
 */
export function nextTurn({ turnIndex = 0, round = 1, count }) {
  if (!count) return { turnIndex: 0, round }
  const next = turnIndex + 1
  return next >= count
    ? { turnIndex: 0, round: round + 1 }
    : { turnIndex: next, round }
}

// Stepping back, for the GM who advanced one too many. Round 1's first turn is
// the floor: there is no round 0, and rolling back into one would be a worse
// answer than refusing.
/**
 * @param {TurnPosition} position
 * @returns {{ turnIndex: number, round: number }}
 */
export function previousTurn({ turnIndex = 0, round = 1, count }) {
  if (!count) return { turnIndex: 0, round }
  if (turnIndex > 0) return { turnIndex: turnIndex - 1, round }
  if (round <= 1) return { turnIndex: 0, round: 1 }
  return { turnIndex: count - 1, round: round - 1 }
}

// Removing a combatant mid-encounter has to move the turn pointer with it, or
// the highlight silently jumps to whoever shifted into that slot.
//
//   * someone before the current turn leaves → the pointer shifts down one;
//   * the current combatant leaves → the pointer stays, so it lands on whoever
//     was next, which is what "it dies, play continues" means;
//   * removing the last one while it is their turn wraps to the top, and that
//     is a new round (`newRound`): everyone left has acted in this one. It did
//     not count until MYDND-506, and the round was one short from then on.
/**
 * @template {{ id?: unknown }} T
 * @param {T[]} combatants
 * @param {unknown} id
 * @param {number} turnIndex
 * @returns {{ combatants: T[], turnIndex: number, newRound: boolean }}
 */
export function removeCombatant(combatants, id, turnIndex) {
  const index = combatants.findIndex(c => c.id === id)
  if (index === -1) return { combatants, turnIndex, newRound: false }
  const next = combatants.filter(c => c.id !== id)
  if (next.length === 0) return { combatants: next, turnIndex: 0, newRound: false }
  let nextTurnIndex = turnIndex
  if (index < turnIndex) nextTurnIndex = turnIndex - 1
  const newRound = nextTurnIndex >= next.length
  if (newRound) nextTurnIndex = 0
  return { combatants: next, turnIndex: nextTurnIndex, newRound }
}

// Damage and healing clamp at 0 and at the combatant's maximum. Temporary hit
// points soak damage first and are spent before real ones, which is the part a
// GM tracking this on paper most often gets wrong.
/**
 * @template {{ hp?: number | null, tempHp?: number | null }} T
 * @param {T} combatant
 * @param {number} amount
 * @returns {T}
 */
export function applyDamage(combatant, amount) {
  if (amount <= 0) return combatant
  const temp = combatant.tempHp ?? 0
  const absorbed = Math.min(temp, amount)
  return {
    ...combatant,
    tempHp: temp - absorbed,
    hp: Math.max(0, (combatant.hp ?? 0) - (amount - absorbed)),
  }
}

/**
 * @template {{ hp?: number | null, maxHp?: number | null }} T
 * @param {T} combatant
 * @param {number} amount
 * @returns {T}
 */
export function applyHealing(combatant, amount) {
  if (amount <= 0) return combatant
  const max = combatant.maxHp ?? 0
  const healed = (combatant.hp ?? 0) + amount
  return { ...combatant, hp: max > 0 ? Math.min(max, healed) : healed }
}
