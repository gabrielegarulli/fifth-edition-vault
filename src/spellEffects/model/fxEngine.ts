// The particle engine behind a spell's procedural effect (MYDND-339), ported
// from `spell-animations.html`'s `SpellEngine`: the running effects, and the
// particles, lights and ground decals they leave, all in feet. Pure state and
// time; `obsidian/fxDraw.ts` draws it and `obsidian/fxCast.ts` choreographs it.
// The original's screen shake and token recoil are left out: on Atlas the map
// and its tokens are not ours to move.

import type { AnimationType } from './animation'
import { PROFILES, TAU, rand, valueNoise, type FtPoint, type FxCast, type Profile } from './fxProfiles'

export type ParticleKind =
  | 'smoke'
  | 'spark'
  | 'glow'
  | 'crystal'
  | 'mist'
  | 'bubble'
  | 'droplet'
  | 'spore'
  | 'void'
  | 'wisp'
  | 'star'
  | 'hex'
  | 'ring'
  | 'rock'
  | 'needle'
  | 'crescent'
  | 'bokeh'

export interface Particle {
  kind: ParticleKind
  x: number
  y: number
  vx: number
  vy: number
  size: number
  grow: number
  rot?: number
  vrot?: number
  alpha: number
  color: string
  core?: string
  edge?: string
  age: number
  life: number
  drag: number
  curl: number
  additive: boolean
}

export interface Light {
  x: number
  y: number
  radiusFt: number
  rgb: readonly [number, number, number]
  intensity: number
  age: number
  duration: number
}

export interface Decal {
  profile: Profile
  /** The cast it marks, with its size overridden for an impact. */
  cast: FxCast
  seed: number
  age: number
  duration: number
}

/** One running piece of choreography: moved by `update`, drawn by `draw`. */
export interface Effect<Draw> {
  age: number
  duration: number
  /** Advances by `dt` seconds; false once it is over. */
  update(dt: number, engine: Engine<Draw>): boolean
  draw: Draw
}

const MAX_PARTICLES = 1400
const MAX_DECALS = 14

export class Engine<Draw> {
  effects: Effect<Draw>[] = []
  particles: Particle[] = []
  decals: Decal[] = []
  lights: Light[] = []
  time = 0

  /** Nothing left to draw: every effect, particle, light and decal has run out. */
  get idle(): boolean {
    return this.effects.length === 0 && this.particles.length === 0 && this.lights.length === 0 && this.decals.length === 0
  }

  addLight(x: number, y: number, radiusFt: number, rgb: readonly [number, number, number], intensity: number, duration: number): void {
    this.lights.push({ x, y, radiusFt, rgb, intensity, age: 0, duration })
  }

  addDecal(type: AnimationType, cast: FxCast): void {
    this.decals.push({
      profile: PROFILES[type],
      cast: { ...cast, caster: { ...cast.caster }, aim: { ...cast.aim } },
      seed: Math.random() * 1000,
      age: 0,
      duration: type === 'healing' ? 2.6 : 4.4,
    })
    if (this.decals.length > MAX_DECALS) this.decals.shift()
  }

  spawn(p: Particle): void {
    if (this.particles.length < MAX_PARTICLES) this.particles.push(p)
  }

