// Draws a spell's procedural effect (MYDND-339) directly through a native
// PixiJS `FxPainter` (pooled GPU `Sprite`s + `Graphics`, zero per-frame Canvas
// 2D or texture uploads). Coordinates are Atlas map world pixels (`ft * pxPerFt`)
// and line widths scale by `unitPx = pxPerFt / DESIGN_PX_PER_FT` so proportions
// match `spell-animations.html` at any grid size or viewport zoom.

import type { Decal, Light, Particle } from '../model/fxEngine'
import {
  TAU,
  aimAngle,
  clamp,
  easeInOutQuad,
  easeOutCubic,
  easeOutExpo,
  hash2,
  hexNum,
  rgbNum,
  shapeAnchor,
  wallEnds,
  type FtPoint,
  type Profile,
} from '../model/fxProfiles'
import type { StampKind } from './fxTextures'

/** The scale the original HTML was tuned at: line widths and sprite sizes scale from this. */
export const DESIGN_PX_PER_FT = 6.5

/** Z-ordered sprite batches on Atlas' Pixi stage (non-additive and additive split to avoid blend switches). */
export type FxLayer = 'decalNormal' | 'decalAdd' | 'light' | 'fxNormal' | 'fxAdd' | 'partNormal' | 'partAdd'

/** Minimal GPU drawing surface implemented by `pixiFx.ts` over Atlas' Pixi 8 stage (and faked in Node tests). */
export interface FxPainter {
  /** Atlas map pixels per foot. */
  pxPerFt: number
  /** `pxPerFt / DESIGN_PX_PER_FT`: scales design-space stroke widths and sprite sizes to world pixels. */
  unitPx: number
  /** Places one pre-baked GPU stamp sprite at world `(x, y)` with size `(w, h)`, 24-bit tint `color`, `alpha` and optional `rotation` (radians). */
  stamp(
    layer: FxLayer,
    kind: StampKind,
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    alpha: number,
    rotation?: number,
  ): void
  /** Strokes a circle on the active (`fx`) or decal (`decal`) Graphics batch. */
  strokeCircle(add: boolean, x: number, y: number, r: number, color: number, alpha: number, width: number, decal?: boolean): void
  /** Fills a circle on the active (`fx`) or decal (`decal`) Graphics batch. */
  fillCircle(add: boolean, x: number, y: number, r: number, color: number, alpha: number, decal?: boolean): void
  /** Strokes a circular arc on the active (`fx`) Graphics batch. */
  strokeArc(add: boolean, x: number, y: number, r: number, start: number, end: number, color: number, alpha: number, width: number): void
  /** Strokes a single segment with round caps on the active (`fx`) or decal (`decal`) Graphics batch. */
  strokeLine(
    add: boolean,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: number,
    alpha: number,
    width: number,
    decal?: boolean,
  ): void
  /** Strokes a flat `[x0, y0, x1, y1, ...]` polyline with round caps and joins. */
  strokePath(add: boolean, pts: readonly number[], color: number, alpha: number, width: number, close?: boolean, decal?: boolean): void
  /** Fills a flat `[x0, y0, ...]` polygon. */
  fillPoly(add: boolean, pts: readonly number[], color: number, alpha: number, decal?: boolean): void
}

/** What an effect draws each frame. */
export type Draw = (p: FxPainter) => void

/** Reusable scratch buffer for flat `[x0, y0, ...]` polylines to avoid per-frame allocations. */
const PATH_BUF: number[] = []

export function elementalRing(p: FxPainter, x: number, y: number, r: number, prof: Profile, alpha: number, rot = 0): void {
  const u = p.unitPx
  if (alpha <= 0.01 || r <= u) return
  p.strokeCircle(true, x, y, r, hexNum(prof.edge), alpha * 0.55, 5 * u)
  p.strokeCircle(true, x, y, r, hexNum(prof.core), alpha * 0.9, 1.8 * u)
  const ticks = prof.behavior === 'radiant' ? 12 : prof.behavior === 'force' ? 6 : 8
  const mid = hexNum(prof.mid)
  const tickW = 1.3 * u
  const r0 = r * 0.86
  const r1 = r * 1.06
  for (let i = 0; i < ticks; i++) {
    const a = rot + (i * TAU) / ticks
    const c = Math.cos(a)
    const s = Math.sin(a)
    p.strokeLine(true, x + c * r0, y + s * r0, x + c * r1, y + s * r1, mid, alpha * 0.75, tickW)
  }
}

