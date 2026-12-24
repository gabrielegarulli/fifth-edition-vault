// The area shapes of a spell's procedural effect (MYDND-339): sphere,
// cylinder, cone, line, cube, emanation and wall, from `spell-animations.html`'s
// `castSpell`. `fxCast.ts` sets up the cast and hands an area here.

import type { Engine, Effect } from '../model/fxEngine'
import {
  CONE_HALF_ANGLE,
  TAU,
  advanceTrail,
  clamp,
  dist,
  easeInOutQuad,
  easeOutCubic,
  easeOutExpo,
  hash2,
  hexNum,
  lerp,
  lightningPath,
  pointInShape,
  rand,
  wallEnds,
  type FtPoint,
  type FxCast,
  type Profile,
} from '../model/fxProfiles'
import { DESIGN_PX_PER_FT, casterSigil, elementalRing, lightningPolyline, ribbonTrail, sphereBody, type Draw } from './fxDraw'

type Fx = Effect<Draw>

/** What `castSpell` worked out for the cast, shared by every shape. */
export interface Setup {
  engine: Engine<Draw>
  cast: FxCast
  prof: Profile
  second: Profile | null
  /** Where the area is centred, in feet. */
  anchor: FtPoint
  /** From the caster to the aim, in radians. */
  angle: number
  size: number
  usesLightning: boolean
  lightningProf: Profile
  emit: (at: FtPoint, count: number, spreadFt?: number, speedScale?: number, dirAngle?: number | null, dirSpread?: number) => void
  push: (fx: Fx) => void
}

