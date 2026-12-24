import type { DdbClass, DdbPayload } from '../payload'

import { present } from './shared'

// Species, classes and subclass casting.
// One file of the D&D Beyond derivation (MYDND-197); index.ts says what it is and why it is kept.

export function getRace(payload: DdbPayload): string | null {
  const r = payload?.race
  return r?.fullName || r?.definition?.name || null
}

interface DerivedClass {
  name: string
  subclass: string | null
  level: number
  hitDie: number | null
}

export function getClasses(payload: DdbPayload): DerivedClass[] {
  const classes = Array.isArray(payload?.classes) ? payload.classes : []
  return classes
    .filter(present)
    .filter((c: DdbClass) => (c.level ?? 0) > 0)
    .map((c: DdbClass) => ({
      name: c.definition?.name || c.name || 'Class',
      subclass: c.subclassDefinition?.name || null,
      level: c.level as number,
      hitDie: c.definition?.hitDice ?? null,
    }))
}

/**
 * Whether a class casts through its subclass: an Eldritch Knight or Arcane
 * Trickster. The class row says no and the subclass says yes; see
 * `slotMapForDdbClasses` for the measurement.
 */
export function subclassCasts(cls: DdbClass | null | undefined): boolean {
  return cls?.definition?.canCastSpells !== true && cls?.subclassDefinition?.canCastSpells === true
}

/**
 * Whether the class's own spell rules are the 2024 half caster's (MYDND-394):
 * it rounds its half up when multiclassing (`multiClassSpellSlotRounding: 2`)
 * or has a slot at class level 1. A 2014 Paladin or Ranger does neither, and
 * its name says nothing about which book it came from.
 *
 * Asked only of a class the name map calls `'1/2'`, so an Artificer, which
 * does both in either edition, never reaches it.
 */
export function halfCaster2024(cls: DdbClass | null | undefined): boolean {
  const rules = cls?.definition?.spellRules
  if (!rules) return false
  if (rules.multiClassSpellSlotRounding === 2) return true
  const first = Array.isArray(rules.levelSpellSlots) ? rules.levelSpellSlots[1] : null
  return Array.isArray(first) && first.some(n => typeof n === 'number' && n > 0)
}

/** The classes as the slot rules want them, a third caster and a 2024 half caster flagged. */
export function slotClasses(
  payload: DdbPayload,
): { name: string; level: number; subclassCasts: boolean; halfCaster2024: boolean }[] {
  return (Array.isArray(payload?.classes) ? payload.classes : [])
    .filter(present)
    .filter((c: DdbClass) => (c.level ?? 0) > 0)
    .map((c: DdbClass) => ({
      name: c.definition?.name || c.name || 'Class',
      level: c.level as number,
      subclassCasts: subclassCasts(c),
      halfCaster2024: halfCaster2024(c),
    }))
}

export function formatClasses(payload: DdbPayload): string {
  return (
    getClasses(payload)
      .map(c => (c.subclass ? `${c.name} (${c.subclass}) ${c.level}` : `${c.name} ${c.level}`))
      .join(' / ') || '—'
  )
}
