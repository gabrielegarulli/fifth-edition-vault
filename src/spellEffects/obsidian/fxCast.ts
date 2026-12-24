// The choreography of a spell's procedural effect (MYDND-339): `castSpell`
// from `spell-animations.html`, one effect per `SpellAnimation` shape, ported
// with its timings. Each effect moves the engine's particles in `update` and
// draws its own body in `draw`. Left out: screen shake and token recoil (the
// map is Atlas'), and the original's target picking (a cast has its picks).

import { Engine, type Effect } from '../model/fxEngine'
import {
  PROFILES,
  TAU,
  advanceTrail,
  aimAngle,
  clamp,
  dist,
  easeInOutQuad,
  hexNum,
  lightningPath,
  rand,
  shapeAnchor,
  type FtPoint,
  type FxCast,
} from '../model/fxProfiles'
import { areaEffect, type Setup } from './fxAreas'
import { casterSigil, elementalRing, impactBurst, lightningPolyline, ribbonTrail, type Draw } from './fxDraw'

export type FxEngine = Engine<Draw>
type Fx = Effect<Draw>

/** A point along the quadratic curve from `a` through control `c` to `b`. */
const bezier = (a: FtPoint, c: FtPoint, b: FtPoint, u: number): FtPoint => {
  const omt = 1 - u
  return { x: omt * omt * a.x + 2 * omt * u * c.x + u * u * b.x, y: omt * omt * a.y + 2 * omt * u * c.y + u * u * b.y }
}

