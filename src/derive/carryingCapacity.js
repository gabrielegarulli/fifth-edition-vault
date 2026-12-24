// @ts-check
// Carrying Capacity, PHB 2024 p. 362: how much weight a creature carries, by its
// Strength score and its size.

/** Smallest first, so "one size larger" is one step along. */
const SIZES = /** @type {const} */ (['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'])
/** @typedef {typeof SIZES[number]} Size */

/** Pounds carried per point of Strength. Small and Medium share a row of the table. */
/** @type {Readonly<Record<Size, number>>} */
const POUNDS_PER_POINT = { tiny: 7.5, small: 15, medium: 15, large: 30, huge: 60, gargantuan: 120 }

/**
 * A size as a note or a saved character writes it: `Medium`, `M`, or the choice
 * of a species, `Small or Medium`, which is read as its largest. Null when it
 * names none.
 *
 * @param {string | null | undefined} text
 * @returns {Size | null}
 */
export function sizeNamed(text) {
  const words = (text ?? '').toLowerCase().match(/[a-z]+/g) ?? []
  return [...SIZES].reverse().find(size => words.some(w => w === size || w === size[0])) ?? null
}

// "You count as one size larger when determining your carrying capacity", in a
// species' Powerful Build, a feat, or a homebrew trait of any other name.
const LARGER = /\bcounts? as one size larger(?: \(to a maximum size of (\w+)\))? when determining (?:your|its|their) carrying capacity/i
// The same words inside a spell's or a potion's: true for an hour, not of the character.
const FOR_A_TIME = /\buntil\b|\bwhile\b|\bfor (?:\d+|one|an?) (?:rounds?|minutes?|hours?)\b/i

/**
 * The size a creature counts as for this: its own, or one larger when a trait
 * says so. Two such traits still make it one larger, since each says "one size
 * larger" than the same creature.
 *
 * @param {Size} size
 * @param {readonly (string | null | undefined)[]} texts what its species and its feats say, a benefit each
 * @returns {Size}
 */
export function sizeForCarrying(size, texts) {
  const at = SIZES.indexOf(size)
  let best = at
  for (const sentence of texts.flatMap(t => (t ?? '').split(/(?<=[.!?])\s+/))) {
    const said = LARGER.exec(sentence)
    if (!said || FOR_A_TIME.test(sentence)) continue
    const cap = sizeNamed(said[1])
    const larger = Math.min(at + 1, SIZES.length - 1, cap ? Math.max(at, SIZES.indexOf(cap)) : SIZES.length)
    best = Math.max(best, larger)
  }
  return SIZES[best]
}

/**
 * The most weight it carries, in pounds. Over it, its Speed is at most 5 feet.
 *
 * @param {number} strength the score, not the modifier
 * @param {Size} size from `sizeForCarrying`
 * @returns {number}
 */
export function carryingCapacity(strength, size) {
  return strength * POUNDS_PER_POINT[size]
}
