// Extra damage on a strike that already hit: a smite's dice, its bane and its critical (MYDND-417).

import { extractFence } from '../../platform'

/**
 * What a smite adds to the attack that already hit.
 *
 * Pure, and read from the note's prose rather than a list of names: a book's
 * smite named in the source is refused by the public export (MYDND-415).
 * `condition.ts` says when the damage lands; this file says how many dice.
 */

/** More dice against some creatures: "increases by 1d8 if the target is a Fiend or an Undead". */
export interface ExtraAgainst {
  /** The dice added, as `1d8`. */
  dice: string
  /** The creature types it is for, lowercase. */
  types: string[]
}

/** The strike already hit, and this is more of its damage. */
const EXTRA_DAMAGE = /\btakes\s+an\s+extra\s+\d+d\d+\b[^.]*?\bdamage\s+from\s+the\s+attack\b/i

/** Whether the prose adds its damage to an attack that already hit. */
export const addsToAttack = (prose: string): boolean => EXTRA_DAMAGE.test(prose)

const AGAINST = /\bdamage\s+increases\s+by\s+(\d+d\d+)\s+if\s+the\s+target\s+is\s+an?\s+([a-z]+)(?:\s+or\s+(?:an?\s+)?([a-z]+))?\s*\./i

/** The creature types the prose deals more dice to, or null. */
export function extraAgainst(prose: string): ExtraAgainst | null {
  const found = AGAINST.exec(prose)
  if (!found) return null
  return { dice: found[1], types: [found[2], found[3]].filter(Boolean).map(type => type.toLowerCase()) }
}

/** The `type:` of a note's ` ```statblock ` fence, where Atlas' own statblocks keep it, or null. */
export function typeFromStatblock(note: string): string | null {
  const fence = extractFence(note, 'statblock')
  return (fence && /^type:[ \t]*["']?([^"'\r\n]+)/m.exec(fence)?.[1]?.trim()) || null
}

/**
 * Which of `types` a creature is, from how its note writes its type, or null.
 *
 * `Undead (Shapechanger)` and `swarm of Tiny undead` are both Undead. A summons
 * written `celestial or fiend` is whichever its caster chose, and the note does
 * not say, so every type it could be has to qualify.
 */
export function creatureTypeAmong(written: readonly string[], types: readonly string[]): string | null {
  for (const type of written) {
    const options = type
      .toLowerCase()
      .replace(/\([^)]*\)/g, '')
      .split(/\s+or\s+|[,/]/)
      .map(option => option.trim().split(/\s+/).pop() ?? '')
      .filter(Boolean)
    const matches = options.map(option => types.find(t => option === t || option === `${t}s`))
    if (matches.length > 0 && matches.every(Boolean)) return matches[0] ?? null
  }
  return null
}

/** `2d8` and one more `1d8` is `3d8`; dice of another size are added beside them. */
export function withMoreDice(formula: string, more: string): string {
  const base = /(\d+)d(\d+)/i.exec(formula)
  const extra = /^(\d+)d(\d+)$/i.exec(more)
  if (!base || !extra || base[2] !== extra[2]) return `${formula}+${more}`
  return formula.replace(base[0], `${Number(base[1]) + Number(extra[1])}d${base[2]}`)
}