/** The ring that flares round the caster as the spell starts. */
export function casterSigil(p: FxPainter, caster: FtPoint, prof: Profile, progress: number): void {
  if (progress <= 0 || progress >= 1) return
  elementalRing(p, caster.x * p.pxPerFt, caster.y * p.pxPerFt, (3.4 + progress * 2.2) * p.pxPerFt, prof, Math.sin(progress * Math.PI) * 0.85, progress * 3)
}

export function ribbonTrail(p: FxPainter, pts: readonly FtPoint[], prof: Profile, widthDesignPx: number): void {
  const n = pts.length
  if (n < 2) return
  const k = p.pxPerFt
  const u = p.unitPx
  const dark = hexNum(prof.dark)
  const edge = hexNum(prof.edge)
  const core = hexNum(prof.core)
  // Three continuous tapered bands (9 strokes instead of 3*(n-1)) keep Pixi 8
  // Graphics tessellation tiny even during 4-beam overlapping volleys.
  const bands = Math.min(3, n - 1)
  for (let b = 0; b < bands; b++) {
    const start = Math.floor((b * (n - 1)) / bands)
    const end = Math.floor(((b + 1) * (n - 1)) / bands)
    if (end <= start) continue
    const f = (b + 1) / bands
    const len = (end - start + 1) * 2
    PATH_BUF.length = len
    for (let i = start, o = 0; i <= end; i++, o += 2) {
      PATH_BUF[o] = pts[i].x * k
      PATH_BUF[o + 1] = pts[i].y * k
    }
    p.strokePath(false, PATH_BUF, dark, f * 0.45, widthDesignPx * f * 1.6 * u)
    p.strokePath(true, PATH_BUF, edge, f * 0.7, widthDesignPx * f * 1.4 * u)
    p.strokePath(true, PATH_BUF, core, f * 0.95, Math.max(1.5, widthDesignPx * f * 0.55) * u)
  }
  const head = pts[n - 1]
  const hx = head.x * k
  const hy = head.y * k
  const glowSz = 36 * u
  p.stamp('fxAdd', 'glow', hx, hy, glowSz, glowSz, hexNum(prof.mid), 0.95)
  p.stamp('fxAdd', 'glow', hx, hy, glowSz * 0.48, glowSz * 0.48, core, 0.95)
}

export function lightningPolyline(p: FxPainter, pts: readonly FtPoint[] | null, prof: Profile, alpha: number, thickness = 1): void {
  if (!pts || pts.length < 2 || alpha <= 0.01) return
  const k = p.pxPerFt
  const u = p.unitPx * thickness
  PATH_BUF.length = pts.length * 2
  for (let i = 0; i < pts.length; i++) {
    PATH_BUF[i * 2] = pts[i].x * k
    PATH_BUF[i * 2 + 1] = pts[i].y * k
  }
  p.strokePath(false, PATH_BUF, hexNum(prof.dark), alpha * 0.55, 9 * u)
  p.strokePath(true, PATH_BUF, hexNum(prof.edge), alpha * 0.65, 7 * u)
  p.strokePath(true, PATH_BUF, hexNum(prof.mid), alpha * 0.9, 3.2 * u)
  p.strokePath(true, PATH_BUF, hexNum(prof.core), alpha, 1.5 * u)
}

export function impactBurst(p: FxPainter, at: FtPoint, maxRadiusFt: number, prof: Profile, second: Profile | null, progress: number): void {
  if (progress <= 0 || progress >= 1) return
  const u = p.unitPx
  const x = at.x * p.pxPerFt
  const y = at.y * p.pxPerFt
  const r = Math.max(2 * u, maxRadiusFt * p.pxPerFt * easeOutExpo(progress))
  const fade = 1 - easeInOutQuad(progress)
  if (prof.behavior === 'necrotic') {
    p.fillCircle(false, x, y, r * 0.72, hexNum(prof.core), fade * 0.82)
    p.strokeCircle(true, x, y, r * 0.72, hexNum(prof.edge), fade * 0.95, 3 * u)
  } else {
    p.stamp('fxAdd', 'soft', x, y, r * 2, r * 2, hexNum(prof.mid), fade * 0.65)
    p.stamp('fxAdd', 'glow', x, y, r * 1.15, r * 1.15, hexNum(prof.core), fade * 0.92)
    p.strokeCircle(true, x, y, r * 0.96, hexNum((second ?? prof).core), fade * 0.85, Math.max(1.2, 4 * fade) * u)
  }
}

