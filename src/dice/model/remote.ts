import type { EngineGroup, EngineResult } from './groups'
import type { RollLogEntry } from './rollLog'

/**
 * A roll thrown somewhere else (MYDND-431): the website has no Atlas, so while
 * the GM's table is live its rolls are thrown there.
 *
 * The host supplies this to `RollProvider`; the dice domain knows neither the
 * server nor the session behind it. With none, every roll goes to the Atlas
 * scene in this window, as in Obsidian.
 */
export interface RemoteTable {
  /**
   * What throws this roll, or `null` where it is not the table's to throw: no
   * live session, or no character of the player's behind it. The roll then
   * goes the usual way.
   */
  thrower(spec: RemoteThrow): RemoteThrower | null
  /** Whether a roll for this note goes there now; with no note, whether any can. */
  open: (notePath?: string) => boolean
  /** Hears when that may have changed. Answers how to stop. */
  subscribe: (listener: () => void) => () => void
}

export interface RemoteThrow {
  label: string
  /** The character's note, which says whose roll it is. */
  notePath: string | null
  modifier: number
  /** The engine appended an extra d20 for this side, as the last group. */
  advantage: 'advantage' | 'disadvantage' | null
}

export interface RemoteThrower {
  /** `rollEngine.js`'s roller: `null` declines, and the engine simulates. */
  roll(groups: EngineGroup[]): Promise<EngineResult[] | null>
  /**
   * The roll once settled, after any intervention, for the table to log. Called
   * once, and only for one the table threw.
   */
  settle(entry: RollLogEntry): void
}
