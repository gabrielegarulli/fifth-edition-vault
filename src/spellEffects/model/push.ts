import { standsOnMap, type Point, type RawToken, type SceneScale } from './beam'

/**
 * Where a pushed token lands (MYDND-179).
 *
 * Pure, so a wall, a crowd and a diagonal run in plain Node. `bridge.ts` is the
 * half that reads the scene and writes the move.
 *
 * Pull is the same walk turned around (MYDND-319): toward the caster, and no
 * further than beside it.
 *
 * Repelling Blast and the Push mastery say the same thing: *up to* 10 feet,
 * *straight away* from you, *if it is Large or smaller*. "Up to" is what lets a
 * push stop early, so nothing here needs a ruling.
 *
 * ## It walks, one square at a time
 *
 * Moving straight to the far end would carry a token through a wall or onto
 * another creature. So the line is taken a square at a time, each step snapped
 * as a drag snaps, and the token stops on the last step that was clear.
 *
 * **On a square grid a step is one square, however it slants,** because a
 * diagonal costs 5 feet in the rules: 10 feet is two squares along a diagonal,
 * where measuring in a straight line would make it one and a half and snap to
 * one. Without squares (hexes, or snapping off) it is plain distance.
 *
 * ## What stops it
 *
 * Every wall but an open door, which is what stops a player's token in Atlas
 * (`movementWalls`): a window stops a body while it lets the light through.
 * A wall Atlas marks `blocks: 'sight'` or `'light'` stops only that, not a body.
 * Another token stops it too, on the same floor. Only the line through the
 * token's centre is tested against walls, so a Large token can clip a corner.
 */

/** A wall as Atlas stores it, as much of it as is read here. */
export interface RawWall {
  type?: unknown
  closed?: unknown
  /** What alone the wall stops, where it stops only one thing: `sight`, `light` or `movement`. */
  blocks?: unknown
  p1?: Point
  p2?: Point
  level?: unknown
  levels?: unknown
}

export type PushStop = 'too-big' | 'wall' | 'token' | null

export interface Pushed {
  /** How far it went, which can be 0. */
  feet: number
  /** Why it went no further, or null where it went the whole way. */
  stop: PushStop
}

const isPoint = (p: Point | undefined): p is Point => Number.isFinite(p?.x) && Number.isFinite(p?.y)

/**
 * An open door lets a body through, and so does a wall shrunk to a point, and
 * so does a wall Atlas draws to stop only sight or only light (`blocks`).
 */
export const stopsMovement = ({ type, closed, blocks, p1, p2 }: RawWall): boolean => {
  if (!isPoint(p1) || !isPoint(p2)) return false
  if (blocks === 'sight' || blocks === 'light') return false
  const door = type === 'door' || type === 'secret-door'
  return !(door && closed === false) && !(p1.x === p2.x && p1.y === p2.y)
}

/**
 * Whether an object stands on this floor. A scene with no floors has one, and
 * the first floor is where anything with no floor of its own stands.
 */
export function onFloor(object: { level?: unknown; levels?: unknown }, floor: string | null, first: string | null): boolean {
  if (first === null || object.levels === 'all') return true
  if (Array.isArray(object.levels) && object.levels.length > 0) return object.levels.includes(floor)
  return (typeof object.level === 'string' ? object.level : first) === floor
}

/** Whether walking from `a` to `b` crosses the wall `p`–`q`. */
export function crosses(a: Point, b: Point, p: Point, q: Point): boolean {
  const rx = b.x - a.x
  const ry = b.y - a.y
  const sx = q.x - p.x
  const sy = q.y - p.y
  const across = rx * sy - ry * sx
  if (across === 0) return false
  const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / across
  const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / across
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
}

/** A token's width in squares: Atlas stores 1, 1.5, 2 for 1×1, 2×2, 3×3. */
export const widthOf = (token: RawToken): number => {
  const size = typeof token.size === 'number' && token.size > 0 ? token.size : 1
  return Math.max(1, 2 * size - 1)
}

/** Whether two tokens' squares overlap, with `a` standing at `at`. Touching is not overlapping. */
function overlaps(at: Point, a: RawToken, b: RawToken, cell: number): boolean {
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return false
  const reach = ((widthOf(a) + widthOf(b)) / 2) * cell - 1
  return Math.abs(at.x - (b.x as number)) < reach && Math.abs(at.y - (b.y as number)) < reach
}

/**
 * Whether a creature is beyond what can be pushed, which is Large.
 *
 * Its note says first: a Huge statblock on a token left at the default size is
 * still Huge. Failing that the token's own footprint decides, where 2 is 3×3.
 *
 * @param noteSize the note's `size`, which is `Medium` or `Small/Medium`
 */
export function tooBigToPush(noteSize: unknown, tokenSize: unknown): boolean {
  if (typeof noteSize === 'string' && noteSize.trim()) return /huge|gargantuan/i.test(noteSize)
  return typeof tokenSize === 'number' && tokenSize >= 2
}