/** A round area's body: dark backing, layered additive glow, and the damage type's signature geometry. */
export function sphereBody(p: FxPainter, center: FtPoint, radiusFt: number, prof: Profile, second: Profile | null, progress: number, time: number): void {
  if (progress <= 0 || progress >= 1) return
  const u = p.unitPx
  const x = center.x * p.pxPerFt
  const y = center.y * p.pxPerFt
  const maxR = Math.max(6 * u, radiusFt * p.pxPerFt)
  const fade = progress < 0.12 ? progress / 0.12 : 1 - easeInOutQuad((progress - 0.12) / 0.88)
  const r = Math.max(4 * u, maxR * easeOutExpo(clamp(progress / 0.28, 0, 1)))
  const d = r * 2

  p.stamp('fxNormal', 'soft', x, y, d, d, hexNum(prof.dark), fade * (prof.behavior === 'necrotic' ? 0.84 : 0.38))

  if (prof.behavior === 'necrotic') {
    p.stamp('fxAdd', 'ringSoft', x, y, d, d, hexNum(prof.edge), fade * 0.82)
    p.stamp('fxAdd', 'soft', x, y, d * 0.75, d * 0.75, hexNum(prof.mid), fade * 0.42)
  } else {
    p.stamp('fxAdd', 'soft', x, y, d, d, hexNum(prof.edge), fade * 0.48)
    p.stamp('fxAdd', 'soft', x, y, d * 0.78, d * 0.78, hexNum(prof.mid), fade * 0.65)
    p.stamp('fxAdd', 'glow', x, y, d * 0.52, d * 0.52, hexNum(prof.core), fade * 0.88)
  }

  const core = hexNum(prof.core)
  const mid = hexNum(prof.mid)
  const edge = hexNum(prof.edge)
  switch (prof.behavior) {
    case 'thunder':
    case 'force':
      for (let k = 0; k < 3; k++) {
        const kp = clamp(progress * 1.9 - k * 0.18, 0, 1)
        if (kp <= 0 || kp >= 1) continue
        p.strokeCircle(true, x, y, maxR * easeOutCubic(kp), k === 0 ? core : mid, (1 - kp) * 0.95, (4.5 - k) * (1 - kp * 0.5) * u)
      }
      break
    case 'psychic':
      for (let k = 0; k < 4; k++) {
        const rr = r * (0.28 + k * 0.22)
        PATH_BUF.length = 48 * 2
        for (let s = 0; s < 48; s++) {
          const a = (s / 48) * TAU
          const wob = 1 + 0.08 * Math.sin(a * 6 + time * 9 + k * 2)
          PATH_BUF[s * 2] = x + Math.cos(a) * rr * wob
          PATH_BUF[s * 2 + 1] = y + Math.sin(a) * rr * wob
        }
        p.strokePath(true, PATH_BUF, k % 2 === 0 ? mid : edge, fade * 0.8, 2.2 * u, true)
      }
      break
    case 'radiant':
    case 'healing': {
      elementalRing(p, x, y, r * 0.92, prof, fade * 0.9, time * 1.1)
      const rays = prof.behavior === 'radiant' ? 12 : 8
      for (let i = 0; i < rays; i++) {
        const a = time * 0.8 + (i * TAU) / rays
        const c = Math.cos(a)
        const s = Math.sin(a)
        p.strokeLine(true, x + c * r * 0.15, y + s * r * 0.15, x + c * r * 1.05, y + s * r * 1.05, core, fade * 0.55, 2.5 * u)
      }
      break
    }
    case 'cold':
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 + 0.25
        p.strokeLine(true, x, y, x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95, core, fade * 0.85, 2 * u)
      }
      break
    case 'slashing':
      for (let i = 0; i < 4; i++) {
        const a = time * 14 + (i * TAU) / 4
        p.strokeArc(true, x, y, r * (0.45 + 0.15 * i), a, a + 1.25, core, fade * 0.95, 3.5 * u)
      }
      break
    default:
      p.strokeCircle(true, x, y, r * 0.98, core, fade * 0.85, Math.max(1.5, 4 * fade) * u)
  }
  if (second) elementalRing(p, x, y, r * 0.78, second, fade * 0.7, -time * 1.8)
}

