import { describe, expect, it } from 'vitest'

import { DAMAGE_TYPES, type AnimationShape, type AnimationType } from '../model/animation'
import { Engine } from '../model/fxEngine'
import { CONE_HALF_ANGLE, PROFILES, advanceTrail, dist, pointInShape, type FxCast } from '../model/fxProfiles'
import { castSpell } from './fxCast'
import { DESIGN_PX_PER_FT, drawDecals, drawLights, drawParticles, type Draw, type FxPainter } from './fxDraw'

const TYPES: AnimationType[] = [...DAMAGE_TYPES, 'healing']
const SHAPES: AnimationShape[] = ['single', 'several', 'chain', 'self', 'sphere', 'cylinder', 'emanation', 'cone', 'line', 'cube', 'wall']

const CASTER = { x: 0, y: 0 }
const HITS = [
  { x: 30, y: -10 },
  { x: 40, y: 5 },
  { x: 25, y: 20 },
]

const castOf = (shape: AnimationShape, type: AnimationType, extra: Partial<FxCast> = {}): FxCast => ({
  shape,
  type,
  types: [type],
  sizeFeet: 20,
  widthFeet: 5,
  origin: shape === 'cone' || shape === 'line' ? 'caster' : 'point',
  caster: CASTER,
  aim: { x: 35, y: 0 },
  hits: shape === 'single' ? HITS.slice(0, 1) : HITS,
  ...extra,
})

function fakePainter() {
  let draws = 0
  let bad = 0
  const check = (...nums: number[]): void => {
    for (const v of nums) if (!Number.isFinite(v)) bad++
    draws++
  }
  const painter: FxPainter = {
    pxPerFt: DESIGN_PX_PER_FT,
    unitPx: 1,
    stamp(_layer, _kind, x, y, w, h, color, alpha, rotation = 0) {
      check(x, y, w, h, color, alpha, rotation)
    },
    strokeCircle(_add, x, y, r, color, alpha, width) {
      check(x, y, r, color, alpha, width)
    },
    fillCircle(_add, x, y, r, color, alpha) {
      check(x, y, r, color, alpha)
    },
    strokeArc(_add, x, y, r, start, end, color, alpha, width) {
      check(x, y, r, start, end, color, alpha, width)
    },
    strokeLine(_add, x1, y1, x2, y2, color, alpha, width) {
      check(x1, y1, x2, y2, color, alpha, width)
    },
    strokePath(_add, pts, color, alpha, width) {
      check(...pts, color, alpha, width)
    },
    fillPoly(_add, pts, color, alpha) {
      check(...pts, color, alpha)
    },
  }
  return {
    painter,
    get draws() {
      return draws
    },
    get bad() {
      return bad
    },
  }
}

/**
 * Runs a cast at 60 frames a second, drawing every frame through `FxPainter` as
 * `pixiFx.ts` does, until nothing is left to draw.
 */
function run(cast: FxCast) {
  const rec = fakePainter()
  const engine = new Engine<Draw>()
  // Every light as it is thrown, and when: the flare, then each impact.
  const lights: { x: number; y: number; t: number }[] = []
  let t = 0
  const addLight = engine.addLight.bind(engine)
  engine.addLight = (x, y, ...rest) => {
    lights.push({ x, y, t })
    addLight(x, y, ...rest)
  }
  castSpell(engine, cast)
  let ended: number | null = null
  const dt = 1 / 60
  for (; t < 15 && !engine.idle; t += dt) {
    engine.update(dt)
    drawDecals(rec.painter, engine.decals)
    drawLights(rec.painter, engine.lights)
    for (const fx of engine.effects) fx.draw(rec.painter)
    drawParticles(rec.painter, engine.particles)
    if (ended === null && engine.effects.length === 0) ended = t
  }
  return { rec, engine, lights, ended, idleAt: engine.idle ? t : null }
}

