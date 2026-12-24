import {
  circleFormsAc,
  hasCircleForms,
  knownFormsCount,
  wildShapeCanFly,
  wildShapeCrCap,
  wildShapeTempHp,
} from '@vault/derive/wildShape.js'

import type { MonsterRow, StatblockFence } from '../../../compendium'
import type { Sheet } from './sheet'
import { classesOfSheet } from '../spells/slots'
import type { WildShapeForm } from '../vitals'

/**
 * Wild Shape's sheet-side rules (MYDND-51). The rules themselves — the CR cap
 * by Druid level, the temporary hit points — are `@vault/derive/wildShape.js`'s;
 * this reads the two numbers a form replaces off a bestiary note.
 *
 * The plugin's bestiary notes carry a Fantasy Statblocks ` ```statblock `
 * fence, not 5e.tools' monster object, so `monsterAc` / `monsterSpeeds` (which
 * read the latter) do not apply. The fence writes `ac: 12` or `ac: "12 (natural
 * armor)"`, whose leading number is the one Wild Shape takes, and
 * `speed: "40 ft., Climb 30 ft."`, where it takes the walk's (`walkOf`).
 */

const leadingNumber = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const m = /-?\d+/.exec(String(v ?? ''))
  return m ? parseInt(m[0], 10) : null
}

/**
 * The walking speed of a fence's speed line: the part that names no other mode.
 * **Not the line's first number** (MYDND-400): a creature that cannot walk leads
 * with another mode, `Swim 40 ft.`, which is how the monster builder writes an
 * empty Walk. That creature's walk is 0. A line that is missing or has no number
 * in it says nothing, and null leaves the Druid's own Speed standing.
 *
 * `parseSpeed` (`companion.ts`) is not used: it wants `ft`, and a hand-written
 * `30` or `30 feet` would come back as no walk at all.
 */
function walkOf(speed: unknown): number | null {
  const text = String(speed ?? '')
  if (!/\d/.test(text)) return null
  for (const part of text.split(/[,;]/)) {
    const m = /^\s*(?:walk(?:ing)?[\s:]+)?(\d+)/i.exec(part)
    if (m) return parseInt(m[1], 10)
  }
  return 0
}

/**
 * Whether the statblock itself says the creature flies. The list reads `moves`
 * off frontmatter, which a hand-written note may not carry, so this is the check
 * made when the Druid shapes (MYDND-400).
 */
export function statblockFlies(fence: StatblockFence | null): boolean {
  return /\bfly\b/i.test(String(fence?.speed ?? ''))
}

export function formFromStatblock(
  row: Pick<MonsterRow, 'id' | 'name' | 'cr'>,
  fence: StatblockFence | null,
): WildShapeForm {
  return {
    id: row.id,
    name: row.name,
    cr: row.cr,
    ac: leadingNumber(fence?.ac),
    walkSpeed: walkOf(fence?.speed),
  }
}

/** The character's Druid level, from its hit-die lines; 0 for a non-Druid. */
export function druidLevel(sheet: Sheet): number {
  return classesOfSheet(sheet).find(c => c.name.toLowerCase() === 'druid')?.level ?? 0
}

/**
 * Beasts at or under the cap, weakest first — `wildShapeForms`' order. Without
 * `canFly`, none whose `moves` has a Fly Speed, even one the GM chooses (a Swarm
 * of Insects climbs or flies).
 */
export function beastForms(rows: readonly MonsterRow[], cap: number | null, canFly: boolean): MonsterRow[] {
  if (cap === null) return []
  return rows
    .filter(m => (m.creatureType ?? '').toLowerCase().startsWith('beast') && m.cr !== null && m.cr <= cap)
    .filter(m => canFly || !m.moves.includes('fly'))
    .sort((a, b) => (a.cr ?? 0) - (b.cr ?? 0) || a.name.localeCompare(b.name))
}

export interface WildShapeRules {
  level: number
  /** Circle of the Moon's Circle Forms apply (MYDND-284). */
  moon: boolean
  cap: number | null
  /** A form may have a Fly Speed: Druid 8, Circle of the Moon or not (MYDND-400). */
  canFly: boolean
  /** How many Beast forms this Druid knows (MYDND-408). */
  knownCount: number
  tempHp: number
  /** The form as this Druid takes it: Circle Forms raise its AC to 13 + WIS. */
  take: (form: WildShapeForm) => WildShapeForm
}

/**
 * What Wild Shape gives this character: the CR cap, the temporary hit points,
 * and the form as taken. A Circle of the Moon Druid of level 3 or more gets
 * Circle Forms (MYDND-284), read off `sheet.subclasses`, which is the
 * subclass's note name for a Vault character and D&D Beyond's name for an
 * import; both are "Circle of the Moon".
 */
export function wildShapeRules(sheet: Sheet): WildShapeRules {
  const level = druidLevel(sheet)
  const moon = hasCircleForms(sheet.subclasses, level)
  const wis = sheet.abilities.find(a => a.label === 'WIS')?.mod ?? 0
  return {
    level,
    moon,
    cap: wildShapeCrCap(level, { moon }),
    canFly: wildShapeCanFly(level),
    knownCount: knownFormsCount(level),
    tempHp: wildShapeTempHp(level, { moon }),
    take: form => (moon ? { ...form, ac: circleFormsAc(form.ac, wis) } : form),
  }
}
