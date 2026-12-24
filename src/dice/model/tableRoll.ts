// A player's roll in Atlas Online's own log, as a roll of ours (MYDND-435).

import type { LoggedDie, RollLogEntry } from './rollLog'

/** What of a table's log entry this reads. It is another plugin's, so nothing about it is certain. */
export interface LoggedTableRoll {
  kind: string
  id: string
  who?: string
  name?: string
  mode?: string
  flavor?: string
  roll?: Record<string, unknown>
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * The roll, or `null` for anything that is not a player's public one.
 *
 * - **The GM's are left out**: one thrown from here has its line already, a
 *   website roll's included (MYDND-431), and so would be written twice.
 * - **Private ones are left out**: the GM's log holds them, and a line in the
 *   vault would outlive the whisper.
 *
 * The total is Atlas's. A formula there may multiply or count successes, which
 * faces and a modifier do not add up to.
 */
export function tableRoll(entry: LoggedTableRoll, character: string | null, at: number): RollLogEntry | null {
  const { roll } = entry
  if (entry.kind !== 'roll' || !entry.who || entry.who === 'gm' || (entry.mode ?? 'public') !== 'public') return null
  if (!roll || !Array.isArray(roll.rolls) || typeof roll.total !== 'number') return null
  const dice: LoggedDie[] = []
  for (const die of roll.rolls as Record<string, unknown>[]) {
    const face = Number(die?.value)
    if (!Number.isFinite(face)) return null
    // A Fate die is `dF`, and names no number: `max` is its highest face.
    const sides = Number(/^d(\d+)$/i.exec(text(die.die))?.[1] ?? die.max)
    dice.push({
      face: die.negative === true ? -face : face,
      sides: Number.isFinite(sides) ? sides : 0,
      // One rolled again counts for as little as one left out.
      ...((die.dropped === true || die.rerolled === true) && { dropped: true }),
    })
  }
  const formula = text(roll.formula)
  const ability = text((roll.source as { abilityName?: unknown } | undefined)?.abilityName)
  const { advantage } = roll
  return {
    id: entry.id,
    label: text(entry.flavor) || ability || formula || 'Roll',
    formula,
    mode: advantage === 'advantage' || advantage === 'disadvantage' ? advantage : 'normal',
    dice,
    modifier: Number(roll.modifiers) || 0,
    total: roll.total,
    character: character ?? (text(entry.name) || null),
    simulated: false,
    intervention: null,
    at,
  }
}
