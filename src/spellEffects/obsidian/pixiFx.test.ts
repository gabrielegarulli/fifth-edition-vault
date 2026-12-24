import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App } from 'obsidian'

import { FakeContainer, FakeGraphics, FakeSprite, fakeAtlas } from '../../test-support/atlasScene.stub.test'
import type { RawToken } from '../model/beam'
import { Engine } from '../model/fxEngine'
import { parseSpellArea } from '../model/area'
import { aimArea, areaCast } from './areaBridge'
import { aimSpell, playAura } from './bridge'
import { STAMP_KINDS } from './fxTextures'
import { FX_LABEL, fxReady, playSpellFx, type MapCast } from './pixiFx'
import { atlasTab } from './scene'

const NOTE = 'characters/level-20/Mordecai Vane.md'
const CHARACTER = { name: 'Mordecai Vane', notePath: NOTE }

const scene = (hidden = false): Record<string, RawToken & Record<string, unknown>> => ({
  m: { name: 'Mordecai Vane', notePath: NOTE, x: 0, y: 0, ...(hidden && { isHidden: true }) },
  a: { name: 'Archmage', x: 840, y: 0 },
})

const asApp = (app: unknown): App => app as App

afterEach(() => void vi.restoreAllMocks())

const FIREBALL = parseSpellArea(
  'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
  '150 feet',
)!
const CONE_OF_COLD = parseSpellArea('Each creature in a 60-foot Cone must make a Constitution saving throw, taking 8d8 Cold damage.', 'Self')!

const FIRE = { type: 'fire', types: ['fire'] } as const
const BOLT: MapCast = { shape: 'single', type: 'force', types: ['force'], caster: { x: 70, y: 70 }, aim: { x: 910, y: 70 }, hits: [{ x: 910, y: 70 }] }

