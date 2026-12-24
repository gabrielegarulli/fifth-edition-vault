// Area-of-effect spell parsing, Atlas template geometry, and token containment (MYDND-322).

import { laterSave, placesNothing, type LaterSave } from './areaTiming'
import { distanceFeet, standsOnMap, tokenName, type Bolt, type BoltLook, type Point, type RawToken, type SceneScale, type SceneTarget } from './beam'
import { halvesOnSave, isPhantasm, parseSpellConditions } from './condition'
import { onFloor, widthOf } from './push'
import { parseSpellRays, type SpellRay } from './rays'
import { effectKey, type FxLook, type SceneEffect, type SceneLook } from './sceneEffect'

/** What an area draws: a look (or `none`, the template alone), its colour, and a clip to fill it. */
export interface AreaLook {
  look: SceneLook
  color: string
  clip?: string
  /** The procedural effect that fills it (MYDND-339), set at cast time; see `SceneEffect.fx`. */
  fx?: FxLook
}

/**
 * Area-of-effect spells on the Atlas scene (MYDND-322): reading a spell's
 * shape, size and save from its note, placing its template as one of Atlas'
 * kept areas, and finding every token whose footprint lies inside it.
 *
 * Pure, so parsing, geometry and containment run in plain Node. `areaBridge.ts`
 * is the half that reads notes and drives Atlas.
 *
 * ## Why parsed from the note body
 *
 * Spell frontmatter carries range, duration, damage dice and damage types, but
 * not area shape, size or saving throw — those live in the prose of all 1,157
 * exported spell notes in regular 5e / 5.5e phrasing (`20-foot-radius Sphere`,
 * `15-foot Cone`, `15-foot Cube originating from you`, `100-foot-long,
 * 5-foot-wide Line`, `10-foot Emanation`). Reading the note on demand when Cast
 * is pressed means existing vaults work immediately with no exporter run.
 *
 * ## Geometry matches Atlas' `MeasureInput`
 *
 * Atlas draws four area shapes from two world-pixel points `[origin, end]`:
 * - `circle`: centre `origin`, radius `|end - origin|`.
 * - `cone`: apex `origin`, tip `end` (5e 53.1° opening: width = length).
 * - `square`: midpoint of near side `origin` to midpoint of far side `end`,
 *   width = length (a Cube).
 * - `line`: midpoint of near end `origin` to far end `end`, with `width` px.
 */

export type AreaShape = 'circle' | 'cone' | 'square' | 'line'
export type AreaOrigin = 'point' | 'caster' | 'emanation'
export type SaveAbility = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA'

export interface SpellArea {
  shape: AreaShape
  /** Display word matching the rulebook: Sphere, Cylinder, Emanation, Cone, Cube, Square, Line. */
  kind: 'Sphere' | 'Cylinder' | 'Emanation' | 'Cone' | 'Cube' | 'Square' | 'Line'
  /** Radius for Sphere/Cylinder/Emanation; side for Cube/Square; length for Cone/Line. */
  sizeFeet: number
  /** Line width in feet, present when `shape === 'line'`. */
  widthFeet?: number
  origin: AreaOrigin
  /** The saving throw the cast asks for, or null if the spell names none or asks for it later (`later`). */
  save: SaveAbility | null
  /** Whether a creature that succeeds on its save takes half damage. */
  halfOnSave: boolean
  /** How far a failed save pushes the target away from the caster, or null. */
  pushFeet: number | null
  /** True when the spell has no "Large or smaller" cap (e.g. Thunderwave). */
  pushIgnoresSize: boolean
  /** Canonical lowercase 5e conditions the cast imposes: on a failed save (MYDND-323), or outright where `unsaved`. */
  conditions: string[]
  /** When the spell offers a choice of condition (`Blinded or Deafened`), all options. */
  conditionChoices?: string[]
  /** An Emanation its spell holds in place: Tiny Hut "remains stationary", Globe of Invulnerability is "immobile" (MYDND-409). */
  stationary?: true
  /** Its conditions are what being in the area does, and no save is asked for them (MYDND-418). */
  unsaved?: true
  /** Its save and its damage are not the cast's: `save`, `halfOnSave` and `pushFeet` then say nothing (Web, MYDND-418; Spike Growth, MYDND-440). */
  later?: LaterSave
  /** Each target rolls for its own ray (Prismatic Spray, MYDND-418). */
  rays?: SpellRay[]
}

