import { describe, expect, it } from 'vitest'
import type { App } from 'obsidian'

import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { parseSpellArea } from '../model/area'
import { tokenRadius, type RawToken } from '../model/beam'
import { aimArea, readSpellArea, type AreaPlacementResult, type ReadyAreaAim } from './areaBridge'

const NOTE = 'characters/Ilse.md'
const CHARACTER = { name: 'Ilse', notePath: NOTE }

const FIREBALL = parseSpellArea(
  'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
  '150 feet',
)!

const THUNDERWAVE = parseSpellArea(
  'Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you. On a successful save, a creature takes half as much damage only.',
  '15 feet',
)!

const SPIRIT_GUARDIANS = parseSpellArea(
  'Protective spirits flit around you in a 15-foot Emanation for the duration. Each creature makes a Wisdom saving throw, taking 3d8 Radiant damage on a failed save or half as much damage on a successful one.',
  'Self',
)!

const scene = (): Record<string, RawToken & Record<string, unknown>> => ({
  ilse: { name: 'Ilse', notePath: NOTE, x: 0, y: 0 },
  goblin: {
    name: 'Goblin',
    statblockPath: 'bestiary/goblin.md',
    x: 280,
    y: 0,
    resources: { hp: { current: 12, max: 12 } },
  },
  giant: {
    name: 'Hill Giant',
    statblockPath: 'bestiary/giant.md',
    size: 2,
    x: 280,
    y: 140,
    resources: { hp: { current: 105, max: 105 } },
  },
})

const asApp = (app: unknown): App => app as App

describe('reading an area spell note (MYDND-322)', () => {
  it('reads and parses the note via cachedRead', async () => {
    const app = asApp({
      vault: {
        getFileByPath: (path: string) => (path === 'spells/fireball.md' ? { path } : null),
        cachedRead: async () => 'Each creature in a 20-foot-radius Sphere makes a Dexterity saving throw, taking 8d6 Fire damage or half as much damage.',
      },
    })
    const parsed = await readSpellArea(app, 'spells/fireball.md', 'Fireball', '150 feet')
    expect(parsed).toMatchObject({ shape: 'circle', sizeFeet: 20, save: 'DEX', halfOnSave: true })
  })

  it('returns null safely when the path is missing or unreadable', async () => {
    expect(await readSpellArea({} as App, 'spells/fireball.md', 'Fireball')).toBeNull()
    const failing = asApp({
      vault: {
        getFileByPath: (path: string) => ({ path }),
        cachedRead: async () => {
          throw new Error('disk error')
        },
      },
    })
    expect(await readSpellArea(failing, 'spells/fireball.md', 'Fireball')).toBeNull()
  })
})