describe('a procedural effect on Atlas’ Pixi stage (MYDND-339)', () => {
  it('draws natively with pooled GPU sprites and Graphics, zero per-frame texture uploads, and detaches when idle', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const tab = atlasTab(asApp(fake.app()))!
    expect(fxReady(tab)).toBe(true)
    let settled = false
    const run = playSpellFx(tab, BOLT)
    void run?.then(() => (settled = true))
    expect(run).not.toBeNull()
    const [root] = fake.pixi!.layers()
    expect(root.label).toBe(FX_LABEL)
    // Static stamp templates painted once (one small canvas per StampKind).
    expect(fake.pixi!.canvases).toHaveLength(STAMP_KINDS.length)

    fake.pixi!.tick(1)
    const sprites = fake.pixi!.fxSprites()
    const graphics = fake.pixi!.fxGraphics()
    expect(sprites.length).toBeGreaterThan(0)
    expect(graphics.reduce((sum, g) => sum + g.draws, 0)).toBeGreaterThan(0)
    expect(graphics.reduce((sum, g) => sum + g.bad, 0)).toBe(0)
    // Zero per-frame texture.source.update() uploads — everything is pure GPU sprites & Graphics.
    expect(sprites.every(s => s.texture.source.updates === 0)).toBe(true)
    // Hardware blendMode lives on leaf sprites & Graphics, never on a Container (which would force RenderTextures).
    expect(sprites.some(s => s.blendMode === 'add')).toBe(true)
    expect(graphics.some(g => g.blendMode === 'add')).toBe(true)

    fake.pixi!.tick(80)
    // The bolt has struck: the cast settles while its embers and scorch fade on.
    await Promise.resolve()
    expect(settled).toBe(true)
    expect(fake.pixi!.layers()).toHaveLength(1)
    fake.pixi!.tick(400)
    await run
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(fake.pixi!.running()).toBe(0)
  })

  // Atlas' own token sprite and graphics subclasses require options; Pixi's base classes do not.
  it('instantiates Pixi’s base Container, Sprite, and Graphics rather than Atlas’ subclasses', () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    void playSpellFx(atlasTab(asApp(fake.app()))!, BOLT)
    const [root] = fake.pixi!.layers()
    expect(Object.getPrototypeOf(root)).toBe(FakeContainer.prototype)
    expect(fake.pixi!.fxSprites().every(s => Object.getPrototypeOf(s) === FakeSprite.prototype)).toBe(true)
    expect(fake.pixi!.fxGraphics().every(g => Object.getPrototypeOf(g) === FakeGraphics.prototype)).toBe(true)
  })

  it('reuses static stamp textures and pooled sprites across casts with zero new canvases', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const tab = atlasTab(asApp(fake.app()))!
    const first = playSpellFx(tab, BOLT)
    fake.pixi!.tick(500)
    await first
    const canvasesAfterFirst = fake.pixi!.canvases.length
    expect(canvasesAfterFirst).toBe(STAMP_KINDS.length)

    const second = playSpellFx(tab, BOLT)
    fake.pixi!.tick(500)
    await second
    // Second cast creates zero canvases — static stamp textures and pooled sprites are reused.
    expect(fake.pixi!.canvases.length).toBe(canvasesAfterFirst)
  })

  it('runs overlapping volley beams on one shared host and settles each cast independently', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const tab = atlasTab(asApp(fake.app()))!
    let firstDone = false
    let secondDone = false
    const first = playSpellFx(tab, BOLT)
    void first?.then(() => (firstDone = true))
    fake.pixi!.tick(25, 16)
    const second = playSpellFx(tab, { ...BOLT, aim: { x: 1400, y: 200 }, hits: [{ x: 1400, y: 200 }] })
    void second?.then(() => (secondDone = true))
    // One shared root container and one shared ticker listener for both beams.
    expect(fake.pixi!.layers()).toHaveLength(1)
    expect(fake.pixi!.running()).toBe(1)

    fake.pixi!.tick(55, 16)
    await Promise.resolve()
    expect(firstDone).toBe(true)
    expect(secondDone).toBe(false)

    fake.pixi!.tick(400, 16)
    await Promise.all([first, second])
    expect(secondDone).toBe(true)
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(fake.pixi!.running()).toBe(0)
  })

  it('draws nothing, and says so, on a map with no Pixi stage to reach', () => {
    const tab = atlasTab(asApp(fakeAtlas(scene()).app()))!
    expect(fxReady(tab)).toBe(false)
    expect(playSpellFx(tab, BOLT)).toBeNull()
  })

  it('ends an effect whose drawing throws, rather than the cast', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const run = playSpellFx(atlasTab(asApp(fake.app()))!, BOLT)
    fake.pixi!.breakDrawing()
    fake.pixi!.tick(1)
    await run
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(fake.pixi!.running()).toBe(0)
  })

  it('leaves nothing on the map where the first frame throws, and draws the next cast (MYDND-463)', () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const tab = atlasTab(asApp(fake.app()))!
    vi.spyOn(FakeGraphics.prototype, 'clear').mockImplementationOnce(() => {
      throw new Error('broken drawing')
    })
    expect(playSpellFx(tab, BOLT)).toBeNull()
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(fake.pixi!.running()).toBe(0)

    expect(playSpellFx(tab, BOLT)).not.toBeNull()
    expect(fake.pixi!.layers()).toHaveLength(1)
  })

  it('takes only the failed cast out from among others still running (MYDND-463)', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const tab = atlasTab(asApp(fake.app()))!
    const updates = vi.spyOn(Engine.prototype, 'update')
    let settled = false
    const run = playSpellFx(tab, BOLT)
    void run?.then(() => (settled = true))
    fake.pixi!.tick(5)
    const engine = updates.mock.contexts[0] as Engine<unknown>
    const inUse = () => [engine.effects, engine.particles, engine.lights, engine.decals].map(kind => kind.length)
    const before = inUse()
    expect(before[0]).toBeGreaterThan(0)

    vi.spyOn(FakeGraphics.prototype, 'clear').mockImplementationOnce(() => {
      throw new Error('broken drawing')
    })
    expect(playSpellFx(tab, { ...BOLT, shape: 'wall', sizeFeet: 60 })).toBeNull()
    expect(inUse()).toEqual(before)
    expect(fake.pixi!.layers()).toHaveLength(1)
    expect(fake.pixi!.running()).toBe(1)
    await Promise.resolve()
    expect(settled).toBe(false)

    fake.pixi!.tick(500)
    await run
    expect(fake.pixi!.layers()).toHaveLength(0)
  })
})