/** The geometry of a placed area, in Atlas' `MeasureInput` world-pixel shape. */
export interface PlacedArea {
  shape: AreaShape
  points: [Point, Point]
  width?: number
}

/** A placed area with its Atlas shader look, colour, floor and visibility. No `effect` is a plain template (MYDND-328). */
export interface AreaMeasure extends PlacedArea {
  color: string
  effect?: BoltLook
  walls?: false
  level?: string
  hidden?: true
  /** The token whose moves and turns Atlas carries this area along with (MYDND-409). It reads the two together or not at all. */
  follows?: string
  /** Where that token stood, and how it was turned, when the area was placed. */
  anchor?: Point & { rotation: number }
}

const SAVE_MAP: Record<string, SaveAbility> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA',
}

const stripFrontmatter = (note: string): string => note.replace(/^---[\s\S]*?---\r?\n?/, '')

/** Whether the note's prose says the area starts at the caster. */
const originatesFromCaster = (body: string, range?: string | null): boolean =>
  /\boriginating from you\b|\bemanat(?:es?|ing) from you\b|\bshoots? forth from you\b|\bblasts? out from you\b|\bcentered on you\b|\bcentred on you\b|\bfrom you in a direction\b/i.test(
    body,
  ) || /^self\b/i.test((range ?? '').trim())

/**
 * Parses a spell's area template, saving throw and area push from its note body.
 * Returns null for single-target or non-area spells.
 *
 * The push is read and not tabled (MYDND-398): a table of three names had
 * capped Gust of Wind and Pulse Wave at Large, which neither note says.
 *
 * What it answers is what the **cast** does (MYDND-418). A save that comes on a
 * creature's turn, or once a glyph is triggered, is `later`, and everything that
 * hangs on it is left out; a condition the area simply gives stays (`unsaved`).
 * So is damage that waits with no save (Spike Growth, MYDND-440).
 */
export function parseSpellArea(note: string, range?: string | null): SpellArea | null {
  const body = stripFrontmatter(note)
  // The Cube is how big the illusion may be, in one creature's mind, and holds nobody (MYDND-440).
  if (isPhantasm(body)) return null
  const parsed = matchShape(body, range)
  if (!parsed) return null

  const saveMatch = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw\b/i.exec(body)
  const named = saveMatch ? (SAVE_MAP[saveMatch[1].toLowerCase()] ?? null) : null
  const later = laterSave(body, named)
  const save = later ? null : named
  const halfOnSave = !later && halvesOnSave(body)

  const prosePush = later ? null : /\bpushed\s+(\d+)\s+feet\s+away\b/i.exec(body)
  const pushFeet = prosePush ? Number(prosePush[1]) : null
  const pushIgnoresSize = !/\bLarge or smaller\b/i.test(body)
  const condSpec = parseSpellConditions(note)
  const unsaved = condSpec?.trigger === 'cast'
  const rays = save ? parseSpellRays(body) : null
  const imposed = later && (!unsaved || placesNothing(later)) ? null : condSpec

  return {
    ...parsed,
    save,
    halfOnSave,
    pushFeet,
    pushIgnoresSize,
    conditions: imposed?.conditions ?? [],
    // A die chooses among a table's rays, not the caster.
    ...(imposed?.choices && !rays ? { conditionChoices: imposed.choices } : {}),
    ...(imposed && unsaved ? { unsaved } : {}),
    ...(later ? { later } : {}),
    ...(rays ? { rays } : {}),
    ...(parsed.kind === 'Emanation' && /\b(?:stationary|immobile)\b/i.test(body) ? { stationary: true as const } : {}),
  }
}

type ShapeMatch = Pick<SpellArea, 'shape' | 'kind' | 'sizeFeet' | 'widthFeet' | 'origin'>

