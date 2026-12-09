// A spell's animation spec, read from its note: shape, size, type and targets (MYDND-338).

import { parseSpellArea, type SpellArea } from './area'
import { attackCount } from './attack'
import { compact } from './beam'

/**
 * What a cast looks like on the map, as data: which shape the spell takes,
 * how big, what fills it, and how many targets it hits (MYDND-338).
 *
 * Pure, so every spell in the vault can be read in plain Node. It replaces
 * nothing yet: it is what a procedural effect (one per damage type, plus
 * healing, each able to fill any shape) is driven by, so a cast plays its
 * animation without anyone assigning a clip.
 *
 * ## Where each field comes from
 *
 * - **The area** is `parseSpellArea`'s, from the prose. Its Sphere centred on
 *   the caster is an emanation here, because that is how it moves and draws.
 * - **A wall** is prose too, `wall up to 60 feet long`. `parseSpellArea` has no
 *   walls: Atlas has no wall template.
 * - **Beams** are `attackCount`'s table, plus Magic Missile, which never rolls.
 * - **A chain** is a table of one: Chain Lightning's leaps are prose no other
 *   spell shares.
 * - **The type** is a damage type from the frontmatter, the first one the prose
 *   names, since the frontmatter lists them alphabetically: Spirit Guardians is
 *   radiant before necrotic, as the spell reads. With no damage type, a spell
 *   that restores hit points is healing. Anything else has no animation.
 */

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const
export type DamageType = (typeof DAMAGE_TYPES)[number]
export type AnimationType = DamageType | 'healing'

export type AnimationShape =
  | 'single'
  | 'several'
  | 'chain'
  | 'self'
  | 'cone'
  | 'cube'
  | 'cylinder'
  | 'line'
  | 'sphere'
  | 'emanation'
  | 'wall'

export interface SpellAnimation {
  shape: AnimationShape
  /** What fills it: the first damage type the prose names, or healing. */
  type: AnimationType
  /** Every type the spell deals, in the prose's order; `type` is the first. */
  types: AnimationType[]
  /** Radius for sphere, cylinder and emanation; side for a cube; length for a cone, line or wall. */
  sizeFeet?: number
  /** A line's width. */
  widthFeet?: number
  /** How many hits for several and chain. */
  targets?: number
  /** Where an area starts: at the caster, or at a point the caster picks. */
  origin?: 'caster' | 'point'
}

export interface SpellAnimationInput {
  name: string
  /** The whole note, frontmatter and all. */
  note: string
  range?: string | null
  /** The frontmatter's `damage_types`. */
  damageTypes?: readonly string[] | null
  /** The frontmatter's `heal_dice`, on the few notes the exporter derives it for (8 in Lore). */
  healDice?: string | null
  /** The slot it is cast with; the spell's level when not upcast. */
  rank?: number
  /** For cantrips whose beams grow with the caster, such as Eldritch Blast. */
  characterLevel?: number
}

const isDamageType = (value: string): value is DamageType => DAMAGE_TYPES.some(type => type === value)

/** Chain spells: how many targets the chain hits in all, the first included. */
const CHAINS: Record<string, (rank: number) => number> = {
  // A bolt at one target, three leaps, and one more leap per slot above 6th.
  chainlightning: rank => 4 + Math.max(0, rank - 6),
}

/** Several-target spells `attackCount` leaves out because they never roll. */
const MISSILES: Record<string, (rank: number) => number> = {
  // Three darts, and one more for each slot level above 1st.
  magicmissile: rank => 3 + Math.max(0, rank - 1),
}

const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }
const countOf = (word: string): number | null => NUMBERS[word.toLowerCase()] ?? (/^\d+$/.test(word) ? Number(word) : null)

const bodyOf = (note: string): string => note.replace(/^---[\s\S]*?---\r?\n?/, '')

/** The damage types the spell deals, in the order its prose first names them. */
function typesInOrder(body: string, damageTypes: readonly string[]): DamageType[] {
  const known = [...new Set(damageTypes.map(type => type.trim().toLowerCase()).filter(isDamageType))]
  const at = (type: DamageType): number => {
    const found = new RegExp(`\\b${type}\\s+damage\\b`, 'i').exec(body) ?? new RegExp(`\\b${type}\\b`, 'i').exec(body)
    return found ? found.index : Number.POSITIVE_INFINITY
  }
  return known.map((type, index) => ({ type, index, at: at(type) })).sort((a, b) => a.at - b.at || a.index - b.index).map(({ type }) => type)
}

/**
 * Whether the prose gives hit points back, by an amount: `regains 4d8 + 15 Hit
 * Points`, `restoring 70 Hit Points`, `regain a number of Hit Points`, `regains
 * all its Hit Points`, `regains Hit Points equal to`. Without one it is a
 * mention, not a heal: Beacon of Hope's `regains the maximum number of Hit
 * Points possible from any healing`, Simulacrum's `the only way to restore its
 * Hit Points`. "Can't regain" is a negation.
 */
