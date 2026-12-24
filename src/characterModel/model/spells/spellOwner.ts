// Which casting class a stored spell belongs to (MYDND-401).

import { characterSpells, type CharacterSpells, type StoredSpell } from './characterSpells'

/**
 * In the 2024 rules a multiclass caster prepares each class's spells apart:
 * its own list, its own ability, up to its own highest rank. Only the slots are
 * shared. So a pick stores the `class` it was made for, by id.
 *
 * **A pick with no class is resolved on read, never rewritten here.** One from
 * before MYDND-401, or one whose class the character no longer has, belongs to
 * the only casting class; with several, to the first whose list holds it; and
 * to the first of all when no list does, or the spell's note is missing.
 */
export interface SpellOwner {
  /** The class note's slug. */
  id: string
  /** The class whose list it learns from: an Eldritch Knight's is Wizard. */
  list: string
}

/** The classes whose lists hold a spell, or null when its note cannot be found. */
export type ListsOf = (spell: StoredSpell) => readonly string[] | null | undefined

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The id of the casting class a pick belongs to, or null with no casting class at all. */
export function spellOwner(spell: StoredSpell, owners: readonly SpellOwner[], listsOf: ListsOf = () => null): string | null {
  if (owners.length <= 1) return owners[0]?.id ?? null
  if (spell.class && owners.some(o => o.id === spell.class)) return spell.class
  const lists = listsOf(spell) ?? []
  return (owners.find(o => lists.some(l => same(l, o.list))) ?? owners[0]).id
}

/**
 * One class's own share of the character's spells.
 *
 * `prepared` is left whole: it holds ids, and only a class with a spellbook
 * reads it, against its own book.
 */
export function spellsOfClass(
  json: { spells?: unknown } | null | undefined,
  classId: string,
  owners: readonly SpellOwner[],
  listsOf?: ListsOf,
): CharacterSpells {
  const all = characterSpells(json)
  const mine = (s: StoredSpell): boolean => spellOwner(s, owners, listsOf) === classId
  return { cantrips: all.cantrips.filter(mine), known: all.known.filter(mine), prepared: all.prepared }
}