function matchShape(body: string, range?: string | null): ShapeMatch | null {
  // 1. Line: "100-foot-long, 5-foot-wide Line", "90-foot long, 20-foot wide Line",
  //    "5-foot-wide, 100-foot-long line", or "A line ... 30 feet long and 5 feet wide".
  const lineLongWide =
    /\b(\d+)-foot[- ]long(?:,\s*|\s+and\s+)(\d+)-foot[- ]wide\s+line\b/i.exec(body) ??
    /\bline\b[^.\n]{0,40}?\b(\d+)\s+feet\s+long\s+and\s+(\d+)\s+feet\s+wide\b/i.exec(body)
  if (lineLongWide) {
    const sizeFeet = Number(lineLongWide[1])
    const widthFeet = Number(lineLongWide[2])
    if (sizeFeet > 0 && widthFeet > 0) {
      const fromPoint = /\ba point you choose within range\b/i.test(body) && !originatesFromCaster(body, range)
      return { shape: 'line', kind: 'Line', sizeFeet, widthFeet, origin: fromPoint ? 'point' : 'caster' }
    }
  }
  const lineWideLong = /\b(\d+)-foot[- ]wide(?:,\s*|\s+and\s+)(\d+)-foot[- ]long\s+line\b/i.exec(body)
  if (lineWideLong) {
    const widthFeet = Number(lineWideLong[1])
    const sizeFeet = Number(lineWideLong[2])
    if (sizeFeet > 0 && widthFeet > 0) {
      const fromPoint = /\ba point you choose within range\b/i.test(body) && !originatesFromCaster(body, range)
      return { shape: 'line', kind: 'Line', sizeFeet, widthFeet, origin: fromPoint ? 'point' : 'caster' }
    }
  }

  // 2. Sphere / Cylinder / Emanation / Cone / Cube / Square:
  //    "20-foot-radius Sphere", "20-foot-radius, 40-foot-high Cylinder",
  //    "10-foot Emanation", "15-foot Cone", "15-foot Cube", "20-foot square".
  const simple =
    /\b(\d+)-foot(?:[- ]radius)?(?:,\s*\d+-foot-(?:high|tall))?\s+(Sphere|Cylinder|Emanation|Cone|Cube|Square)\b/i.exec(
      body,
    )
  if (!simple) return null

  const sizeFeet = Number(simple[1])
  if (!(sizeFeet > 0)) return null
  const rawKind = simple[2].toLowerCase()

  if (rawKind === 'emanation') {
    return { shape: 'circle', kind: 'Emanation', sizeFeet, origin: 'emanation' }
  }
  if (rawKind === 'cone') {
    return { shape: 'cone', kind: 'Cone', sizeFeet, origin: 'caster' }
  }
  if (rawKind === 'cube' || rawKind === 'square') {
    const fromSelf = originatesFromCaster(body, range)
    return { shape: 'square', kind: rawKind === 'square' ? 'Square' : 'Cube', sizeFeet, origin: fromSelf ? 'caster' : 'point' }
  }
  const kind = rawKind === 'cylinder' ? 'Cylinder' : 'Sphere'
  const centeredOnSelf = /\bcentered on you\b|\bcentred on you\b|\bemanating from you\b/i.test(body)
  return { shape: 'circle', kind, sizeFeet, origin: centeredOnSelf ? 'emanation' : 'point' }
}

/** Human-readable template label: `20 ft Sphere`, `15 ft Cone`, `100 × 5 ft Line`. */
export function describeArea(area: SpellArea): string {
  if (area.shape === 'line' && area.widthFeet) return `${area.sizeFeet} × ${area.widthFeet} ft Line`
  return `${area.sizeFeet} ft ${area.kind}`
}

/** Whether a spell's duration lasts beyond the instant it is cast. */
export function isPersistentDuration(duration: string | null | undefined): boolean {
  const text = (duration ?? '').trim().toLowerCase()
  return text !== '' && !text.startsWith('instantaneous')
}

/**
 * Whether a kept area moves with its caster (MYDND-409). An Emanation "moves
 * with the creature or object that is its origin unless it is an instantaneous
 * or a stationary effect" (2024); every other shape stays where it was put.
 */
export const followsCaster = (area: SpellArea, duration: string | null | undefined): boolean =>
  area.kind === 'Emanation' && area.stationary !== true && isPersistentDuration(duration)

