// The look of a spell's procedural effect (MYDND-339): a colour profile per
// damage type and healing, and the maths the choreography shares. Ported from
// Gabriele's `spell-animations.html` (2026-12-07), which plays MYDND-338's
// `SpellAnimation` spec on a Canvas 2D battlemap. Pure: the drawing is
// `obsidian/fxDraw.ts`, the timing `obsidian/fxCast.ts`.

import type { AnimationShape, AnimationType } from './animation'

/** What a profile's particles do: one per damage type, and healing. */
export type Behavior = AnimationType

/** The ground mark an impact leaves while it fades. */
export type DecalKind =
  | 'scorch'
  | 'frost'
  | 'lichtenberg'
  | 'acid'
  | 'miasma'
  | 'wither'
  | 'sigil'
  | 'arcane'
  | 'ripple'
  | 'crater'
  | 'spines'
  | 'slashes'
  | 'bloom'

export interface Profile {
  /** Hot centre, body, rim and the dark backing that keeps it readable on a bright map. */
  core: string
  mid: string
  edge: string
  dark: string
  /** The light it casts on the map, as RGB. */
  glowRgba: readonly [number, number, number]
  /** How hard it hits, 0 to about 1.4: scales the light, impact sizes and recoil. */
  shake: number
  decal: DecalKind
  behavior: Behavior
}

const profile = (p: Omit<Profile, 'behavior'>, behavior: Behavior): Profile => ({ ...p, behavior })

export const PROFILES: Record<AnimationType, Profile> = {
  fire: profile({ core: '#fff8d6', mid: '#ff9626', edge: '#d9320c', dark: '#2a0f08', glowRgba: [255, 130, 35], shake: 1.0, decal: 'scorch' }, 'fire'),
  cold: profile({ core: '#ffffff', mid: '#a8e8ff', edge: '#2b9be8', dark: '#103454', glowRgba: [110, 215, 255], shake: 0.45, decal: 'frost' }, 'cold'),
  lightning: profile(
    { core: '#ffffff', mid: '#b5f0ff', edge: '#2f82ff', dark: '#12266b', glowRgba: [100, 195, 255], shake: 0.9, decal: 'lichtenberg' },
    'lightning',
  ),
  acid: profile({ core: '#f3ffd1', mid: '#9ef525', edge: '#3ea314', dark: '#17380b', glowRgba: [145, 240, 40], shake: 0.35, decal: 'acid' }, 'acid'),
  poison: profile({ core: '#d9ffb5', mid: '#4ad44e', edge: '#1f6e38', dark: '#36134a', glowRgba: [90, 210, 95], shake: 0.25, decal: 'miasma' }, 'poison'),
  necrotic: profile(
    { core: '#12061c', mid: '#8430db', edge: '#89f279', dark: '#09030f', glowRgba: [145, 75, 220], shake: 0.5, decal: 'wither' },
    'necrotic',
  ),
  radiant: profile({ core: '#ffffff', mid: '#fff099', edge: '#f2b01e', dark: '#6b4208', glowRgba: [255, 220, 110], shake: 0.4, decal: 'sigil' }, 'radiant'),
  force: profile({ core: '#ffffff', mid: '#f0abfc', edge: '#9333ea', dark: '#2e1065', glowRgba: [215, 130, 255], shake: 0.65, decal: 'arcane' }, 'force'),
  psychic: profile({ core: '#ffe4f6', mid: '#f472b6', edge: '#9333ea', dark: '#380e4d', glowRgba: [240, 110, 200], shake: 0.4, decal: 'ripple' }, 'psychic'),
  thunder: profile({ core: '#ffffff', mid: '#dbeafe', edge: '#60a5fa', dark: '#334155', glowRgba: [185, 220, 255], shake: 1.35, decal: 'crater' }, 'thunder'),
  bludgeoning: profile(
    { core: '#fff5e6', mid: '#d6b692', edge: '#8a6b4e', dark: '#2e2118', glowRgba: [215, 180, 140], shake: 1.25, decal: 'crater' },
    'bludgeoning',
  ),
  piercing: profile(
    { core: '#ffffff', mid: '#e2e8f0', edge: '#64748b', dark: '#1e293b', glowRgba: [220, 235, 250], shake: 0.4, decal: 'spines' },
    'piercing',
  ),
  slashing: profile(
    { core: '#ffffff', mid: '#fde2e4', edge: '#e11d48', dark: '#3b0c19', glowRgba: [255, 150, 170], shake: 0.65, decal: 'slashes' },
    'slashing',
  ),
  healing: profile({ core: '#ffffff', mid: '#fef08a', edge: '#34d399', dark: '#064e3b', glowRgba: [110, 245, 185], shake: 0, decal: 'bloom' }, 'healing'),
}