describe('a cast drawn procedurally (MYDND-339)', () => {
  const LIGHTNING = { delivery: 'beam' as const, look: 'lightning' as const, color: '#086ddd', fx: { type: 'lightning', types: ['lightning'] } as const }

  it('plays a bolt as our effect, with no Atlas line', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const aim = aimSpell(asApp(fake.app()), CHARACTER, LIGHTNING, '120 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    const run = aim.play('a')
    expect(fake.pixi!.layers()).toHaveLength(1)
    expect(Object.keys(fake.measures)).toHaveLength(0)
    fake.pixi!.tick(600)
    await run
    expect(fake.pixi!.layers()).toHaveLength(0)
  })

  it('keeps Atlas’ look for a hidden caster, whose effect the player window would show', () => {
    const fake = fakeAtlas(scene(true), { pixi: true })
    const aim = aimSpell(asApp(fake.app()), CHARACTER, LIGHTNING, '120 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    void aim.play('a')
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(Object.values(fake.measures)).toHaveLength(1)
  })

  it('keeps Atlas’ look where the map has no Pixi stage', () => {
    const fake = fakeAtlas(scene())
    const aim = aimSpell(asApp(fake.app()), CHARACTER, LIGHTNING, '120 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    void aim.play('a')
    expect(Object.values(fake.measures)).toHaveLength(1)
  })

  it('places a passing area as a plain template under the effect, and a kept one with Atlas’ shader', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const aim = aimArea(asApp(fake.app()), CHARACTER, FIREBALL, { look: 'fire', color: '#ec7500', fx: FIRE }, '150 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    const passing = aim.placeAtCaster(false)!
    expect(Object.values(fake.measures).map(m => m.effect ?? null)).toEqual([null])
    const run = aim.playClip(passing.placed)
    expect(fake.pixi!.layers()).toHaveLength(1)
    fake.pixi!.tick(600)
    await run
    passing.clear()

    aim.placeAtCaster(true)
    expect(Object.values(fake.measures).map(m => m.effect ?? null)).toEqual(['fire'])
  })

  it('plays a self spell round its caster, and nothing for a hidden one', async () => {
    const fake = fakeAtlas(scene(), { pixi: true })
    const run = playAura(asApp(fake.app()), CHARACTER, { type: 'cold', types: ['cold'] })
    expect(fake.pixi!.layers()).toHaveLength(1)
    fake.pixi!.tick(600)
    await run
    expect(playAura(asApp(fakeAtlas(scene(true), { pixi: true }).app()), CHARACTER, { type: 'cold', types: ['cold'] })).toBeNull()
  })
})

describe('an area as Atlas placed it, as the engine’s cast (MYDND-339)', () => {
  it('throws a Sphere at a point from the caster’s token, and centres it where Atlas did', () => {
    const cast = areaCast(FIREBALL, { shape: 'circle', points: [{ x: 700, y: 0 }, { x: 1260, y: 0 }] }, FIRE, { x: 70, y: 70 })
    expect(cast).toMatchObject({ shape: 'sphere', origin: 'point', sizeFeet: 20, caster: { x: 70, y: 70 }, aim: { x: 700, y: 0 } })
  })

  it('opens a Cone from its apex towards the middle of its far end', () => {
    const cast = areaCast(CONE_OF_COLD, { shape: 'cone', points: [{ x: 70, y: 70 }, { x: 70, y: 1750 }] }, { type: 'cold', types: ['cold'] }, { x: 70, y: 70 })
    expect(cast).toMatchObject({ shape: 'cone', origin: 'caster', sizeFeet: 60, caster: { x: 70, y: 70 }, aim: { x: 70, y: 1750 } })
  })
})