/** Default Atlas shader look & colour derived from a spell's damage types. */
const DAMAGE_LOOKS: Record<string, Bolt> = {
  fire: { look: 'fire', color: '#ec7500' },
  cold: { look: 'frost', color: '#8ad1f8' },
  lightning: { look: 'lightning', color: '#086ddd' },
  thunder: { look: 'lightning', color: '#38bdf8' },
  radiant: { look: 'radiance', color: '#e0ac00' },
  force: { look: 'radiance', color: '#7852ee' },
  necrotic: { look: 'shadow', color: '#6b21a8' },
  psychic: { look: 'shadow', color: '#a855f7' },
  acid: { look: 'mist', color: '#22c55e' },
  poison: { look: 'mist', color: '#16a34a' },
}

const DEFAULT_AREA_LOOK: Bolt = { look: 'mist', color: '#9ca3af' }

export function defaultAreaLook(damageTypes: readonly string[] | null | undefined): Bolt {
  for (const raw of damageTypes ?? []) {
    const found = DAMAGE_LOOKS[raw.trim().toLowerCase()]
    if (found) return found
  }
  return DEFAULT_AREA_LOOK
}

/**
 * What look & colour an area spell draws: the character's assignment if set,
 * else its damage-type default; and the assignment's clip, played filling the
 * area once it is placed (MYDND-325).
 */
export function areaEffectFor(
  assigned: Readonly<Record<string, SceneEffect>>,
  name: string,
  damageTypes: readonly string[] | null | undefined,
): AreaLook {
  const own = assigned[effectKey('spell', name)]
  if (!own) return defaultAreaLook(damageTypes)
  return { look: own.look, color: own.color, ...(own.clip && { clip: own.clip }) }
}

/** Unit vector from `from` toward `to`, defaulting to east when coincident. */
function direction(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy)
  return len > 0 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 }
}

/**
 * Turns a spell area + caster anchor + cursor position into Atlas `MeasureInput`
 * geometry (`points` and optional `width`, in world pixels).
 *
 * - **Emanation**: centred on `anchor`, radius = caster footprint radius + spell radius.
 * - **Point Sphere/Cylinder**: centred on `cursor`, radius = spell radius.
 * - **Point Cube**: centred on `cursor`, near-side midpoint to far-side midpoint along +X.
 * - **Caster Cone / Cube / Line**: starts at the caster's edge toward `cursor`
 *   so the caster is cleanly outside the area, extending `sizeFeet` along that ray.
 */
export function areaGeometry({
  area,
  anchor,
  cursor,
  casterRadius,
  scale,
}: {
  area: SpellArea
  anchor: Point
  cursor: Point
  casterRadius: number
  scale: SceneScale
}): PlacedArea {
  const px = (feet: number): number => (feet / scale.feetPerCell) * scale.cell
  const sizePx = px(area.sizeFeet)

  if (area.origin === 'emanation') {
    const r = Math.max(0, casterRadius) + sizePx
    return { shape: 'circle', points: [{ x: anchor.x, y: anchor.y }, { x: anchor.x + r, y: anchor.y }] }
  }

  if (area.origin === 'point') {
    if (area.shape === 'circle') {
      return { shape: 'circle', points: [{ x: cursor.x, y: cursor.y }, { x: cursor.x + sizePx, y: cursor.y }] }
    }
    if (area.shape === 'square') {
      const half = sizePx / 2
      return {
        shape: 'square',
        points: [
          { x: cursor.x - half, y: cursor.y },
          { x: cursor.x + half, y: cursor.y },
        ],
      }
    }
    const dir = direction(anchor, cursor)
    const width = area.shape === 'line' ? px(area.widthFeet ?? 5) : undefined
    return {
      shape: area.shape,
      points: [
        { x: cursor.x, y: cursor.y },
        { x: cursor.x + dir.x * sizePx, y: cursor.y + dir.y * sizePx },
      ],
      ...(width !== undefined && { width }),
    }
  }

  // Caster-anchored Cone, Cube (e.g. Thunderwave), or Line (e.g. Lightning Bolt).
  const dir = direction(anchor, cursor)
  const lead = Math.max(0, casterRadius)
  const origin = { x: anchor.x + dir.x * lead, y: anchor.y + dir.y * lead }
  const end = { x: origin.x + dir.x * sizePx, y: origin.y + dir.y * sizePx }
  const width = area.shape === 'line' ? px(area.widthFeet ?? 5) : undefined
  return {
    shape: area.shape,
    points: [origin, end],
    ...(width !== undefined && { width }),
  }
}