/** A point on the map, in feet. */
export interface FtPoint {
  x: number
  y: number
}

/**
 * What one cast draws: the spec's shape and types, where from and to, in feet.
 * `hits` are the targets a single, several or chain spell picked; an area
 * draws its template's geometry and needs none.
 */
export interface FxCast {
  shape: AnimationShape
  type: AnimationType
  types: readonly AnimationType[]
  sizeFeet?: number
  widthFeet?: number
  origin?: 'caster' | 'point'
  caster: FtPoint
  aim: FtPoint
  hits: readonly FtPoint[]
}

export const TAU = Math.PI * 2
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3)
export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1)))
export const easeInOutQuad = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo)
export const dist = (a: FtPoint, b: FtPoint): number => Math.hypot(b.x - a.x, b.y - a.y)

/** Half a 5e cone's angle: as wide at its end as it is long. */
export const CONE_HALF_ANGLE = Math.atan(0.5)

/** A repeatable pseudo-random number in [0, 1) for a lattice point. */
export function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return s - Math.floor(s)
}

/** Smooth value noise in [0, 1): the swirl the particles drift in. */
export function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  return lerp(lerp(hash2(ix, iy), hash2(ix + 1, iy), ux), lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), ux), uy)
}

/** A jagged bolt from one point to another, by midpoint displacement: `2^depth` segments. */
export function lightningPath(x1: number, y1: number, x2: number, y2: number, jitter = 18, depth = 4): FtPoint[] {
  let pts: FtPoint[] = [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ]
  let disp = jitter
  for (let d = 0; d < depth; d++) {
    const next: FtPoint[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const offset = (Math.random() - 0.5) * 2 * disp
      next.push({ x: (a.x + b.x) / 2 + (-(b.y - a.y) / len) * offset, y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * offset }, b)
    }
    pts = next
    disp *= 0.54
  }
  return pts
}

/** The direction from the caster to the aim, in radians; 0 where they meet. */
export const aimAngle = (caster: FtPoint, aim: FtPoint): number =>
  Math.hypot(aim.x - caster.x, aim.y - caster.y) < 0.01 ? 0 : Math.atan2(aim.y - caster.y, aim.x - caster.x)

/** Where an area is centred: on the caster for self, an emanation or a caster origin; else at the aim. */
export function shapeAnchor(cast: Pick<FxCast, 'shape' | 'origin' | 'caster' | 'aim'>): FtPoint {
  if (cast.shape === 'self' || cast.shape === 'emanation' || cast.origin === 'caster') return { ...cast.caster }
  return { ...cast.aim }
}

/** A wall's two ends: `sizeFeet` long, across the line from the caster to the aim, centred on the aim. */
export function wallEnds(cast: Pick<FxCast, 'sizeFeet' | 'caster' | 'aim'>): { a: FtPoint; b: FtPoint; angle: number; length: number } {
  const length = cast.sizeFeet || 60
  const angle = aimAngle(cast.caster, cast.aim) + Math.PI / 2
  const hx = Math.cos(angle) * (length / 2)
  const hy = Math.sin(angle) * (length / 2)
  return { a: { x: cast.aim.x - hx, y: cast.aim.y - hy }, b: { x: cast.aim.x + hx, y: cast.aim.y + hy }, angle, length }
}