describe('aiming and placing an area spell on Atlas (MYDND-322)', () => {
  const ready = (fake: ReturnType<typeof fakeAtlas>, area = FIREBALL, extra: Record<string, unknown> = {}): ReadyAreaAim => {
    const aim = aimArea(asApp(fake.app(extra)), CHARACTER, area, { look: 'fire', color: '#ec7500' }, '150 feet')
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)
    return aim
  }

  it('degrades to none with no map and no-caster when caster is absent', () => {
    expect(aimArea({} as App, CHARACTER, FIREBALL, { look: 'fire', color: '#ec7500' })).toEqual({ kind: 'none' })
    const fake = fakeAtlas(scene())
    expect(aimArea(asApp(fake.app()), { name: 'Nobody' }, FIREBALL, { look: 'fire', color: '#ec7500' })).toEqual({
      kind: 'no-caster',
    })
  })

  // MYDND-409: Atlas carries an area whose `follows` and `anchor` name a token.
  describe('an Emanation kept on the map', () => {
    const LOOK = { look: 'radiance', color: '#e0ac00' } as const
    const guardians = (fake: ReturnType<typeof fakeAtlas>, follow: boolean): ReadyAreaAim => {
      const aim = aimArea(asApp(fake.app()), CHARACTER, SPIRIT_GUARDIANS, LOOK, 'Self', undefined, undefined, follow)
      if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)
      return aim
    }

    it('is tied to the caster where it stands and as it is turned', () => {
      const tokens = scene()
      const fake = fakeAtlas({ ...tokens, ilse: { ...tokens.ilse, x: 70, y: 140, rotation: 90 } })
      guardians(fake, true).placeAtCaster(true)
      expect(fake.measures.measure_1).toMatchObject({ follows: 'ilse', anchor: { x: 70, y: 140, rotation: 90 } })
      expect(fake.measures.measure_1.points).toMatchObject([{ x: 70, y: 140 }, {}])
      expect(fake.tracking).toEqual(['tracked'])
    })

    it('is tied when put down with a click too', () => {
      const fake = fakeAtlas(scene())
      guardians(fake, true).placeOnMap({ keep: true, onConfirm: () => {}, onCancel: () => {} })
      fake.click(300, 300)
      expect(Object.values(fake.measures)).toMatchObject([{ follows: 'ilse', anchor: { x: 0, y: 0, rotation: 0 } }])
    })

    it('stays put for a stationary spell, and a passing template is never tied', () => {
      const still = fakeAtlas(scene())
      guardians(still, false).placeAtCaster(true)
      const passing = fakeAtlas(scene())
      guardians(passing, true).placeAtCaster(false)
      for (const fake of [still, passing]) {
        expect(fake.measures.measure_1).not.toHaveProperty('follows')
        expect(fake.measures.measure_1).not.toHaveProperty('anchor')
      }
    })

    it('comes off when the cast came to nothing, though `clear` leaves it', () => {
      const fake = fakeAtlas(scene())
      const placement = guardians(fake, true).placeAtCaster(true)
      placement?.clear()
      expect(Object.keys(fake.measures)).toHaveLength(1)
      placement?.remove()
      expect(fake.measures).toEqual({})
      expect(fake.tracking).toEqual(['tracked', 'untracked'])
    })

    it('takes the caster in only when asked to', () => {
      const aim = guardians(fakeAtlas(scene()), true)
      const { placed } = aim.placeAtCaster(false)!
      expect(aim.targetsAt(placed).map(t => t.id)).not.toContain('ilse')
      expect(aim.targetsAt(placed, true).map(t => t.id)).toContain('ilse')
    })
  })

  it('measures cover from where the area starts, not from the caster (MYDND-409)', () => {
    // A wall of rubble between the caster and the goblin.
    const rubble = { polygon: [{ x: 100, y: -70 }, { x: 140, y: -70 }, { x: 140, y: 70 }, { x: 100, y: 70 }], terrain: { cover: 'half' } }
    const tokens = scene()
    const fake = fakeAtlas(tokens, { state: { objects: { tokens, measures: {}, mapFeatures: { rubble } } } })
    const aim = ready(fake)
    const at = (x: number, y: number) => aim.coverOf({ shape: 'circle', points: [{ x, y }, { x: x + 10, y }] }, 'goblin')
    expect(at(0, 0)).toBe('half')
    expect(at(280, 280)).toBeNull()
    expect(aim.coverOf({ shape: 'circle', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, 'nobody')).toBeNull()
  })

  it('previews untracked on pointermove via patchObject and clears untracked on Escape', () => {
    const fake = fakeAtlas(scene())
    const aim = ready(fake)
    let cancelled = 0
    let confirmed = 0

    aim.placeOnMap({
      keep: false,
      onConfirm: () => (confirmed += 1),
      onCancel: () => (cancelled += 1),
    })

    fake.move(280, 0)
    expect(Object.keys(fake.measures)).toEqual(['measure_1'])
    expect(fake.measures.measure_1).toMatchObject({
      shape: 'circle',
      effect: 'fire',
      color: '#ec7500',
      points: [
        { x: 280, y: 0 },
        { x: 840, y: 0 },
      ],
    })

    // Moving updates the same preview measure in place rather than creating a second one.
    fake.move(420, 140)
    expect(Object.keys(fake.measures)).toEqual(['measure_1'])
    expect(fake.measures.measure_1.points?.[0]).toEqual({ x: 420, y: 140 })

    // Right-click does not confirm, and goes on to Atlas.
    fake.click(420, 140, 2)
    expect(confirmed).toBe(0)
    expect(fake.atlasClicks()).toBe(1)

    // Escape removes the preview untracked and detaches every listener.
    fake.press('Escape')
    expect({
      cancelled,
      confirmed,
      measures: fake.measures,
      tracking: fake.tracking,
      pointers: fake.listeningForPointers(),
      keys: fake.listeningForKeys(),
    }).toEqual({
      cancelled: 1,
      confirmed: 0,
      measures: {},
      tracking: ['untracked', 'untracked', 'untracked'],
      pointers: 0,
      keys: 0,
    })
  })

  it('confirms on left-click, keeps temporary template untracked until clear() using both deleteMeasure and Atlas 0.21+ removeObjects', () => {
    for (const modernRemoval of [false, true]) {
      const fake = fakeAtlas(scene(), { modernRemoval })
      const aim = ready(fake)
      let result: AreaPlacementResult | null = null

      aim.placeOnMap({
        keep: false,
        onConfirm: res => (result = res),
        onCancel: () => {},
      })

      fake.move(280, 0)
      fake.click(280, 0)
      expect(result).not.toBeNull()
      // The confirming click is ours alone: Pixi would select or drag the token under it.
      expect(fake.atlasClicks()).toBe(0)
      expect(Object.keys(fake.measures)).toEqual(['measure_1'])
      expect(aim.targetsAt(result!.placed).map(t => t.label)).toEqual(['Goblin', 'Hill Giant', 'Ilse'])

      result!.clear()
      expect(fake.measures).toEqual({})
      expect(fake.tracking.every(t => t === 'untracked')).toBe(true)
    }
  })

  it('adds a tracked kept measure when keep is true and clear() leaves it on the map', () => {
    const fake = fakeAtlas(scene())
    const aim = ready(fake)
    let result: AreaPlacementResult | null = null

    aim.placeOnMap({
      keep: true,
      onConfirm: res => (result = res),
      onCancel: () => {},
    })

    fake.move(280, 0)
    fake.click(280, 0)
    expect(Object.keys(fake.measures)).toEqual(['measure_2'])
    expect(fake.tracking).toEqual(['untracked', 'untracked', 'tracked'])

    result!.clear()
    expect(Object.keys(fake.measures)).toEqual(['measure_2'])
  })

  it('places an Emanation directly around the caster and excludes the caster from targets', () => {
    const fake = fakeAtlas(scene())
    const aim = ready(fake, SPIRIT_GUARDIANS)
    const placed = aim.placeAtCaster(true)
    expect(placed).not.toBeNull()
    expect(Object.keys(fake.measures)).toEqual(['measure_1'])
    expect(fake.tracking).toEqual(['tracked'])
    // 15 ft = 420 px + caster radius 70 px = 490 px -> Goblin at 280 and Giant at (280,140) are in; Ilse excluded.
    expect(aim.targetsAt(placed!.placed).map(t => t.label)).toEqual(['Goblin', 'Hill Giant'])
  })

  // MYDND-327: a Huge caster (size 2) has r = 194 at 140 px cell, not 140.
  it('anchors Emanations and self-origin areas to a Huge caster’s drawn edge (MYDND-327)', () => {
    const hugeRadius = tokenRadius(2, 140)
    const fake = fakeAtlas({
      ilse: { name: 'Ilse', notePath: NOTE, x: 0, y: 0, size: 2 },
      edgeGoblin: { name: 'Edge Goblin', x: 600, y: 0 },
    })
    const emanationAim = ready(fake, SPIRIT_GUARDIANS)
    const emanation = emanationAim.placeAtCaster(false)
    expect(emanation?.placed.points).toEqual([
      { x: 0, y: 0 },
      { x: hugeRadius + 420, y: 0 },
    ])
    // 600 px lies within 194 + 420 = 614 px, and would have been missed at the old 140 + 420 = 560 px.
    expect(emanationAim.targetsAt(emanation!.placed).map(t => t.label)).toEqual(['Edge Goblin'])

    const cubeAim = ready(fake, THUNDERWAVE)
    let confirmed: AreaPlacementResult | null = null
    cubeAim.placeOnMap({ keep: false, onConfirm: res => (confirmed = res), onCancel: () => {} })
    fake.move(500, 0)
    fake.click(500, 0)
    expect(confirmed!.placed.points).toEqual([
      { x: hugeRadius, y: 0 },
      { x: hugeRadius + 420, y: 0 },
    ])
  })

  it('cancels an earlier placement when a second one begins', () => {
    const fake = fakeAtlas(scene())
    const aim = ready(fake)
    let firstCancelled = 0
    let secondConfirmed = 0

    aim.placeOnMap({ keep: false, onConfirm: () => {}, onCancel: () => (firstCancelled += 1) })
    fake.move(140, 0)
    aim.placeOnMap({ keep: false, onConfirm: () => (secondConfirmed += 1), onCancel: () => {} })
    expect(firstCancelled).toBe(1)
    expect(fake.measures).toEqual({})

    fake.click(280, 0)
    expect(secondConfirmed).toBe(1)
  })

  it('reads save modifiers from linked notes and lets Thunderwave push ignore the Large size cap', async () => {
    const fake = fakeAtlas(scene())
    const notes: Record<string, string> = {
      'bestiary/goblin.md': '```statblock\nstats: [8, 14, 10, 10, 8, 8]\n```',
      'bestiary/giant.md': '```statblock\nstats: [21, 8, 19, 5, 9, 6]\nsaves:\n  - constitution: 7\n```',
    }
    const aim = ready(fake, THUNDERWAVE, {
      vault: {
        getFileByPath: (path: string) => (path in notes ? { path } : null),
        cachedRead: async (file: { path: string }) => notes[file.path],
      },
      metadataCache: {
        getFileCache: (file: { path: string }) => (file.path === 'bestiary/giant.md' ? { frontmatter: { size: 'Huge' } } : null),
      },
    })

    expect(await aim.saveOf('goblin', 'DEX', true)).toEqual({ saveMod: 2, fails: null, mode: null })
    expect(await aim.saveOf('giant', 'CON', true)).toEqual({ saveMod: 7, fails: null, mode: null })

    // Normal push refuses Huge; Thunderwave (ignoreSize = true) pushes it 10 ft!
    expect(aim.push('giant', 10, false)).toEqual({ feet: 0, stop: 'too-big' })
    expect(aim.push('giant', 10, true)).toEqual({ feet: 10, stop: null })
    expect(fake.moves).toHaveLength(1)
  })
})
