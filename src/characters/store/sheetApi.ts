// What other plugins may ask of our character sheets (MYDND-556): a rest, levels
// of Exhaustion, and to take either back. `plugin.api` is this, in both editions.

import {
  isCharacterNote,
  MAX_EXHAUSTION,
  setExhaustion,
  takeRest,
  type RestKind,
  type Sheet,
  type Vitals,
} from '../../characterModel'
import { parseNote, reasonOf, sameValue } from '../../platform'
import type { VitalsStore } from './vitals'

/**
 * Raised when something a caller relies on changes or goes. An addition keeps
 * it, so a caller asks for the version it knows and ignores what it does not.
 */
export const SHEET_API_VERSION = 1

/** What became of one character. */
export interface SheetAnswer {
  /** The note's path, as it was asked for. */
  character: string
  /** The character's name, or the note's where the sheet says none. */
  name: string
  /**
   * `done`: written, or for `look`, could be. `skipped`: left alone on purpose,
   * as a note that is not one of our characters is. `failed`: one of ours, and
   * it could not be read or written.
   */
  status: 'done' | 'skipped' | 'failed'
  /** Why, as a sentence to show. Only when it is not `done`. */
  reason?: string
  /** The Exhaustion level now, 0 to 6. Only when it is `done`. */
  exhaustion?: number
}

/** A change that `undo` can take back. It says nothing of itself, and lasts as long as the plugin stays on. */
export type SheetReceipt = Readonly<Record<never, never>>

export interface SheetChange {
  /** One for each character, in the order asked; a path given twice counts once. */
  answers: SheetAnswer[]
  /** For `undo`. Null when nothing was written. */
  receipt: SheetReceipt | null
}

/** Every character is a note's path in the vault, `characters/Gibbs.md`. */
export interface SheetApi {
  readonly version: number
  /** Who could be written to, and how exhausted each is. Writes nothing. */
  look(characters: readonly string[]): Promise<SheetAnswer[]>
  rest(characters: readonly string[], kind: RestKind): Promise<SheetChange>
  /** So many levels more, to 6 at the most, which is death. */
  addExhaustion(characters: readonly string[], levels: number): Promise<SheetChange>
  /**
   * Takes a change back from each sheet whose vitals are as the change left
   * them. One that has changed since is skipped: taking it back would lose
   * what was done to it. Undo the latest change first. A sheet taken back is
   * done with, so asking again tries only those that were not.
   */
  undo(receipt: SheetReceipt): Promise<SheetAnswer[]>
}

/** Left alone on purpose, and nothing was written. */
class LeftAlone extends Error {}

interface Written {
  before: Vitals
  after: Vitals
}

/** Whether the vitals say the same. When they were written, and whether in a block yet, is not what they say. */
const sameVitals = (a: Vitals, b: Vitals): boolean =>
  sameValue({ ...a, present: true, updatedAt: null }, { ...b, present: true, updatedAt: null })

export function createSheetApi(vitals: VitalsStore, readNote: (path: string) => Promise<string | null>): SheetApi {
  // Kept here rather than in the receipt, so nobody can hand us vitals to write.
  const changes = new WeakMap<SheetReceipt, Map<string, Written>>()

  /** The sheet of one of our characters, or the reason there is none to write to. */
  const sheetOf = async (path: string): Promise<Sheet> => {
    const markdown = await readNote(path)
    if (markdown === null) throw new LeftAlone('There is no such note.')
    if (!isCharacterNote(parseNote(markdown).frontmatter)) throw new LeftAlone('This note is not a character of this plugin.')
    const sheet = await vitals.readSheet(path)
    if (!sheet) throw new Error('The character sheet in this note could not be read.')
    return sheet
  }

  /** One character after another. What goes wrong with one is its answer, and stops nobody else. */
  const each = async (paths: readonly string[], act: (path: string) => Promise<Vitals>): Promise<SheetAnswer[]> => {
    const answers: SheetAnswer[] = []
    for (const character of new Set(paths)) {
      let name = character.slice(character.lastIndexOf('/') + 1).replace(/\.md$/, '')
      try {
        name = (await sheetOf(character)).name || name
        answers.push({ character, name, status: 'done', exhaustion: (await act(character)).exhaustion })
      } catch (error) {
        answers.push({ character, name, status: error instanceof LeftAlone ? 'skipped' : 'failed', reason: reasonOf(error) })
      }
    }
    return answers
  }

  const change = async (paths: readonly string[], transform: (v: Vitals, s: Sheet) => Vitals): Promise<SheetChange> => {
    const written = new Map<string, Written>()
    const answers = await each(paths, async path => {
      let before: Vitals | null = null
      const after = await vitals.mutate(path, (v, s) => {
        // Read a moment ago and gone now: an empty note must not get a block of its own.
        if (!s) throw new Error('The character sheet in this note could not be read.')
        before = v
        return transform(v, s)
      })
      if (before) written.set(path, { before, after })
      return after
    })
    if (written.size === 0) return { answers, receipt: null }
    const receipt: SheetReceipt = Object.freeze({})
    changes.set(receipt, written)
    return { answers, receipt }
  }

  return {
    version: SHEET_API_VERSION,

    look: async characters => each(characters, path => vitals.read(path)),

    rest: async (characters, kind) => {
      // Another plugin's call is not type-checked against this file.
      if (kind !== 'short' && kind !== 'long') throw new TypeError(`A rest is 'short' or 'long', not ${String(kind)}.`)
      return change(characters, (v, s) => takeRest(v, s, kind))
    },

    addExhaustion: async (characters, levels) => {
      if (!Number.isInteger(levels) || levels < 1 || levels > MAX_EXHAUSTION) {
        throw new RangeError(`Levels of Exhaustion are a whole number from 1 to ${MAX_EXHAUSTION}, not ${String(levels)}.`)
      }
      return change(characters, v => setExhaustion(v, v.exhaustion + levels))
    },

    undo: async receipt => {
      const written = changes.get(receipt)
      if (!written) throw new Error('This change is not known any more, so it cannot be taken back.')
      return each([...written.keys()], async path => {
        const was = written.get(path) as Written
        const now = await vitals.mutate(path, v => {
          if (!sameVitals(v, was.after)) throw new LeftAlone('The sheet has changed since, so it was left as it is.')
          return was.before
        })
        written.delete(path)
        return now
      })
    },
  }
}
