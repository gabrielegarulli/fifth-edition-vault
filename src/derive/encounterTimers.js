// @ts-check
// How long something in a fight still lasts: "Stunned until the start of the
// Monk's next turn", "Bless, a minute, from the Cleric's turn".
//
// **Nothing here ticks.** A timer holds the round and the turn it ends on, and
// what is left is worked out from where the fight is now. So going Back a turn
// gives the time back, a joiner or a corrected initiative moves nobody's
// deadline, and advancing the turn writes no more than it did.

/**
 * `what` is on the row that carries the timer; `by` is the combatant whose turn
 * it is counted on, that row or the caster's. `until` is the round it ends in.
 *
 * @typedef {{ id: string, what: string, by: string, at: 'start' | 'end', until: number }} EncounterTimer
 */

/**
 * Where the fight stands. Only the ids of the order are read.
 *
 * @typedef {{ combatants: readonly { id: string }[], turnIndex: number, round: number }} FightPosition
 */

/**
 * The timers in a note, whatever a hand edit left there. An entry with no name,
 * no combatant or no round is dropped: it could never end.
 *
 * @param {unknown} value
 * @returns {EncounterTimer[]}
 */
export function toTimers(value) {
  if (!Array.isArray(value)) return []
  /** @type {EncounterTimer[]} */
  const out = []
  /** @type {unknown[]} */
  const list = value
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const raw = /** @type {{ id?: unknown, what?: unknown, by?: unknown, at?: unknown, until?: unknown }} */ (item)
    const what = typeof raw.what === 'string' ? raw.what.trim() : ''
    const by = typeof raw.by === 'string' ? raw.by : ''
    const until = Math.floor(Number(raw.until))
    if (!what || !by || !(until > 0)) continue
    out.push({ id: typeof raw.id === 'string' && raw.id ? raw.id : `t:${out.length}:${what}`, what, by, at: raw.at === 'end' ? 'end' : 'start', until })
  }
  return out
}

/**
 * The round a timer ends in, `turns` of `by`'s turns from now. A turn already
 * begun this round is behind us, the acting combatant's own included: "until the
 * end of your next turn", said on your turn, is one turn and ends next round.
 *
 * @param {FightPosition} fight
 * @param {string} by
 * @param {number} turns
 * @returns {number}
 */
export function timerUntil({ combatants, turnIndex, round }, by, turns) {
  const at = combatants.findIndex(c => c.id === by)
  return round + Math.max(1, Math.floor(turns)) - (at > turnIndex ? 1 : 0)
}

/**
 * How many of its turns are still to come before it ends: 0 while the turn it
 * ends on is being played.
 *
 * @param {FightPosition} fight
 * @param {Pick<EncounterTimer, 'by' | 'until'>} timer
 * @returns {number}
 */
export function timerTurnsLeft({ combatants, turnIndex, round }, { by, until }) {
  const at = combatants.findIndex(c => c.id === by)
  return Math.max(0, until - round + (at > turnIndex ? 1 : 0))
}

/**
 * Whether its time is up. The combatant it is counted on may have left the
 * fight; it then lasts to the end of its last round.
 *
 * @param {FightPosition} fight
 * @param {Pick<EncounterTimer, 'by' | 'at' | 'until'>} timer
 * @returns {boolean}
 */
export function timerIsUp({ combatants, turnIndex, round }, { by, at, until }) {
  if (round !== until) return round > until
  const index = combatants.findIndex(c => c.id === by)
  if (index === -1) return false
  return at === 'end' ? turnIndex > index : turnIndex >= index
}