/** The marks impacts leave on the ground, fading smoothly on the GPU. */
export function drawDecals(p: FxPainter, decals: readonly Decal[]): void {
  const k = p.pxPerFt
  const u = p.unitPx
  for (let i = 0; i < decals.length; i++) {
    const d = decals[i]
    const alpha = (1 - easeInOutQuad(d.age / d.duration)) * 0.55
    if (alpha <= 0.01) continue
    const prof = d.profile
    const { cast } = d
    const size = cast.sizeFeet || 12
    const anchor = shapeAnchor(cast)
    const ax = anchor.x * k
    const ay = anchor.y * k
    const r = size * k
    const ang = aimAngle(cast.caster, cast.aim)
    const dark = hexNum(prof.dark)

    if (cast.shape === 'line' || cast.shape === 'wall') {
      const ends =
        cast.shape === 'wall'
          ? wallEnds(cast)
          : { a: cast.caster, b: { x: cast.caster.x + Math.cos(ang) * (cast.sizeFeet || 60), y: cast.caster.y + Math.sin(ang) * (cast.sizeFeet || 60) } }
      const w = Math.max(6 * u, (cast.shape === 'line' ? cast.widthFeet || 5 : 5) * k)
      p.strokeLine(false, ends.a.x * k, ends.a.y * k, ends.b.x * k, ends.b.y * k, dark, alpha * (cast.shape === 'line' ? 0.9 : 1), w, true)
    } else if (cast.shape === 'cone') {
      p.stamp('decalNormal', 'coneGrad', cast.caster.x * k, cast.caster.y * k, r, r, dark, alpha * 0.7, ang)
    } else if (cast.shape === 'cube') {
      const half = ((cast.sizeFeet || 15) / 2) * k
      const cx = (cast.origin === 'caster' ? cast.caster.x + Math.cos(ang) * ((cast.sizeFeet || 15) / 2) : anchor.x) * k
      const cy = (cast.origin === 'caster' ? cast.caster.y + Math.sin(ang) * ((cast.sizeFeet || 15) / 2) : anchor.y) * k
      const c = Math.cos(ang)
      const s = Math.sin(ang)
      const hx = c * half
      const hy = s * half
      const px = -s * half
      const py = c * half
      p.fillPoly(false, [cx - hx - px, cy - hy - py, cx + hx - px, cy + hy - py, cx + hx + px, cy + hy + py, cx - hx + px, cy - hy + py], dark, alpha * 0.75, true)
    } else {
      const diam = Math.max(8 * u, r * 2)
      if (prof.decal === 'bloom' || prof.decal === 'sigil') {
        p.stamp('decalAdd', 'soft', ax, ay, diam, diam, hexNum(prof.mid), alpha * 0.5)
      } else if (prof.decal === 'acid') {
        p.stamp('decalNormal', 'soft', ax, ay, diam, diam, hexNum(prof.edge), alpha * 0.7)
        p.stamp('decalNormal', 'soft', ax, ay, diam * 0.85, diam * 0.85, dark, alpha * 0.45)
      } else if (prof.decal === 'frost') {
        p.stamp('decalNormal', 'soft', ax, ay, diam, diam, hexNum(prof.mid), alpha * 0.48)
      } else {
        p.stamp('decalNormal', 'soft', ax, ay, diam, diam, dark, alpha * 0.9)
      }
      if (prof.decal === 'crater' || prof.decal === 'frost' || prof.decal === 'wither') {
        const crackColor = prof.decal === 'frost' ? hexNum(prof.core) : dark
        const crackAlpha = clamp(alpha * 1.1, 0, 1)
        const crackW = 1.4 * u
        for (let c = 0; c < 7; c++) {
          const a = (c * TAU) / 7 + hash2(c, d.seed) * 0.5
          const mx = ax + Math.cos(a) * r * 0.48
          const my = ay + Math.sin(a) * r * 0.48
          const ex = ax + Math.cos(a + 0.18) * r * 0.85
          const ey = ay + Math.sin(a + 0.18) * r * 0.85
          p.strokePath(false, [ax, ay, mx, my, ex, ey], crackColor, crackAlpha, crackW, false, true)
        }
      }
    }
  }
}