describe('a spell’s procedural effect, from spell-animations.html (MYDND-339)', () => {
  it('has a colour profile for every damage type and healing', () => {
    expect(Object.keys(PROFILES).sort()).toEqual([...TYPES].sort())
  })

  it.each(SHAPES)('plays a %s of every type to its end, drawing only finite numbers', shape => {
    for (const type of TYPES) {
      const { rec, ended, idleAt } = run(castOf(shape, type))
      expect(rec.bad, type).toBe(0)
      expect(rec.draws, type).toBeGreaterThan(20)
      // Its own effect runs a second or so (the shortest, a bolt, is 0.95 s),
      // and its decals and embers are gone within 8 s.
      expect(ended, type).not.toBeNull()
      expect(ended!, type).toBeGreaterThan(0.9)
      expect(ended!, type).toBeLessThan(3)
      expect(idleAt, type).not.toBeNull()
      expect(idleAt!, type).toBeLessThan(8)
    }
  })

  it('lands a single bolt’s impact on its target, after it has flown', () => {
    const { lights } = run(castOf('single', 'fire'))
    const impact = lights.find(l => l.x === HITS[0].x && l.y === HITS[0].y)
    expect(impact).toBeDefined()
    expect(impact!.t).toBeGreaterThan(0.2)
  })

  it('strikes every target of several, and those of a chain in order', () => {
    const several = run(castOf('several', 'force')).lights.filter(l => HITS.some(h => h.x === l.x && h.y === l.y))
    expect(several).toHaveLength(3)
    const chain = run(castOf('chain', 'lightning')).lights.filter(l => HITS.some(h => h.x === l.x && h.y === l.y))
    expect(chain.map(l => HITS.findIndex(h => h.x === l.x))).toEqual([0, 1, 2])
  })

  it('leaps every bolt of a chain after the first from the first target (MYDND-419)', () => {
    const engine = new Engine<Draw>()
    castSpell(engine, castOf('chain', 'lightning'))
    for (let t = 0; t < 1; t += 1 / 60) engine.update(1 / 60)
    expect(engine.decals.map(d => [d.cast.caster, d.cast.aim])).toEqual([
      [CASTER, HITS[0]],
      [HITS[0], HITS[1]],
      [HITS[0], HITS[2]],
    ])
  })

  it('raises a wall’s panels with the wall, not behind it (MYDND-463)', () => {
    const engine = new Engine<Draw>()
    castSpell(engine, castOf('wall', 'fire', { sizeFeet: 60 }))
    // Part way up: a panel at `erect` squared stood well short of the end.
    for (let t = 0; t < 0.25; t += 1 / 60) engine.update(1 / 60)
    const lines: { x1: number; y1: number; x2: number; y2: number }[] = []
    const { painter } = fakePainter()
    painter.strokeLine = (_add, x1, y1, x2, y2) => void lines.push({ x1, y1, x2, y2 })
    for (const fx of engine.effects) fx.draw(painter)
    // The baseline is drawn last, from the wall's start to where it has got to, and
    // its panels, one every 8 feet, just before it; the caster's sigil before those.
    const base = lines[lines.length - 1]
    const panels = lines.slice(-10, -1)
    const length = Math.hypot(base.x2 - base.x1, base.y2 - base.y1)
    const reach = Math.max(...panels.map(l => Math.hypot(l.x1 - base.x1, l.y1 - base.y1)))
    expect(length).toBeGreaterThan(0)
    expect(length).toBeLessThan(0.95 * 60 * DESIGN_PX_PER_FT)
    expect(reach).toBeCloseTo(length, 5)
  })

  it('mixes in the second type of a spell that deals two', () => {
    const engine = new Engine<Draw>()
    castSpell(engine, castOf('sphere', 'fire', { types: ['fire', 'radiant'] }))
    for (let i = 0; i < 40; i++) engine.update(1 / 60)
    const colours = new Set(engine.particles.map(p => p.color))
    expect(colours.has(PROFILES.radiant.mid)).toBe(true)
    expect(colours.has(PROFILES.fire.mid)).toBe(true)
  })

  it('throws a point-centred sphere from the caster before it bursts at its centre', () => {
    const { lights } = run(castOf('sphere', 'fire', { aim: { x: 60, y: 0 } }))
    const flare = lights[0]
    const burst = lights.find(l => l.x === 60 && l.y === 0)
    expect(flare).toMatchObject({ x: 0, y: 0 })
    expect(burst!.t).toBeGreaterThan(0.25)
  })

  it('keeps bolt trail length and particle cadence consistent between 60 Hz and 165 Hz', () => {
    const sample = (hz: number) => {
      const trail: { x: number; y: number }[] = []
      let acc = 0
      let steps = 0
      const dt = 1 / hz
      for (let t = 0; t < 0.35; t += dt) {
        const res = advanceTrail(trail, { x: t * 100, y: 0 }, dt, acc, 22)
        acc = res.acc
        steps += res.steps
      }
      return { length: trail.length, span: trail[trail.length - 1].x - trail[0].x, steps }
    }
    const at60 = sample(60)
    const at165 = sample(165)
    expect(Math.abs(at165.steps - at60.steps)).toBeLessThanOrEqual(2)
    expect(Math.abs(at165.span - at60.span)).toBeLessThan(3)
    expect(at165.length).toBeGreaterThanOrEqual(20)
  })
})

describe('a point inside a shape (MYDND-339)', () => {
  const inside = (cast: FxCast, p: { x: number; y: number }): boolean => {
    const size = cast.sizeFeet!
    switch (cast.shape) {
      case 'sphere':
      case 'cylinder':
        return dist(cast.aim, p) <= size + 1e-6
      case 'emanation':
        return dist(cast.caster, p) <= size + 1e-6
      case 'cone': {
        const a = Math.atan2(p.y, p.x)
        return dist(cast.caster, p) <= size + 1e-6 && Math.abs(a) <= CONE_HALF_ANGLE + 1e-6
      }
      case 'line':
        return p.x >= -1e-6 && p.x <= size + 1e-6 && Math.abs(p.y) <= cast.widthFeet! / 2 + 1e-6
      case 'cube':
        return Math.abs(p.x - size / 2) <= size / 2 + 1e-6 && Math.abs(p.y) <= size / 2 + 1e-6
      default:
        return true
    }
  }

  it.each(['sphere', 'cylinder', 'emanation', 'cone', 'line', 'cube'] as const)('stays inside a %s', shape => {
    const cast = castOf(shape, 'fire', { origin: shape === 'cube' ? 'caster' : castOf(shape, 'fire').origin })
    for (let i = 0; i < 500; i++) expect(inside(cast, pointInShape(cast, 1))).toBe(true)
  })

  it('makes a cone as wide as it is long at its end', () => {
    expect(2 * Math.tan(CONE_HALF_ANGLE)).toBeCloseTo(1)
  })
})