/** Starts `cast` on `engine`: the caster's flare, then its shape's effect. */
export function castSpell(engine: FxEngine, cast: FxCast): void {
  const primary = cast.type
  const secondType = cast.types[1] && cast.types[1] !== primary ? cast.types[1] : null
  const prof = PROFILES[primary]
  const second = secondType ? PROFILES[secondType] : null
  const { caster, aim } = cast
  const anchor = shapeAnchor(cast)
  const angle = aimAngle(caster, aim)
  const size = cast.sizeFeet || 20
  const usesLightning = primary === 'lightning' || secondType === 'lightning'
  const lightningProf = primary === 'lightning' ? prof : (second ?? prof)
  const emit = (at: FtPoint, count: number, spreadFt = 8, speedScale = 1, dirAngle: number | null = null, dirSpread = TAU): void =>
    engine.composite(cast, at, count, spreadFt, speedScale, dirAngle, dirSpread)
  const push = (fx: Fx): void => void engine.effects.push(fx)
  const setup: Setup = { engine, cast, prof, second, anchor, angle, size, usesLightning, lightningProf, emit, push }

  // Every spell opens with a flare at the caster.
  engine.addLight(caster.x, caster.y, 12, prof.glowRgba, 0.55, 0.35)
  engine.burst(caster.x, caster.y, primary, 10, 3.5, 0.45)

  switch (cast.shape) {
    case 'single': {
      const dest = cast.hits[0] ?? aim
      const travel = clamp(dist(caster, dest) / 115, 0.16, 0.42)
      const ctrl = { x: (caster.x + dest.x) / 2 + rand(-6, 6), y: (caster.y + dest.y) / 2 + rand(-6, 6) }
      const trail: FtPoint[] = []
      let trailAcc = 0
      let bolt: FtPoint[] | null = null
      let boltTimer = 0
      let hit = false
      const fx = {
        age: 0,
        duration: 0.14 + travel + 0.65,
        update(dt, eng) {
          const t = fx.age - 0.12
          if (t < 0) return true
          if (t < travel) {
            const at = bezier(caster, ctrl, dest, easeInOutQuad(t / travel))
            const stepped = advanceTrail(trail, at, dt, trailAcc, 22)
            trailAcc = stepped.acc
            for (let s = 0; s < stepped.steps; s++) if (Math.random() < 0.75) emit(at, 2, 1.5, 0.35)
            if (primary === 'lightning') {
              boltTimer -= dt
              if (boltTimer <= 0) {
                bolt = lightningPath(caster.x, caster.y, at.x, at.y, 4.5, 4)
                boltTimer = 0.04
              }
            }
          } else if (!hit) {
            hit = true
            emit(dest, 34, 5, 1)
            eng.addLight(dest.x, dest.y, 18, prof.glowRgba, 0.95, 0.55)
            eng.addDecal(primary, { ...cast, shape: 'single', sizeFeet: 7, aim: dest })
          }
          return fx.age < fx.duration
        },
        draw(p) {
          const age = fx.age
          casterSigil(p, caster, prof, clamp(age / 0.25, 0, 1))
          const t = age - 0.12
          if (t >= 0 && t < travel && trail.length > 1) {
            if (primary === 'lightning' && bolt) lightningPolyline(p, bolt, prof, 1)
            else ribbonTrail(p, trail, prof, 5.5)
          }
          if (hit) impactBurst(p, dest, 10, prof, second, clamp((age - (0.12 + travel)) / 0.55, 0, 1))
        },
      } as Fx
      push(fx)
      return
    }

    case 'several': {
      const bolts = cast.hits.map((tok, i) => {
        const spread = (i - (cast.hits.length - 1) / 2) * 9
        const side = Math.atan2(tok.y - caster.y, tok.x - caster.x) + Math.PI / 2
        return {
          tok,
          delay: 0.1 + i * 0.085,
          travel: clamp(dist(caster, tok) / 110, 0.22, 0.44),
          ctrl: { x: (caster.x + tok.x) / 2 + Math.cos(side) * spread, y: (caster.y + tok.y) / 2 + Math.sin(side) * spread },
          trail: [] as FtPoint[],
          trailAcc: 0,
          hit: false,
          hitAge: 0,
        }
      })
      const fx = {
        age: 0,
        duration: Math.max(0.6, ...bolts.map(b => b.delay + b.travel)) + 0.65,
        update(dt, eng) {
          for (const b of bolts) {
            const local = fx.age - b.delay
            if (local < 0) continue
            if (local < b.travel) {
              const at = bezier(caster, b.ctrl, b.tok, easeInOutQuad(local / b.travel))
              const stepped = advanceTrail(b.trail, at, dt, b.trailAcc, 18)
              b.trailAcc = stepped.acc
              for (let s = 0; s < stepped.steps; s++) if (Math.random() < 0.65) emit(at, 2, 1.2, 0.35)
            } else if (!b.hit) {
              b.hit = true
              emit(b.tok, 20, 4, 0.85)
              eng.addLight(b.tok.x, b.tok.y, 14, prof.glowRgba, 0.8, 0.45)
              eng.addDecal(primary, { ...cast, shape: 'single', sizeFeet: 5, aim: b.tok })
            } else {
              b.hitAge += dt
            }
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.35, 0, 1))
          for (const b of bolts) {
            const local = fx.age - b.delay
            if (local >= 0 && local < b.travel && b.trail.length > 1) ribbonTrail(p, b.trail, prof, 4.2)
            if (b.hit && b.hitAge < 0.5) impactBurst(p, b.tok, 7.5, prof, second, b.hitAge / 0.5)
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'chain': {
      // The first bolt is the caster's; the rest all leap from where it struck.
      const hops = cast.hits.map((to, i) => ({
        from: i === 0 ? caster : cast.hits[0],
        to,
        start: 0.12 + i * 0.11,
        end: 0.12 + i * 0.11 + 0.52,
        hit: false,
        pts: null as FtPoint[] | null,
        fork: [] as FtPoint[][],
        timer: 0,
      }))
      const fx = {
        age: 0,
        duration: (hops.length > 0 ? hops[hops.length - 1].end : 0.6) + 0.4,
        update(dt, eng) {
          for (const h of hops) {
            if (fx.age < h.start || fx.age > h.end) continue
            h.timer -= dt
            if (h.timer <= 0 || !h.pts) {
              h.pts = lightningPath(h.from.x, h.from.y, h.to.x, h.to.y, 5.2, 4)
              h.fork = []
              if (h.pts.length > 5) {
                const mid = h.pts[Math.floor(h.pts.length * rand(0.3, 0.7))]
                const a = rand(0, TAU)
                h.fork.push(lightningPath(mid.x, mid.y, mid.x + Math.cos(a) * rand(6, 12), mid.y + Math.sin(a) * rand(6, 12), 2.5, 3))
              }
              h.timer = 0.045
            }
            if (!h.hit) {
              h.hit = true
              emit(h.to, 24, 5, 1.1)
              eng.addLight(h.to.x, h.to.y, 18, prof.glowRgba, 1, 0.5)
              eng.addDecal(primary, { ...cast, shape: 'single', sizeFeet: 6, caster: h.from, aim: h.to })
            }
          }
          return fx.age < fx.duration
        },
        draw(p) {
          casterSigil(p, caster, prof, clamp(fx.age / 0.3, 0, 1))
          for (const h of hops) {
            if (fx.age < h.start || fx.age > h.end || !h.pts) continue
            const pr = (fx.age - h.start) / (h.end - h.start)
            const alpha = 1 - easeInOutQuad(pr)
            lightningPolyline(p, h.pts, prof, alpha)
            for (const sub of h.fork) lightningPolyline(p, sub, second ?? prof, alpha * 0.65, 0.6)
            if (h.hit) impactBurst(p, h.to, 7, prof, second, pr)
          }
        },
      } as Fx
      push(fx)
      return
    }

    case 'self': {
      let emitAcc = 0
      let started = false
      const fx = {
        age: 0,
        duration: 1.55,
        update(dt, eng) {
          emitAcc += dt
          if (fx.age < 1.1 && emitAcc > 0.05) {
            emitAcc = 0
            const a = fx.age * 7.5
            emit({ x: caster.x + Math.cos(a) * 4.5, y: caster.y + Math.sin(a) * 4.5 }, 4, 2, 0.45)
          }
          if (!started) {
            started = true
            eng.addLight(caster.x, caster.y, 16, prof.glowRgba, 0.85, 1.1)
            eng.addDecal(primary, { ...cast, sizeFeet: 7 })
          }
          return fx.age < fx.duration
        },
        draw(p) {
          const pr = fx.age / fx.duration
          const fade = pr < 0.2 ? pr / 0.2 : 1 - (pr - 0.2) / 0.8
          const cx = caster.x * p.pxPerFt
          const cy = caster.y * p.pxPerFt
          const r = (4.5 + Math.sin(fx.age * 6) * 0.5) * p.pxPerFt
          elementalRing(p, cx, cy, r, prof, fade, fx.age * 2.5)
          if (second) elementalRing(p, cx, cy, r * 0.72, second, fade * 0.7, -fx.age * 3.5)
          // Ribbons rising round the caster.
          const mid = hexNum(prof.mid)
          const u = p.unitPx
          const pts = new Array<number>(17 * 2)
          for (let k = 0; k < 3; k++) {
            const baseA = fx.age * 4.5 + (k * TAU) / 3
            for (let s = 0; s <= 16; s++) {
              const frac = s / 16
              const a = baseA + frac * 2.2
              const rad = r * (0.65 + 0.4 * Math.sin(frac * Math.PI))
              pts[s * 2] = cx + Math.cos(a) * rad
              pts[s * 2 + 1] = cy + Math.sin(a) * rad - frac * 18 * u
            }
            p.strokePath(true, pts, mid, fade * 0.85, 2.5 * u)
          }
        },
      } as Fx
      push(fx)
      return
    }

    default:
      areaEffect(setup)
  }
}