const restoresHitPoints = (body: string): boolean =>
  /\b(?<!can't |cannot |can not |doesn't |don't )(?:regains?|restor(?:e|es|ing))\s+(?:up to\s+)?(?:\d+d\d+|\d+|all (?:of )?(?:its|their)|a number of)\b[^.]{0,40}?\bhit points\b/i.test(body) ||
  /\b(?<!can't |cannot |can not |doesn't |don't )(?:regains?|restor(?:e|es|ing))\s+hit points\s+equal to\b/i.test(body)

/** A wall's length: `wall up to 60 feet long`, or its panels laid end to end. */
function wallLength(body: string): number | null {
  const long = /\bwall\b[^.]{0,80}?\bup to (\d+) feet long\b/i.exec(body)
  if (long) return Number(long[1])
  // Wall of Ice: "a flat surface made up of ten 10-foot-square panels", a sentence after the wall.
  const panels = /\b(\w+) (\d+)-foot(?:-by-\d+-foot|[- ]square)? panels\b/i.exec(body)
  if (panels && /\bwall\b/i.test(body)) {
    const count = countOf(panels[1])
    if (count) return count * Number(panels[2])
  }
  return null
}

function fromArea(area: SpellArea): Pick<SpellAnimation, 'shape' | 'sizeFeet' | 'widthFeet' | 'origin'> {
  const origin = area.origin === 'point' ? 'point' : 'caster'
  const sized = { sizeFeet: area.sizeFeet, origin } as const
  switch (area.kind) {
    case 'Emanation':
      return { shape: 'emanation', ...sized }
    case 'Sphere':
      return { shape: area.origin === 'emanation' ? 'emanation' : 'sphere', ...sized }
    case 'Cylinder':
      return { shape: 'cylinder', ...sized }
    case 'Cone':
      return { shape: 'cone', ...sized }
    case 'Cube':
    case 'Square':
      return { shape: 'cube', ...sized }
    case 'Line':
      return { shape: 'line', ...sized, ...(area.widthFeet ? { widthFeet: area.widthFeet } : {}) }
  }
}

/**
 * A spell's animation spec, or null for a spell that deals no damage and heals
 * no one: a buff, a summons or a utility spell has nothing to fill a shape with.
 */
export function spellAnimation({ name, note, range, damageTypes, healDice, rank, characterLevel = 1 }: SpellAnimationInput): SpellAnimation | null {
  const body = bodyOf(note)
  const damage = typesInOrder(body, damageTypes ?? [])
  const heals = !!healDice?.trim() || restoresHitPoints(body)
  const types: AnimationType[] = damage.length > 0 ? damage : heals ? ['healing'] : []
  if (types.length === 0) return null
  const typed = { type: types[0], types }
  const key = compact(name)
  const level = rank ?? 1

  const chain = CHAINS[key]
  if (chain) return { shape: 'chain', ...typed, targets: chain(level) }

  const beams = MISSILES[key]?.(level) ?? attackCount(name, level, characterLevel)
  if (beams !== null && beams > 1) return { shape: 'several', ...typed, targets: beams }

  const wall = wallLength(body)
  if (wall !== null) return { shape: 'wall', ...typed, sizeFeet: wall, origin: 'point' }

  const area = parseSpellArea(note, name, range)
  if (area) return { ...fromArea(area), ...typed }

  // Older and third-party notes draw a circle on the ground: `a 100-foot-radius
  // circle centered on that point` (Earthquake), `a 30-foot radius centered on a
  // point` (Maelstrom). parseSpellArea does not read them; Atlas' area cast keeps
  // its own rules, so this stays here. A light's `in a 20-foot radius` is neither.
  const circle = /\b(\d+)[- ]foot[- ]radius(?: circle\b| centr?e(?:d|red) on\b)/i.exec(body)
  if (circle) return { shape: 'sphere', ...typed, sizeFeet: Number(circle[1]), origin: 'point' }

  const upTo = /\bup to (two|three|four|five|six|seven|eight|nine|ten|twelve|\d+) (?:creatures|targets)\b/i.exec(body)
  const several = upTo ? countOf(upTo[1]) : null
  if (several !== null && several > 1) return { shape: 'several', ...typed, targets: several }

  if (/^self\b/i.test((range ?? '').trim())) return { shape: 'self', ...typed }
  return { shape: 'single', ...typed }
}

const SHAPE_LABELS: Record<AnimationShape, string> = {
  single: 'Single target',
  several: 'Several targets',
  chain: 'Chain',
  self: 'Self',
  cone: 'Cone',
  cube: 'Cube',
  cylinder: 'Cylinder',
  line: 'Line',
  sphere: 'Sphere',
  emanation: 'Emanation',
  wall: 'Wall',
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** `Sphere · 20 ft radius · at a point · Fire`, `Chain · 4 targets · Lightning`. */
export function describeAnimation(animation: SpellAnimation): string {
  const { shape, sizeFeet, widthFeet, targets, origin, types } = animation
  const size =
    sizeFeet === undefined
      ? null
      : shape === 'sphere' || shape === 'cylinder' || shape === 'emanation'
        ? `${sizeFeet} ft radius`
        : shape === 'line' && widthFeet
          ? `${sizeFeet} × ${widthFeet} ft`
          : shape === 'cube'
            ? `${sizeFeet} ft`
            : `${sizeFeet} ft long`
  const from = shape === 'emanation' || origin === undefined ? null : origin === 'caster' ? 'from the caster' : 'at a point'
  return [SHAPE_LABELS[shape], size, targets ? `${targets} targets` : null, from, types.map(capital).join(' + ')]
    .filter((part): part is string => !!part)
    .join(' · ')
}