/** A random point inside the cast's shape, its reach scaled by `progress`. */
export function pointInShape(cast: FxCast, progress = 1): FtPoint {
  const size = cast.sizeFeet || 20
  const anchor = shapeAnchor(cast)
  const angle = aimAngle(cast.caster, cast.aim)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const { caster } = cast
  switch (cast.shape) {
    case 'sphere':
    case 'cylinder':
    case 'emanation': {
      const r = Math.sqrt(Math.random()) * size * progress
      const a = Math.random() * TAU
      return { x: anchor.x + Math.cos(a) * r, y: anchor.y + Math.sin(a) * r }
    }
    case 'self': {
      const r = Math.sqrt(Math.random()) * 5.5
      const a = Math.random() * TAU
      return { x: caster.x + Math.cos(a) * r, y: caster.y + Math.sin(a) * r }
    }
    case 'cone': {
      const r = Math.sqrt(Math.random()) * size * progress
      const a = angle + rand(-CONE_HALF_ANGLE, CONE_HALF_ANGLE)
      return { x: caster.x + Math.cos(a) * r, y: caster.y + Math.sin(a) * r }
    }
    case 'line': {
      const along = Math.random() * size * progress
      const across = rand(-0.5, 0.5) * (cast.widthFeet || 5)
      return { x: caster.x + cos * along - sin * across, y: caster.y + sin * along + cos * across }
    }
    case 'cube': {
      const half = size / 2
      const cx = cast.origin === 'caster' ? caster.x + cos * half : anchor.x
      const cy = cast.origin === 'caster' ? caster.y + sin * half : anchor.y
      const lx = rand(-half, half) * progress
      const ly = rand(-half, half) * progress
      return { x: cx + cos * lx - sin * ly, y: cy + sin * lx + cos * ly }
    }
    case 'wall': {
      const wall = wallEnds(cast)
      const t = Math.random() * progress
      const perp = rand(-2.5, 2.5)
      return { x: lerp(wall.a.x, wall.b.x, t) - Math.sin(wall.angle) * perp, y: lerp(wall.a.y, wall.b.y, t) + Math.cos(wall.angle) * perp }
    }
    default:
      return { ...cast.aim }
  }
}

const RGB_CACHE = new Map<string, string>()
const HEX_NUM_CACHE = new Map<string, number>()

function hexRgb(hex: string): string {
  let cached = RGB_CACHE.get(hex)
  if (cached !== undefined) return cached
  const h = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  cached = `${r},${g},${b}`
  if (RGB_CACHE.size < 256) RGB_CACHE.set(hex, cached)
  return cached
}

/** `#rrggbb` as a 24-bit integer (`0xrrggbb`) for PixiJS `tint` and `Graphics` fills/strokes. */
export function hexNum(hex: string): number {
  let cached = HEX_NUM_CACHE.get(hex)
  if (cached !== undefined) return cached
  const h = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex
  cached = parseInt(h.slice(0, 6), 16) || 0xffffff
  if (HEX_NUM_CACHE.size < 256) HEX_NUM_CACHE.set(hex, cached)
  return cached
}

/** `[r, g, b]` as a 24-bit integer (`0xrrggbb`). */
export const rgbNum = (rgb: readonly [number, number, number]): number =>
  ((rgb[0] & 0xff) << 16) | ((rgb[1] & 0xff) << 8) | (rgb[2] & 0xff)

/** `#rrggbb` at an alpha, as `rgba()`. */
export function hexAlpha(hex: string, a: number): string {
  return `rgba(${hexRgb(hex)},${clamp(a, 0, 1).toFixed(3)})`
}

/** Cadence (60 Hz) at which projectile trails commit tail segments and roll trail sparks. */
export const TRAIL_STEP = 1 / 60

/**
 * Advances a projectile's trail at any frame rate: the leading tip moves every
 * frame for smooth motion on high-refresh monitors, while tail segments and
 * trail-spark emission stay on a 60 Hz cadence so 165 Hz neither shortens the
 * ribbon nor multiplies its particles.
 */
export function advanceTrail(
  trail: FtPoint[],
  at: FtPoint,
  dt: number,
  acc: number,
  maxPoints: number,
): { acc: number; steps: number } {
  if (trail.length === 0) {
    trail.push(at)
    return { acc: 0, steps: 1 }
  }
  let nextAcc = acc + dt
  let steps = 0
  while (nextAcc >= TRAIL_STEP) {
    nextAcc -= TRAIL_STEP
    steps++
    trail.push(at)
    if (trail.length > maxPoints) trail.shift()
  }
  if (steps === 0) {
    if (trail.length === 1) trail.push(at)
    else trail[trail.length - 1] = at
  }
  return { acc: nextAcc, steps }
}