  /**
   * A type's signature burst at a point: `count` particles of its kind, spread
   * over `spreadFt`, flung outwards or along `dirAngle` within `dirSpread`.
   */
  burst(x: number, y: number, type: AnimationType, count: number, spreadFt = 8, speedScale = 1, dirAngle: number | null = null, dirSpread = TAU): void {
    const prof = PROFILES[type]
    for (let i = 0; i < count; i++) {
      const a = dirAngle !== null ? dirAngle + rand(-dirSpread / 2, dirSpread / 2) : Math.random() * TAU
      const speed = rand(6, 28) * speedScale
      const rOff = Math.sqrt(Math.random()) * spreadFt
      const px = x + Math.cos(a) * rOff * 0.35
      const py = y + Math.sin(a) * rOff * 0.35
      const out = (k: number): { vx: number; vy: number } => ({ vx: Math.cos(a) * speed * k, vy: Math.sin(a) * speed * k })
      const base = { x: px, y: py, age: 0 }
      switch (prof.behavior) {
        case 'fire':
          if (i % 3 === 0) {
            const v = out(0.35)
            this.spawn({ ...base, kind: 'smoke', vx: v.vx, vy: v.vy - rand(3, 8), size: rand(5, 13), grow: 9, alpha: 0.55, color: prof.dark, life: rand(0.6, 1.3), drag: 0.94, curl: 8, additive: false })
          }
          {
            const v = out(1)
            const spark = i % 4 === 0
            this.spawn({
              ...base,
              kind: spark ? 'spark' : 'glow',
              vx: v.vx,
              vy: v.vy - rand(2, 9),
              size: spark ? rand(1.4, 2.8) : rand(3.5, 9),
              grow: spark ? -1 : -3,
              alpha: 0.95,
              color: i % 2 === 0 ? prof.mid : prof.edge,
              core: prof.core,
              life: rand(0.35, 0.95),
              drag: 0.92,
              curl: 14,
              additive: true,
            })
          }
          break
        case 'cold': {
          const crystal = i % 3 === 0
          const v = out(crystal ? 1.15 : 0.45)
          this.spawn({
            ...base,
            ...v,
            kind: crystal ? 'crystal' : 'mist',
            size: crystal ? rand(2.5, 6.2) : rand(6, 13),
            grow: crystal ? -1.2 : 6,
            rot: a,
            vrot: rand(-4, 4),
            alpha: crystal ? 0.95 : 0.35,
            color: crystal ? prof.mid : prof.edge,
            core: prof.core,
            life: rand(0.45, 1.1),
            drag: 0.91,
            curl: 4,
            additive: true,
          })
          break
        }
        case 'lightning':
          this.spawn({ ...base, ...out(1.65), kind: 'spark', size: rand(1.6, 3.2), grow: 0, alpha: 1, color: prof.mid, core: prof.core, life: rand(0.16, 0.45), drag: 0.87, curl: 28, additive: true })
          break
        case 'acid': {
          const bubble = i % 2 === 0
          this.spawn({
            ...base,
            ...out(bubble ? 0.3 : 0.95),
            kind: bubble ? 'bubble' : 'droplet',
            size: bubble ? rand(2, 5.5) : rand(2, 4.2),
            grow: bubble ? 5.5 : -1,
            alpha: 0.9,
            color: prof.mid,
            edge: prof.edge,
            life: rand(0.4, 1.05),
            drag: 0.91,
            curl: 5,
            additive: i % 3 === 0,
          })
          break
        }
        case 'poison': {
          const spore = i % 4 === 0
          const v = out(0.42)
          this.spawn({
            ...base,
            kind: spore ? 'spore' : 'smoke',
            vx: v.vx,
            vy: v.vy - rand(1, 4),
            size: spore ? rand(1.6, 3) : rand(7, 15),
            grow: spore ? 0 : 8,
            alpha: spore ? 0.9 : 0.55,
            color: i % 3 === 0 ? prof.dark : i % 2 === 0 ? prof.edge : prof.mid,
            life: rand(0.75, 1.5),
            drag: 0.95,
            curl: 11,
            additive: spore,
          })
          break
        }
        case 'necrotic': {
          // Void smoke drawn inwards, and wisps orbiting out.
          const inward = i % 2 === 0 ? -0.55 : 0.65
          const isVoid = i % 3 === 0
          this.spawn({
            kind: isVoid ? 'void' : 'wisp',
            x: px + Math.cos(a) * spreadFt * 0.3,
            y: py + Math.sin(a) * spreadFt * 0.3,
            vx: Math.cos(a) * speed * inward - Math.sin(a) * speed * 0.4,
            vy: Math.sin(a) * speed * inward + Math.cos(a) * speed * 0.4,
            size: isVoid ? rand(6, 13) : rand(2.2, 5.2),
            grow: isVoid ? 4 : -1.5,
            alpha: isVoid ? 0.85 : 0.92,
            color: isVoid ? prof.core : i % 4 === 1 ? prof.edge : prof.mid,
            age: 0,
            life: rand(0.55, 1.25),
            drag: 0.93,
            curl: 16,
            additive: !isVoid,
          })
          break
        }
        case 'radiant': {
          const star = i % 3 === 0
          const v = out(0.55)
          this.spawn({
            ...base,
            kind: star ? 'star' : 'glow',
            vx: v.vx,
            vy: v.vy - rand(2, 6),
            size: star ? rand(3.5, 8) : rand(2.5, 6),
            grow: -1.5,
            rot: rand(0, Math.PI),
            vrot: rand(-2, 2),
            alpha: 0.95,
            color: prof.mid,
            core: prof.core,
            life: rand(0.45, 1.05),
            drag: 0.93,
            curl: 4,
            additive: true,
          })
          break
        }
        case 'force': {
          const hex = i % 3 === 0
          this.spawn({
            ...base,
            ...out(1.1),
            kind: hex ? 'hex' : 'spark',
            size: hex ? rand(3, 6.5) : rand(1.8, 3.5),
            grow: hex ? 2.5 : -0.5,
            rot: a,
            vrot: rand(-3, 3),
            alpha: 0.95,
            color: prof.mid,
            edge: prof.edge,
            core: prof.core,
            life: rand(0.3, 0.7),
            drag: 0.9,
            curl: 2,
            additive: true,
          })
          break
        }
        case 'psychic': {
          const ring = i % 3 === 0
          this.spawn({
            ...base,
            ...out(0.5),
            kind: ring ? 'ring' : 'glow',
            size: ring ? rand(3, 7) : rand(2.5, 5.5),
            grow: ring ? 14 : -1,
            alpha: 0.85,
            color: i % 2 === 0 ? prof.mid : prof.edge,
            core: prof.core,
            life: rand(0.45, 0.95),
            drag: 0.94,
            curl: 18,
            additive: true,
          })
          break
        }
        case 'thunder': {
          const smoke = i % 3 === 0
          this.spawn({
            ...base,
            ...out(1.55),
            kind: smoke ? 'smoke' : 'spark',
            size: smoke ? rand(4, 9) : rand(1.8, 3.5),
            grow: smoke ? 10 : -1,
            alpha: smoke ? 0.45 : 0.9,
            color: smoke ? prof.dark : prof.mid,
            core: prof.core,
            life: rand(0.25, 0.65),
            drag: 0.88,
            curl: 3,
            additive: !smoke,
          })
          break
        }
        case 'bludgeoning': {
          const rock = i % 2 === 0
          this.spawn({
            ...base,
            ...out(rock ? 1.1 : 0.6),
            kind: rock ? 'rock' : 'smoke',
            size: rock ? rand(2.2, 5.4) : rand(5, 11),
            grow: rock ? 0 : 9,
            rot: rand(0, TAU),
            vrot: rand(-8, 8),
            alpha: rock ? 0.95 : 0.5,
            color: rock ? prof.mid : prof.dark,
            edge: prof.edge,
            life: rand(0.4, 0.95),
            drag: 0.9,
            curl: 0,
            additive: false,
          })
          break
        }
        case 'piercing':
          this.spawn({ ...base, ...out(1.9), kind: 'needle', size: rand(5, 11), grow: 0, rot: a, vrot: 0, alpha: 0.95, color: prof.mid, core: prof.core, life: rand(0.18, 0.42), drag: 0.93, curl: 0, additive: true })
          break
        case 'slashing': {
          const crescent = i % 3 === 0
          this.spawn({
            ...base,
            ...out(1.25),
            kind: crescent ? 'crescent' : 'spark',
            size: crescent ? rand(6, 13) : rand(1.6, 3),
            grow: crescent ? 4 : 0,
            rot: a,
            vrot: rand(-10, 10),
            alpha: 0.95,
            color: prof.mid,
            edge: prof.edge,
            core: prof.core,
            life: rand(0.22, 0.5),
            drag: 0.9,
            curl: 0,
            additive: true,
          })
          break
        }
        case 'healing': {
          const v = out(0.25)
          this.spawn({
            ...base,
            kind: i % 3 === 0 ? 'star' : 'bokeh',
            vx: v.vx,
            vy: v.vy - rand(4, 11),
            size: rand(2.5, 6.5),
            grow: -0.8,
            rot: 0,
            vrot: rand(-1.5, 1.5),
            alpha: 0.9,
            color: i % 2 === 0 ? prof.edge : prof.mid,
            core: prof.core,
            life: rand(0.65, 1.45),
            drag: 0.96,
            curl: 7,
            additive: true,
          })
          break
        }
      }
    }
  }

