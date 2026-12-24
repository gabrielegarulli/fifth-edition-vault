// When an area spell's save and damage come: as it is cast, or later, and then what brings them (MYDND-418, MYDND-440).

import type { SaveAbility } from './area'

/**
 * Pure, and read from the note's prose rather than a list of names: a book's
 * spell named in the source is refused by the public export (MYDND-415).
 */

/** A save, or damage with no save, that the cast does not bring, and what does. */
export interface LaterSave {
  /**
   * - `turn`: as a creature enters the area, moves in it, or a turn starts or ends there (Web, Spike Growth).
   * - `hit`: its dice are extra damage on hits made while it lasts (Crusader's Mantle).
   * - `end`: it goes off in plain sight as the spell ends (Delayed Blast Fireball).
   * - `trigger`: once something sets the spell off (Symbol).
   * - `action`: the spell gives an action, and the area is that action's (Dragon's Breath).
   */
  on: 'turn' | 'hit' | 'end' | 'trigger' | 'action'
  /** The save it will be, or null where the note asks for more than one ability (Symbol) or names none. */
  save: SaveAbility | null
  /** The note asks for no save at all: only damage is to come (MYDND-440). */
  unasked?: true
}

/**
 * Whether the cast has no area to place yet. A template would show the players
 * where a glyph or a trap is, and an action's area is aimed when it is taken.
 */
export const placesNothing = (later: LaterSave): boolean => later.on === 'trigger' || later.on === 'action'

/**
 * Symbol and Glyph of Warding: "the spell ends without being triggered". A trap
 * goes off "the first time a creature comes within 5 feet" of it, and an object
 * the spell leaves behind says "when the flower explodes, each creature ...".
 */
const TRIGGERED =
  /\bends\s+without\s+being\s+triggered\b|\bfirst\s+time\s+a\s+creature\s+comes\s+within\b[^.]*\bexplodes\b|\bwhen\s+the\s+\w+\s+explodes,\s+each\s+creature\b/i

/** Delayed Blast Fireball: "When the spell ends, the bead explodes". */
const AS_IT_ENDS = /\bwhen\s+the\s+spell\s+ends,[^.]*\b(?:explodes|explosion)\b/i

/**
 * "The target can take a Magic action to exhale a 15-foot Cone", "you can use
 * your action to create a line of fire", "As a Magic action, a Line of venom".
 * The article has to meet the size or the shape: Sunbeam's "create a new Line"
 * is a second one, after the cast's.
 */
const GIVES_ACTION =
  /\b(?:can\s+(?:use\s+your\s+action|take\s+a\s+Magic\s+action)\s+to\s+\w+|as\s+a\s+Magic\s+action,)\s+an?\s+(?:\d+-foot\b[^.]*?\b(?:Cone|Cube|Line|Sphere|Cylinder|Emanation)|line)\b/i

/** A shape the note gives before that action is the cast's own. */
const SHAPE = /\b\d+-foot\b[^.]{0,40}?\b(?:Cone|Cube|Line|Sphere|Cylinder|Emanation|Square)\b/i

const SAVES = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw\b/i

/** "When you cast this spell using a spell slot of ..." is not about when the save comes. */
const HIGHER_SLOT = /\*\*(?:Using a Higher-Level Spell Slot|At Higher Levels)\.\*\*[\s\S]*/i

/** A creature comes into the area, or its turn starts or ends there. */
const ON_ITS_TURN = /\b(?:starts?|ends?)\s+its\s+turn\b|\benters\b/i

/**
 * The area reaching a creature is the spell's doing, so appearing on one
 * counts: "whenever the Emanation enters a creature's space", "including when
 * the whirlwind first appears", "each creature in the sphere when it appears".
 */
const AS_IT_APPEARS = /\bEmanation\s+enters\b|\bappears\b|\bwhen\s+you\s+cast\b/i

/** The dice of an area that asks for no save: more damage of a hit still to be made. */
const EXTRA = /\b(?:deals?|takes?)\s+an\s+extra\s+\d+d\d+\b/i

/** Or damage that waits on a move or a turn: "at the end of each of your turns", "moves into or within the area". */
const AS_TURNS_PASS =
  /\b(?:starts?|begins?|ends?)\s+(?:its|their)\s+turns?\b|\bat\s+the\s+(?:start|end)\s+of\s+each\s+of\s+your\s+turns\b|\bmoves\s+into\s+or\s+within\b/i

/** What brings the damage of an area with no save, by the first sentence that deals any, or null where the cast does. */
function laterDamage(sentences: readonly string[]): LaterSave | null {
  const first = sentences.find(sentence => /\b\d+d\d+\b[^.]*\bdamage\b/i.test(sentence))
  if (first === undefined) return null
  if (EXTRA.test(first)) return { on: 'hit', save: null, unasked: true }
  return AS_TURNS_PASS.test(first) && !AS_IT_APPEARS.test(first) ? { on: 'turn', save: null, unasked: true } : null
}

/** Whether the only area the note has is one that an action it gives will make. */
function givesAction(prose: string): boolean {
  const given = GIVES_ACTION.exec(prose)
  return given !== null && !SHAPE.test(prose.slice(0, given.index))
}

/**
 * What brings an area's save where the cast does not, or null where it is asked
 * as the area appears. The first sentence that names a saving throw decides:
 * most areas ask at once and again each turn, and say so in that order. A later
 * sentence that asks as the area appears still makes it the cast's. Where the
 * note asks for none, the first sentence that deals damage does (MYDND-440).
 */
export function laterSave(body: string, named: SaveAbility | null): LaterSave | null {
  const prose = body.replace(HIGHER_SLOT, '')
  const sentences = prose.split(/(?<=[.!?])\s+/)
  const asks = sentences.filter(sentence => SAVES.test(sentence))
  const abilities = new Set(asks.map(sentence => SAVES.exec(sentence)?.[1].toLowerCase()))
  const save = abilities.size > 1 ? null : named
  if (TRIGGERED.test(body)) return { on: 'trigger', save }
  if (AS_IT_ENDS.test(prose)) return { on: 'end', save }
  if (givesAction(prose)) return { on: 'action', save }
  if (asks.length === 0) return laterDamage(sentences)
  if (!ON_ITS_TURN.test(asks[0])) return null
  return asks.some(sentence => AS_IT_APPEARS.test(sentence)) ? null : { on: 'turn', save }
}

const WHEN: Record<LaterSave['on'], string> = {
  turn: 'as creatures enter or take their turns there',
  hit: 'as extra on the hits it helps',
  end: 'when the spell ends',
  trigger: 'once it is triggered',
  action: 'with the action it gives',
}

/** What a cast says of a save still to come, and of the dice that come with it; or of the dice alone. */
export function laterLine(later: LaterSave, dc: number | null, formula: string | null): string {
  if (later.unasked) {
    const when = later.on === 'turn' ? 'as creatures move or turns pass there' : WHEN[later.on]
    return `Its ${formula ? `${formula} ` : ''}damage comes later, ${when}.`
  }
  const what = [dc === null ? null : `DC ${dc}`, later.save, 'save'].filter(Boolean).join(' ')
  return `Its ${what} comes later, ${WHEN[later.on]}${formula ? `, and its ${formula} damage when the note says` : ''}.`
}