/** Where a push from `from` takes the token, and why it stopped there. */
export function planPush({
  tokens,
  walls = {},
  floors = [],
  targetId,
  from,
  feet,
  scale,
  onSquares,
  snap,
  pull = false,
  casterId = null,
}: {
  tokens: Readonly<Record<string, RawToken>>
  walls?: Readonly<Record<string, RawWall>>
  /** The scene's floors, bottom first; empty for a scene with one. */
  floors?: readonly { id?: unknown }[]
  targetId: string
  from: Point
  feet: number
  scale: SceneScale
  onSquares: boolean
  /** Where a drag would settle a token of this size. */
  snap: (point: Point, size: number) => Point
  /**
   * Straight toward `from` instead of away (MYDND-319): Thorn Whip, Lightning
   * Lure. It stops beside the caster, never on it.
   */
  pull?: boolean
  /** The caster's token, whose footprint a pull stops beside. */
  casterId?: string | null
}): Pushed & { at: Point } {
  const token = tokens[targetId]
  const start = { x: token?.x as number, y: token?.y as number }
  const sign = pull ? -1 : 1
  const dx = (start.x - from.x) * sign
  const dy = (start.y - from.y) * sign
  const length = onSquares ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy)
  // Standing on the caster there is no "away", and no "toward" either.
  if (!token || !(length > 0)) return { at: start, feet: 0, stop: null }

  const first = typeof floors[0]?.id === 'string' ? floors[0].id : null
  const floor = typeof token.level === 'string' ? token.level : first
  const standing = Object.entries(tokens)
    .filter(([id, other]) => id !== targetId && standsOnMap(other) && onFloor(other, floor, first))
    .map(([, other]) => other)
  const blocking = Object.values(walls).filter(wall => stopsMovement(wall) && onFloor(wall, floor, first))

  const size = typeof token.size === 'number' ? token.size : 1
  // A pull ends with the two footprints touching: the gap between them is as
  // far as it can go, whatever the feet say.
  const caster = casterId ? tokens[casterId] : undefined
  const gap = pull ? Math.max(0, length / scale.cell - (widthOf(token) + (caster ? widthOf(caster) : 1)) / 2) : Infinity
  const cells = Math.min(feet / scale.feetPerCell, gap)
  // Whole squares only on a grid, so 10 feet on a 15-foot square goes nowhere.
  const steps = onSquares ? Math.floor(cells) : Math.ceil(cells)

  let at = start
  let went = 0
  for (let step = 1; step <= steps; step += 1) {
    const along = (Math.min(step, cells) * scale.cell) / length
    const next = snap({ x: start.x + dx * along, y: start.y + dy * along }, size)
    if (next.x === at.x && next.y === at.y) continue
    if (blocking.some(wall => crosses(at, next, wall.p1 as Point, wall.p2 as Point))) {
      return { at, feet: went * scale.feetPerCell, stop: 'wall' }
    }
    if (standing.some(other => overlaps(next, token, other, scale.cell))) {
      return { at, feet: went * scale.feetPerCell, stop: 'token' }
    }
    at = next
    went = Math.min(step, cells)
  }
  return { at, feet: went * scale.feetPerCell, stop: null }
}

/**
 * Whether two tokens stand within `feet` of each other, footprint to footprint.
 *
 * Side by side is 5 feet with no gap at all, so a gap of one whole square is
 * already 10: the gap has to be *less* than the distance. Hexes sit closer than
 * their width, so the second ring's gap is under one, hence the wider margin.
 */
export function withinFeet(a: RawToken, b: RawToken, feet: number, scale: SceneScale, hex = false): boolean {
  if (!isPoint(a as Point) || !isPoint(b as Point)) return false
  const apart = Math.max(Math.abs((a.x as number) - (b.x as number)), Math.abs((a.y as number) - (b.y as number)))
  const gap = apart / scale.cell - (widthOf(a) + widthOf(b)) / 2
  return (gap + (hex ? 0.3 : 0.01)) * scale.feetPerCell < feet
}

/** What a push (or a pull) did, in the words a Notice or a volley's summary ends on. */
export function pushLine(label: string, { feet, stop }: Pushed, pull = false): string {
  const verb = pull ? 'pull' : 'push'
  if (stop === 'too-big') return `${label} is too big to ${verb}`
  const reason = stop === 'wall' ? 'a wall' : stop === 'token' ? 'another creature' : null
  if (feet > 0) return `${label} ${verb}ed ${Math.round(feet)} ft${reason ? `, stopped by ${reason}` : ''}`
  return reason ? `${label} cannot be ${verb}ed: ${reason} is in the way` : `${label} did not move`
}

/** How far a spell pulls, on a hit or a failed save, and whether it moves a creature of any size. */
export interface SpellPull {
  feet: number
  on: 'hit' | 'save'
  /** False where the spell says "Large or smaller". */
  ignoresSize: boolean
  /** The spell's damage lands only on a target this close once pulled (Lightning Lure). */
  hurtsWithin?: number
}

/** By compacted name. Grasp of Hadar is an invocation, so no spell's name finds it here. */
const PULLS: Record<string, SpellPull> = {
  thornwhip: { feet: 10, on: 'hit', ignoresSize: false },
  lightninglure: { feet: 10, on: 'save', ignoresSize: true, hurtsWithin: 5 },
}

/**
 * A spell's pull (MYDND-319), or null. A table, as `attackCount`'s is: no note
 * has a key for it, and the prose differs per spell. A pull on a failed save
 * follows the save the cast rolls (`parseSpellSave`).
 */
export function spellPull(spell: string): SpellPull | null {
  return PULLS[spell.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? null
}