/** Small tolerance in pixels so a token sitting squarely on a grid edge counts as inside. */
const TOLERANCE = 1e-3

/** Whether a single world-pixel point lies inside `placed`. */
export function pointInArea(point: Point, placed: PlacedArea): boolean {
  const [origin, end] = placed.points
  const dx = end.x - origin.x
  const dy = end.y - origin.y
  const length = Math.hypot(dx, dy)
  if (!(length > 0)) return false

  const px = point.x - origin.x
  const py = point.y - origin.y

  if (placed.shape === 'circle') {
    return Math.hypot(px, py) <= length + TOLERANCE
  }

  const ux = dx / length
  const uy = dy / length
  const along = px * ux + py * uy
  const across = Math.abs(px * -uy + py * ux)

  if (placed.shape === 'cone') {
    // 5e Cone: at distance `d` from the apex, width equals `d` (half-width = 0.5 * d).
    return along >= -TOLERANCE && along <= length + TOLERANCE && across <= 0.5 * along + TOLERANCE
  }
  if (placed.shape === 'square') {
    return along >= -TOLERANCE && along <= length + TOLERANCE && across <= length / 2 + TOLERANCE
  }
  // Line: rectangle of `length` × `width` centred on the spine.
  const halfWidth = (placed.width ?? 0) / 2
  return along >= -TOLERANCE && along <= length + TOLERANCE && across <= halfWidth + TOLERANCE
}

/** Cell centres occupied by `token`, based on its square footprint width (1×1, 2×2, 3×3...). */
function footprintPoints(token: RawToken, cell: number): Point[] {
  const cx = token.x as number
  const cy = token.y as number
  const w = Math.round(widthOf(token))
  if (w <= 1 || !(cell > 0)) return [{ x: cx, y: cy }]
  const out: Point[] = []
  const offset = (w - 1) / 2
  for (let gx = 0; gx < w; gx += 1) {
    for (let gy = 0; gy < w; gy += 1) {
      out.push({ x: cx + (gx - offset) * cell, y: cy + (gy - offset) * cell })
    }
  }
  return out
}

/**
 * Every token on the same floor whose footprint overlaps `placed`, sorted
 * nearest to the area's origin first. Shares the duplicate-name instance
 * numbering convention of `targetsFrom`.
 */
export function tokensInPlacedArea({
  tokens,
  floors = [],
  placed,
  scale,
  casterId = null,
  excludeCaster = false,
  floor = null,
}: {
  tokens: Readonly<Record<string, RawToken>>
  floors?: readonly { id?: unknown }[]
  placed: PlacedArea
  scale: SceneScale
  casterId?: string | null
  excludeCaster?: boolean
  floor?: string | null
}): SceneTarget[] {
  const first = typeof floors[0]?.id === 'string' ? floors[0].id : null
  const activeFloor = floor ?? first
  const [origin] = placed.points

  const allOnMap = Object.entries(tokens).filter(
    ([, t]) => standsOnMap(t) && Number.isFinite(t.x) && Number.isFinite(t.y) && onFloor(t, activeFloor, first),
  )
  const seen = new Map<string, number>()
  for (const [, token] of allOnMap) {
    const name = tokenName(token)
    seen.set(name, (seen.get(name) ?? 0) + 1)
  }

  return allOnMap
    .filter(([id, token]) => {
      if (excludeCaster && id === casterId) return false
      return footprintPoints(token, scale.cell).some(pt => pointInArea(pt, placed))
    })
    .map(([id, token]) => {
      const name = tokenName(token) || 'Unnamed token'
      const number = typeof token.instanceNumber === 'number' ? token.instanceNumber : null
      const shared = (seen.get(tokenName(token)) ?? 0) > 1
      const at = { x: token.x as number, y: token.y as number }
      return {
        id,
        ...at,
        label: shared && number !== null ? `${name} ${number}` : name,
        feet: distanceFeet(origin, at, scale),
        hidden: token.isHidden === true,
      }
    })
    .sort((a, b) => a.feet - b.feet || a.label.localeCompare(b.label))
}