  /** The primary type's burst, and a smaller one of the second type where the spell deals two. */
  composite(cast: FxCast, at: FtPoint, count: number, spreadFt = 8, speedScale = 1, dirAngle: number | null = null, dirSpread = TAU): void {
    this.burst(at.x, at.y, cast.type, count, spreadFt, speedScale, dirAngle, dirSpread)
    const second = cast.types[1]
    if (second && second !== cast.type) {
      this.burst(at.x, at.y, second, Math.max(3, Math.round(count * 0.38)), spreadFt * 1.05, speedScale * 0.95, dirAngle, dirSpread)
    }
  }

  /** Advances everything by `dt` seconds. */
  update(dt: number): void {
    this.time += dt
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i]
      fx.age += dt
      if (!fx.update(dt, this)) this.effects.splice(i, 1)
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.age += dt
      if (p.age >= p.life) {
        const last = this.particles.length - 1
        if (i !== last) this.particles[i] = this.particles[last]
        this.particles.pop()
        continue
      }
      if (p.curl) {
        const n = valueNoise(p.x * 0.08 + this.time * 1.2, p.y * 0.08 - this.time * 0.9) * TAU
        p.vx += Math.cos(n) * p.curl * dt
        p.vy += Math.sin(n) * p.curl * dt
      }
      const drag = Math.pow(p.drag || 0.92, dt * 60)
      p.vx *= drag
      p.vy *= drag
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.grow) p.size = Math.max(0.4, p.size + p.grow * dt)
      if (p.vrot) p.rot = (p.rot ?? 0) + p.vrot * dt
    }
    for (let i = this.lights.length - 1; i >= 0; i--) {
      this.lights[i].age += dt
      if (this.lights[i].age >= this.lights[i].duration) this.lights.splice(i, 1)
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      this.decals[i].age += dt
      if (this.decals[i].age >= this.decals[i].duration) this.decals.splice(i, 1)
    }
  }
}

