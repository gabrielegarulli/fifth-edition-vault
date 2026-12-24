// Atlas Online's table: a roll made as a character's token, which every player
// sees with its name and portrait (MYDND-432).

import type { App } from 'obsidian'

import { atlasFormula, type EngineGroup } from '../model/groups'
import { resolveAtlasDice, resolveTableChat, tokensOf, type AdvantageSide, type TableEntry } from './atlas'
import { ATLAS_MAX_CHARACTERS, ATLAS_MAX_TERMS, atlasKeepsD20, facesOf, nativeFacesOf } from './roller'

/**
 * How long the log may take to say what a throw came to. It has said so within
 * the throw each time it was tried; this is for a throw that never does.
 */
export const ENTRY_WAIT_MS = 3_000

export interface TableRoll {
  label: string
  /** The character's note: the token whose statblock it is makes the roll. */
  notePath: string
  groups: EngineGroup[]
  modifier: number
  /** The engine's extra d20 is then the last group. */
  advantage: AdvantageSide | null
}

export type TableOutcome =
  /** The table threw nothing: the usual roller may. */
  | { thrown: false }
  /** It threw. `null` faces could not be read, and throwing again would be a second roll. */
  | { thrown: true; faces: number[][] | null }

const NOT_THROWN: TableOutcome = { thrown: false }

/**
 * Rolls at the running table, publicly, as the character's token.
 *
 * `tableChat.roll` says only that it rolled, so the faces are read from the
 * entry its log takes. **One at a time**, then: the caller queues them.
 *
 * A token that is not on the shared scene is refused before anything is thrown,
 * so each of the character's is tried, and no accessor for the shared scene is
 * needed. A character with none there rolls the usual way.
 */
export async function rollAtTable(app: App, roll: TableRoll): Promise<TableOutcome> {
  const chat = resolveTableChat(app)
  const { advantage, modifier, label } = roll
  if (!chat?.running) return NOT_THROWN

  const own = advantage ? roll.groups.slice(0, -1) : roll.groups
  if (advantage) {
    // `adv` is what the dice set makes of it, so the set has to keep a d20.
    const dice = resolveAtlasDice(app)
    if (!dice || !atlasKeepsD20(dice, own, advantage)) return NOT_THROWN
  }
  const formula = atlasFormula(own, modifier) + (advantage ? (advantage === 'advantage' ? ' adv' : ' dis') : '')
  if (formula.length > ATLAS_MAX_CHARACTERS || own.length + 1 > ATLAS_MAX_TERMS) return NOT_THROWN

  const read = (entry: TableEntry): number[][] | null => {
    if (entry.kind !== 'roll' || entry.who !== 'gm' || (entry.mode ?? 'public') !== 'public') return null
    if (letters(entry.flavor) !== letters(label)) return null
    return advantage ? nativeFacesOf({ advantage, ...entry.roll }, own, advantage, modifier) : facesOf(entry.roll, own, modifier)
  }

  for (const speaker of tokensOf(app, roll.notePath)) {
    let stop = (): void => undefined
    let timer = 0
    const heard = new Promise<number[][] | null>(resolve => {
      stop = chat.onEntry(entry => {
        const faces = read(entry)
        if (faces) resolve(faces)
      })
      timer = window.setTimeout(() => resolve(null), ENTRY_WAIT_MS)
    })
    try {
      const result = await chat.roll({ formula, mode: 'public', flavor: label, speaker })
      if (result.ok) return { thrown: true, faces: await heard }
      if (result.reason !== 'speaker') return NOT_THROWN
    } finally {
      stop()
      window.clearTimeout(timer)
    }
  }
  return NOT_THROWN
}

/** What is left of a label once Atlas has tidied it: enough to know it by. */
const letters = (text: unknown): string => (typeof text === 'string' ? text.replace(/[^\p{L}\p{N}]/gu, '') : '')