/** Starts the effect for an area shape; anything else is not an area and draws nothing here. */
export function areaEffect({ engine, cast, prof, second, anchor, angle, size, usesLightning, lightningProf, emit, push }: Setup): void {
  const primary = cast.type
  const { caster, aim } = cast
  switch (cast.shape) {
    case 'sphere': {
      // A bead streaks from the caster, pinches, and detonates.
      const streak = cast.origin !== 'caster' && dist(caster, anchor) > 6 && primary !== 'healing'
      const travel = streak ? clamp(dist(caster, anchor) / 140, 0.16, 0.34) : 0
      const compress = streak ? 0.07 : 0.08
      const boomAt = 0.1 + travel + compress
      const trail: FtPoint[] = []
      let trailAcc = 0
      let arcs: FtPoint[][] = []
      let arcTimer = 0
      let emitAcc = 0
      let boomed = false
      const fx = {
        age: 0,
        duration: boomAt + 1.35,
        update(dt, eng) {
          const t = fx.age - 0.1
          if (t < 0) return true
          if (streak && t < travel) {
            const u = easeInOutQuad(t / travel)
            const at = { x: lerp(caster.x, anchor.x, u), y: lerp(caster.y, anchor.y, u) }
            const stepped = advanceTrail(trail, at, dt, trailAcc, 16)
            trailAcc = stepped.acc
            for (let s = 0; s < stepped.steps; s++) if (Math.random() < 0.7) emit(at, 2, 1.5, 0.35)
            return true
          }
          if (fx.age < boomAt) return true
          if (!boomed) {
            boomed = true
            emit(anchor, clamp(Math.round(size * 3.2), 45, 150), size * 0.65, clamp(size / 18, 0.7, 2.2))
            eng.addLight(anchor.x, anchor.y, size * 1.9, prof.glowRgba, 1.1, 0.95)
            eng.addDecal(primary, cast)
          }
          const post = fx.age - boomAt
          emitAcc += dt
          if (post < 0.65 && emitAcc > 0.055) {
            emitAcc = 0
            emit(pointInShape({ ...cast, aim: anchor }, 0.92), 7, size * 0.25, 0.55)
          }
          if (usesLightning) {
            arcTimer -= dt
            if (arcTimer <= 0 && post < 0.75) {
              arcs = Array.from({ length: 5 }, () => {
                const a = Math.random() * TAU
                return lightningPath(anchor.x, anchor.y, anchor.x + Math.cos(a) * size, anchor.y + Math.sin(a) * size, size * 0.16, 4)
              })
              arcTimer = 0.055
            }
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.28, 0, 1))
          const t = fx.age - 0.1
          if (streak && t >= 0 && t < travel && trail.length > 1) ribbonTrail(p, trail, prof, 5.5)
          if (fx.age >= 0.1 + travel && fx.age < boomAt) {
            // The pinch before it goes off.
            const u = (fx.age - (0.1 + travel)) / compress
            elementalRing(p, anchor.x * p.pxPerFt, anchor.y * p.pxPerFt, lerp(size * 0.45, 2.5, easeOutCubic(u)) * p.pxPerFt, prof, 0.95, u * 4)
          }
          if (boomed) {
            const pr = clamp((fx.age - boomAt) / 1.25, 0, 1)
            sphereBody(p, anchor, size, prof, second, pr, engine.time)
            if (arcs.length > 0 && pr < 0.65) for (const arc of arcs) lightningPolyline(p, arc, lightningProf, (1 - pr / 0.65) * 0.9, 0.85)
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'cylinder': {
      // A column of light drops from the sky onto the area.
      let struck = false
      let emitAcc = 0
      const fx = {
        age: 0,
        duration: 1.65,
        update(dt, eng) {
          if (fx.age >= 0.16 && !struck) {
            struck = true
            emit(anchor, clamp(Math.round(size * 3), 32, 120), size * 0.75, clamp(size / 20, 0.65, 1.8))
            eng.addLight(anchor.x, anchor.y, size * 1.8, prof.glowRgba, 1.05, 1.15)
            eng.addDecal(primary, cast)
          }
          emitAcc += dt
          if (struck && fx.age < 1.15 && emitAcc > 0.05) {
            emitAcc = 0
            emit(pointInShape({ ...cast, aim: anchor }, 0.95), 6, size * 0.2, 0.5, Math.PI / 2, 0.6)
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.3, 0, 1))
          const ax = anchor.x * p.pxPerFt
          const ay = anchor.y * p.pxPerFt
          const r = size * p.pxPerFt
          const u = p.unitPx
          if (fx.age < 0.16) {
            const t = fx.age / 0.16
            elementalRing(p, ax, ay, r * lerp(1.15, 1, t), prof, t, t * 2)
            return
          }
          const pr = clamp((fx.age - 0.16) / (fx.duration - 0.16), 0, 1)
          const fade = pr < 0.12 ? pr / 0.12 : 1 - easeInOutQuad((pr - 0.12) / 0.88)
          const colH = Math.max(150 * u, r * 2.2)
          p.stamp('fxNormal', 'linearV', ax, ay + r * 0.35, r * 2, colH + r * 0.35, hexNum(prof.dark), fade * 0.45)
          const drop = easeOutExpo(Math.min(1, pr * 4.5))
          const beamH = colH * drop
          p.stamp('fxAdd', 'linearH', ax, ay - beamH / 2, r * 2, beamH, hexNum(prof.edge), fade * 0.52)
          p.stamp('fxAdd', 'linearH', ax, ay - beamH / 2, r * 0.9, beamH, hexNum(prof.core), fade * 0.62)
          // Streaks falling inside it.
          for (let s = 0; s < 10; s++) {
            const sx = (hash2(s, 9) - 0.5) * 1.75 * r
            const sy = ay - colH * (1 - ((fx.age * 3.2 + hash2(s, 3)) % 1))
            const color = hexNum((second && s % 3 === 0 ? second : prof).core)
            p.strokeLine(true, ax + sx, sy - 26 * u, ax + sx, sy, color, fade * 0.75, (s % 3 === 0 ? 2.5 : 1.5) * u)
          }
          sphereBody(p, anchor, size, prof, second, pr, fx.age)
        },
      } as Fx
      push(fx)
      return
    }

    case 'cone': {
      let hitDone = false
      let emitAcc = 0
      let arcs: FtPoint[][] = []
      let arcTimer = 0
      const fx = {
        age: 0,
        duration: 1.35,
        update(dt, eng) {
          const front = easeOutCubic(clamp((fx.age - 0.08) / 0.34, 0, 1))
          if (front > 0.55 && !hitDone) {
            hitDone = true
            eng.addLight(caster.x + Math.cos(angle) * size * 0.5, caster.y + Math.sin(angle) * size * 0.5, size * 1.25, prof.glowRgba, 0.95, 0.85)
            eng.addDecal(primary, cast)
          }
          emitAcc += dt
          if (fx.age > 0.08 && fx.age < 0.85 && emitAcc > 0.032) {
            emitAcc = 0
            const n = clamp(Math.round(size / 4), 5, 16)
            for (let k = 0; k < n; k++) emit(pointInShape(cast, Math.max(0.25, front)), 2, 2.5, 0.85, angle, CONE_HALF_ANGLE * 1.4)
          }
          if (usesLightning) {
            arcTimer -= dt
            if (arcTimer <= 0 && fx.age < 0.75) {
              arcs = Array.from({ length: 4 }, () => {
                const a = angle + rand(-CONE_HALF_ANGLE, CONE_HALF_ANGLE)
                return lightningPath(caster.x, caster.y, caster.x + Math.cos(a) * size * front, caster.y + Math.sin(a) * size * front, 4.5, 4)
              })
              arcTimer = 0.05
            }
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.28, 0, 1))
          const pr = clamp((fx.age - 0.08) / (fx.duration - 0.08), 0, 1)
          if (pr <= 0) return
          const front = easeOutCubic(clamp(pr / 0.3, 0, 1))
          const fade = pr < 0.15 ? pr / 0.15 : 1 - easeInOutQuad((pr - 0.15) / 0.85)
          const cx = caster.x * p.pxPerFt
          const cy = caster.y * p.pxPerFt
          const u = p.unitPx
          const r = Math.max(4 * u, size * p.pxPerFt * front)
          p.stamp('fxNormal', 'coneGrad', cx, cy, r, r, hexNum(prof.dark), fade * 0.42, angle)
          p.stamp('fxAdd', 'coneGrad', cx, cy, r, r, hexNum(prof.edge), fade * 0.55, angle)
          p.stamp('fxAdd', 'coneGrad', cx, cy, r * 0.78, r * 0.78, hexNum(prof.mid), fade * 0.65, angle)
          p.stamp('fxAdd', 'coneGrad', cx, cy, r * 0.42, r * 0.42, hexNum(prof.core), fade * 0.85, angle)
          // Pressure arcs sweeping out.
          for (let w = 0; w < 3; w++) {
            const wp = pr * 1.8 - w * 0.22
            if (wp <= 0 || wp >= 1) continue
            const arcR = Math.max(2 * u, size * p.pxPerFt * easeOutCubic(wp))
            const color = hexNum((second && w === 1 ? second : prof).core)
            p.strokeArc(true, cx, cy, arcR, angle - CONE_HALF_ANGLE, angle + CONE_HALF_ANGLE, color, (1 - wp) * 0.85, (3.5 - w) * (1 - wp * 0.5) * u)
          }
          for (const arc of arcs) lightningPolyline(p, arc, lightningProf, fade * 0.9, 0.85)
        },
      } as Fx
      push(fx)
      return
    }

    case 'line': {
      const widthFt = cast.widthFeet || 5
      const end = { x: caster.x + Math.cos(angle) * size, y: caster.y + Math.sin(angle) * size }
      let hitDone = false
      let emitAcc = 0
      let bolts: FtPoint[][] = []
      let boltTimer = 0
      const fx = {
        age: 0,
        duration: 1.15,
        update(dt, eng) {
          const front = easeOutExpo(clamp((fx.age - 0.08) / 0.22, 0, 1))
          if (front > 0.6 && !hitDone) {
            hitDone = true
            eng.addLight((caster.x + end.x) / 2, (caster.y + end.y) / 2, size * 0.75, prof.glowRgba, 1, 0.7)
            eng.addDecal(primary, cast)
          }
          boltTimer -= dt
          if (boltTimer <= 0 && fx.age < 0.72) {
            const tip = { x: lerp(caster.x, end.x, front), y: lerp(caster.y, end.y, front) }
            const k = primary === 'lightning' ? 1 : 0
            bolts = [
              lightningPath(caster.x, caster.y, tip.x, tip.y, widthFt * (k ? 0.85 : 0.35), 5),
              lightningPath(caster.x, caster.y, tip.x, tip.y, widthFt * (k ? 0.6 : 0.22), 4),
            ]
            boltTimer = 0.045
          }
          emitAcc += dt
          if (fx.age > 0.08 && fx.age < 0.7 && emitAcc > 0.03) {
            emitAcc = 0
            for (let k = 0; k < 10; k++) emit(pointInShape(cast, Math.max(0.2, front)), 2, 1.8, 0.7, angle, 0.8)
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.25, 0, 1))
          const pr = clamp((fx.age - 0.08) / (fx.duration - 0.08), 0, 1)
          if (pr <= 0) return
          const front = easeOutExpo(clamp(pr / 0.22, 0, 1))
          const fade = 1 - easeInOutQuad(clamp((pr - 0.15) / 0.85, 0, 1))
          const k = p.pxPerFt
          const u = p.unitPx
          const ax = caster.x * k
          const ay = caster.y * k
          const bx = lerp(caster.x, end.x, front) * k
          const by = lerp(caster.y, end.y, front) * k
          const wPx = Math.max(6 * u, widthFt * k)
          p.strokeLine(false, ax, ay, bx, by, hexNum(prof.dark), fade * 0.5, wPx * 1.35)
          p.strokeLine(true, ax, ay, bx, by, hexNum(prof.edge), fade * 0.55, wPx * (1.25 - pr * 0.35))
          p.strokeLine(true, ax, ay, bx, by, hexNum(prof.mid), fade * 0.8, wPx * 0.55)
          p.strokeLine(true, ax, ay, bx, by, hexNum(prof.core), fade * 0.95, Math.max(2 * u, wPx * 0.22))
          if (usesLightning || primary === 'force') {
            bolts.forEach((b, i) => lightningPolyline(p, b, i === 1 && second ? second : prof, fade, i === 0 ? 1.15 : 0.7))
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'cube': {
      const half = size / 2
      const fromCaster = cast.origin === 'caster'
      const centre = fromCaster ? { x: caster.x + Math.cos(angle) * half, y: caster.y + Math.sin(angle) * half } : anchor
      let hitDone = false
      let emitAcc = 0
      const fx = {
        age: 0,
        duration: 1.35,
        update(dt, eng) {
          if (fx.age >= 0.12 && !hitDone) {
            hitDone = true
            emit(centre, clamp(Math.round(size * 3.2), 36, 110), size * 0.55, 1.15, fromCaster ? angle : null, fromCaster ? 1.4 : TAU)
            eng.addLight(centre.x, centre.y, size * 1.5, prof.glowRgba, 1, 0.85)
            eng.addDecal(primary, cast)
          }
          emitAcc += dt
          if (hitDone && fx.age < 0.85 && emitAcc > 0.05) {
            emitAcc = 0
            emit(pointInShape(cast, 0.95), 6, size * 0.18, 0.65)
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.28, 0, 1))
          const pr = clamp((fx.age - 0.12) / (fx.duration - 0.12), 0, 1)
          if (pr <= 0) return
          const fade = 1 - easeInOutQuad(clamp((pr - 0.15) / 0.85, 0, 1))
          const cx = centre.x * p.pxPerFt
          const cy = centre.y * p.pxPerFt
          const u = p.unitPx
          const side = size * p.pxPerFt * easeOutExpo(clamp(pr / 0.25, 0, 1))
          const hs = side / 2
          const c = Math.cos(angle)
          const s = Math.sin(angle)
          const hx = c * hs
          const hy = s * hs
          const px = -s * hs
          const py = c * hs
          const quad = [cx - hx - px, cy - hy - py, cx + hx - px, cy + hy - py, cx + hx + px, cy + hy + py, cx - hx + px, cy - hy + py]
          p.fillPoly(false, quad, hexNum(prof.dark), fade * 0.42)
          p.fillPoly(true, quad, hexNum(prof.edge), fade * 0.24)
          p.stamp('fxAdd', 'soft', cx, cy, side * 1.15, side * 1.15, hexNum(prof.mid), fade * 0.5)
          p.stamp('fxAdd', 'glow', cx, cy, side * 0.7, side * 0.7, hexNum(prof.core), fade * 0.65)
          p.strokePath(true, quad, hexNum(prof.core), fade * 0.95, 3 * u, true)
          if (fromCaster) {
            // Blast bars pushing away from the caster, Thunderwave's.
            const barHalf = side * 0.48
            for (let b = 0; b < 3; b++) {
              const bp = clamp(pr * 2.2 - b * 0.22, 0, 1)
              if (bp <= 0 || bp >= 1) continue
              const bx = lerp(-hs, hs, easeOutCubic(bp))
              const mx = cx + c * bx
              const my = cy + s * bx
              const color = hexNum((second && b === 1 ? second : prof).core)
              p.strokeLine(true, mx - s * barHalf, my + c * barHalf, mx + s * barHalf, my - c * barHalf, color, (1 - bp) * 0.9, (4 - b) * u)
            }
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'emanation': {
      let hitDone = false
      let emitAcc = 0
      const fx = {
        age: 0,
        duration: 2.35,
        update(dt, eng) {
          if (fx.age >= 0.14 && !hitDone) {
            hitDone = true
            emit(caster, clamp(Math.round(size * 2.5), 32, 95), size * 0.8, 0.95)
            eng.addLight(caster.x, caster.y, size * 1.5, prof.glowRgba, 0.9, 1.8)
            eng.addDecal(primary, cast)
          }
          emitAcc += dt
          if (hitDone && fx.age < 1.8 && emitAcc > 0.055) {
            emitAcc = 0
            const a = fx.age * 3.8 + rand(0, TAU)
            const r = size * rand(0.55, 0.98)
            emit({ x: caster.x + Math.cos(a) * r, y: caster.y + Math.sin(a) * r }, 4, 2.5, 0.45)
          }
          return fx.age < fx.duration
        },
        draw(p) {
          const pr = fx.age / fx.duration
          const fade = pr < 0.1 ? pr / 0.1 : 1 - easeInOutQuad(clamp((pr - 0.65) / 0.35, 0, 1))
          const cx = caster.x * p.pxPerFt
          const cy = caster.y * p.pxPerFt
          const u = p.unitPx
          const r = size * p.pxPerFt * easeOutExpo(clamp(pr / 0.16, 0, 1))
          p.stamp('fxNormal', 'ringSoft', cx, cy, r * 2, r * 2, hexNum(prof.dark), fade * 0.34)
          elementalRing(p, cx, cy, r, prof, fade, fx.age * 1.4)
          elementalRing(p, cx, cy, r * 0.64, second ?? prof, fade * 0.65, -fx.age * 2.1)
          // Motes orbiting, each with a comet tail.
          const moteSz = 32 * u
          for (let k = 0; k < 6; k++) {
            const oa = fx.age * 2.8 + (k * TAU) / 6
            const or = r * (0.76 + 0.14 * Math.sin(fx.age * 4 + k))
            const own = second && k % 2 === 1 ? second : prof
            p.stamp('fxAdd', 'glow', cx + Math.cos(oa) * or, cy + Math.sin(oa) * or, moteSz, moteSz, hexNum(own.mid), fade * 0.9)
            p.strokeArc(true, cx, cy, or, oa - 0.55, oa, hexNum(own.core), fade * 0.75, 2.5 * u)
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'wall': {
      const wall = wallEnds(cast)
      let hitDone = false
      let emitAcc = 0
      const fx = {
        age: 0,
        duration: 2.35,
        update(dt, eng) {
          const erect = easeOutCubic(clamp((fx.age - 0.1) / 0.45, 0, 1))
          if (erect > 0.6 && !hitDone) {
            hitDone = true
            eng.addLight(aim.x, aim.y, Math.min(45, wall.length * 0.75), prof.glowRgba, 0.95, 1.8)
            eng.addDecal(primary, cast)
          }
          emitAcc += dt
          if (fx.age > 0.1 && fx.age < 1.8 && emitAcc > 0.04) {
            emitAcc = 0
            const segs = clamp(Math.round(wall.length / 10), 4, 12)
            for (let s = 0; s < segs; s++) {
              const t = Math.random() * erect
              emit({ x: lerp(wall.a.x, wall.b.x, t), y: lerp(wall.a.y, wall.b.y, t) }, 2, 2.2, 0.55)
            }
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.3, 0, 1))
          const pr = clamp((fx.age - 0.1) / (fx.duration - 0.1), 0, 1)
          if (pr <= 0) return
          const erect = easeOutCubic(clamp(pr / 0.22, 0, 1))
          const fade = pr < 0.72 ? 1 : 1 - (pr - 0.72) / 0.28
          const k = p.pxPerFt
          const u = p.unitPx
          const ax = wall.a.x * k
          const ay = wall.a.y * k
          const bx = lerp(wall.a.x, wall.b.x, erect) * k
          const by = lerp(wall.a.y, wall.b.y, erect) * k
          const height = clamp(24 + DESIGN_PX_PER_FT * 4.5, 28, 52) * u * easeOutCubic(clamp(pr / 0.18, 0, 1))
          p.strokeLine(false, ax, ay, bx, by, hexNum(prof.dark), fade * 0.65, Math.max(8 * u, 5 * k))
          // The curtain rising off the baseline.
          p.fillPoly(true, [ax, ay, bx, by, bx, by - height, ax, ay - height], hexNum(prof.edge), fade * 0.36)
          p.fillPoly(true, [ax, ay, bx, by, bx, by - height * 0.45, ax, ay - height * 0.45], hexNum(prof.mid), fade * 0.48)
          const panels = Math.max(4, Math.round(wall.length / 8))
          const core = hexNum(prof.core)
          const mid = hexNum(prof.mid)
          for (let i = 0; i <= panels; i++) {
            // Of the wall as raised so far: `bx`, `by` already grow with `erect`.
            const frac = i / panels
            const px = lerp(ax, bx, frac)
            const py = lerp(ay, by, frac)
            if (primary === 'slashing' || primary === 'piercing') {
              const spin = fx.age * 11 + i * 1.1
              p.strokeArc(true, px, py - height * 0.42, 10 * u, spin, spin + Math.PI * 1.1, core, fade * 0.9, 2.2 * u)
            } else if (primary === 'cold') {
              const h = height * (0.75 + 0.35 * hash2(i, 4))
              const tri = [px - 7 * u, py, px, py - h, px + 7 * u, py]
              p.fillPoly(true, tri, mid, fade * 0.55)
              p.strokePath(true, tri, core, fade * 0.85, 1.4 * u, true)
            } else {
              const h = height * (0.55 + 0.45 * Math.sin(fx.age * 12 + i * 1.7))
              const color = hexNum((second && i % 3 === 0 ? second : prof).core)
              p.strokeLine(true, px, py, px + Math.sin(fx.age * 8 + i) * 4 * u, py - h, color, fade * 0.65, 3 * u)
            }
          }
          p.strokeLine(true, ax, ay, bx, by, core, fade * 0.95, Math.max(2.5 * u, 1.2 * k))
        },
      } as Fx
      push(fx)
      return
    }
  }
}