/** The dynamic light impacts throw on the map — one additive soft GPU sprite per light. */
export function drawLights(p: FxPainter, lights: readonly Light[]): void {
  const k = p.pxPerFt
  const u = p.unitPx
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i]
    const a = l.intensity * (1 - easeInOutQuad(l.age / l.duration)) * 0.26
    if (a <= 0.005) continue
    const r = Math.max(8 * u, l.radiusFt * k)
    p.stamp('light', 'soft', l.x * k, l.y * k, r * 2, r * 2, rgbNum(l.rgb), clamp(a, 0, 1))
  }
}

/** Every particle draws as a single pooled GPU sprite in either `partNormal` or `partAdd`. */
export function drawParticles(p: FxPainter, particles: readonly Particle[]): void {
  const k = p.pxPerFt
  const u = p.unitPx
  const sizeScale = k / 6
  for (let i = 0; i < particles.length; i++) {
    const pt = particles[i]
    const t = pt.age / pt.life
    const alpha = clamp(pt.alpha * (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88), 0, 1)
    if (alpha <= 0.01) continue
    const x = pt.x * k
    const y = pt.y * k
    const sz = Math.max(1.2 * u, pt.size * sizeScale)
    const layer: FxLayer = pt.additive ? 'partAdd' : 'partNormal'
    const color = hexNum(pt.color)

    switch (pt.kind) {
      case 'glow':
      case 'bokeh':
      case 'wisp':
      case 'spore': {
        const d = sz * 3.4
        p.stamp(layer, 'glow', x, y, d, d, color, alpha)
        break
      }
      case 'mist':
      case 'smoke':
      case 'void': {
        const d = sz * 3.2
        p.stamp(layer, 'soft', x, y, d, d, color, alpha)
        break
      }
      case 'spark': {
        const spd = Math.hypot(pt.vx, pt.vy)
        const len = Math.max(4 * u, Math.min(18, spd * 0.25) * u)
        const thick = Math.max(3 * u, sz * 1.45)
        const rot = spd > 0.1 ? Math.atan2(pt.vy, pt.vx) : 0
        p.stamp(layer, 'spark', x, y, len, thick, color, alpha, rot)
        break
      }
      case 'crystal':
        p.stamp(layer, 'crystal', x, y, sz * 3.2, sz * 1.4, color, alpha, pt.rot ?? 0)
        break
      case 'bubble':
        p.stamp(layer, 'bubble', x, y, sz * 2.2, sz * 2.2, color, alpha)
        break
      case 'droplet':
        p.stamp(layer, 'droplet', x, y, sz * 2.8, sz * 1.4, color, alpha, Math.atan2(pt.vy, pt.vx))
        break
      case 'star':
        p.stamp(layer, 'star', x, y, sz * 3.2, sz * 3.2, hexNum(pt.core ?? '#ffffff'), alpha, pt.rot ?? 0)
        break
      case 'hex':
        p.stamp(layer, 'hex', x, y, sz * 2.1, sz * 2.1, color, alpha, pt.rot ?? 0)
        break
      case 'ring':
        p.stamp(layer, 'ring', x, y, sz * 2.1, sz * 2.1, color, alpha)
        break
      case 'rock':
        p.stamp(layer, 'rock', x, y, sz * 2.1, sz * 2.1, color, alpha, pt.rot ?? 0)
        break
      case 'needle':
        p.stamp(layer, 'needle', x, y, sz * 3.6, sz * 1.1, color, alpha, pt.rot ?? 0)
        break
      case 'crescent':
        p.stamp(layer, 'crescent', x, y, sz * 2.2, sz * 2.2, hexNum(pt.edge ?? pt.color), alpha, pt.rot ?? 0)
        break
    }
  }
}
