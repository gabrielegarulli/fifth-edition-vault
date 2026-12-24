import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App } from 'obsidian'

import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { fireShots, VOLLEY_STAGGER_MS } from '../model/attack'
import { CLIP_TAG, BOLT_SHOWN_MS, isClipToken, tokenRadius, type RawToken } from '../model/beam'
import * as clipModel from '../model/clip'
import { CLIP_FALLBACK_MS, clipTokenSize } from '../model/clip'
import { SHIELD_DEFAULT_LOOK } from '../model/reaction'
import type { SceneEffect } from '../model/sceneEffect'
import { aimSpell, aimStrike, type ReadyAim } from './bridge'
import { aimArea } from './areaBridge'
import { vaultClipLibrary } from './clips'

/**
 * Clips on the map (MYDND-325), against a fake of Atlas 0.22's scene: a token
 * whose art is the clip, added and removed untracked, gone before the cast
 * settles. What this cannot prove is that Atlas plays it: that wants Atlas 0.22
 * in Obsidian.
 */

const NOTE = 'characters/Mordecai Vane.md'
const CHARACTER = { name: 'Mordecai Vane', notePath: NOTE }
const CLIP = 'JB2A_DnD5e/Library/Generic/Impact/Impact_01_Regular_Blue_400x400.webm'

const scene = (): Record<string, RawToken & Record<string, unknown>> => ({
  m: { name: 'Mordecai Vane', notePath: NOTE, x: 0, y: 0 },
  a: { name: 'Archmage', x: 840, y: 0 },
})

/** A vault holding only the clip: the bridge asks it whether the file is still there. */
const vault = (files: readonly string[] = [CLIP]) => ({
  getFileByPath: (path: string) => (files.includes(path) ? { path } : null),
})

const asApp = (app: unknown): App => app as App

const effect = (delivery: SceneEffect['delivery'], clip: string | null = CLIP): SceneEffect => ({
  delivery,
  look: 'lightning',
  color: '#086ddd',
  ...(clip && { clip }),
})

const ready = (app: App, chosen: SceneEffect): ReadyAim => {
  const aim = aimSpell(app, CHARACTER, chosen, '120 feet')
  if (aim.kind !== 'ready') throw new Error(`expected a ready aim, got ${aim.kind}`)
  return aim
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a clip on the target (MYDND-325)', () => {
  it('is a ringless, nameless, tagged token of the clip at the target, and no look', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.drawn).toEqual([])
    expect(fake.added).toHaveLength(1)
    expect(fake.added[0]).toMatchObject({
      imagePath: CLIP,
      x: 840,
      y: 0,
      rotation: 0,
      showRing: false,
      showNameplate: false,
      tags: [CLIP_TAG],
    })
    expect(fake.added[0]).not.toHaveProperty('isHidden')
  })

  // The hit points are written after `play` settles: the clip must be gone by then.
  it('stays for its length, then goes, and only then settles', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    let settled = false
    void ready(asApp(fake.app({ vault: vault() })), effect('melee'))
      .play('a')
      ?.then(() => {
        settled = true
      })
    await vi.advanceTimersByTimeAsync(CLIP_FALLBACK_MS - 1)
    expect(Object.keys(fake.tokens)).toContain('tok_1')
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(Object.keys(fake.tokens)).not.toContain('tok_1')
    expect(settled).toBe(true)
  })

  it('comes and goes off the undo history', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target')).play('a')
    await vi.advanceTimersByTimeAsync(CLIP_FALLBACK_MS)
    expect(fake.tracking).toEqual(['untracked', 'untracked'])
  })

  it('ends a beam: Atlas’ line first, then the clip where it struck', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    let settled = false
    void ready(asApp(fake.app({ vault: vault() })), effect('beam'))
      .play('a')
      ?.then(() => {
        settled = true
      })
    expect(fake.drawn).toHaveLength(1)
    expect(fake.added).toEqual([])
    await vi.advanceTimersByTimeAsync(BOLT_SHOWN_MS)
    expect(fake.measures).toEqual({})
    expect(fake.added).toHaveLength(1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(CLIP_FALLBACK_MS)
    expect(settled).toBe(true)
    expect(fake.tracking).toEqual(['untracked', 'untracked', 'untracked', 'untracked'])
  })

  it('is the GM’s alone for a hidden caster', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas({ ...scene(), m: { ...scene().m, isHidden: true } }, { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added[0]).toMatchObject({ isHidden: true })
  })

  it('sizes a target clip from the target’s drawn Atlas footprint (MYDND-327)', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas({ ...scene(), a: { ...scene().a, size: 2 } }, { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    // Huge (size 2) at 140 px cell: diameter = 124 * 3 + 16 = 388, clip = 388 * 1.5 = 582 px.
    expect(tokenRadius(2, 140)).toBe(194)
    expect(fake.added[0]).toMatchObject({
      size: clipTokenSize(582, 140),
    })
  })
})

describe('a ranged clip flies caster to target (MYDND-328)', () => {
  const DIR = 'JB2A_DnD5e/Library/Cantrip/Eldritch_Blast'
  const blast = (variant: string) => `${DIR}/EldritchBlast_01_Regular_Purple_${variant}.webm`
  const FIVE = [blast('05ft_600x400'), blast('15ft_1000x400'), blast('30ft_1600x400'), blast('60ft_2800x400'), blast('90ft_4000x400')]
  /** The clips and their folder: the bridge reads the variants off its `children`. */
  const library = (files: readonly string[] = FIVE) => ({
    ...vault(files),
    getFolderByPath: (path: string) => (path === DIR ? { children: files.map(f => ({ path: f })) } : null),
  })

  // 840 px at 140 a square is 30 ft: the 30 ft variant, its 1200 px of flight
  // stretched to 840, so its 1600 px frame is 1120 across, centred between them.
  it('picks the variant nearest the shot and spans caster to target, with no line first', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: library() })), effect('beam', blast('05ft_600x400'))).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.drawn).toEqual([])
    expect(fake.added).toHaveLength(1)
    expect(fake.added[0]).toMatchObject({
      imagePath: blast('30ft_1600x400'),
      x: 420,
      y: 0,
      rotation: 0,
      size: clipTokenSize(1120, 140),
      tags: [CLIP_TAG],
    })
  })

  it('keeps the stored variant where its siblings cannot be read', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault([blast('05ft_600x400')]) })), effect('beam', blast('05ft_600x400'))).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added[0]).toMatchObject({ imagePath: blast('05ft_600x400'), x: 420, size: clipTokenSize(840 * 3, 140) })
  })

  // The hit points follow `play`: the clip must be gone, and the shot is the clip alone.
  it('settles once the clip has run and gone, a line’s time sooner than a beam with a burst', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    let settled = false
    void ready(asApp(fake.app({ vault: library() })), effect('beam', blast('30ft_1600x400')))
      .play('a')
      ?.then(() => {
        settled = true
      })
    await vi.advanceTimersByTimeAsync(CLIP_FALLBACK_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe(true)
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
    expect(fake.tracking).toEqual(['untracked', 'untracked'])
  })

  it('draws the look instead where no clip plays', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true, version: '0.21.4-beta.0' })
    void ready(asApp(fake.app({ vault: library() })), effect('beam', blast('30ft_1600x400'))).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added).toEqual([])
    expect(fake.drawn).toHaveLength(1)
  })
})

describe('a look of None draws nothing of Atlas’ (MYDND-328)', () => {
  const none = (delivery: SceneEffect['delivery'], clip: string | null = CLIP): SceneEffect => ({
    ...effect(delivery, clip),
    look: 'none',
  })

  it('plays a beam’s clip with no line before it', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), none('beam')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.drawn).toEqual([])
    expect(fake.added).toHaveLength(1)
  })

  it('draws nothing where no clip plays, and settles at once', async () => {
    const fake = fakeAtlas(scene(), { clips: true, version: '0.21.4-beta.0' })
    await ready(asApp(fake.app({ vault: vault() })), none('on-target')).play('a')
    await ready(asApp(fake.app({ vault: vault() })), none('beam', null)).play('a')
    expect(fake.drawn).toEqual([])
    expect(fake.added).toEqual([])
  })

  it('places an area as a plain template, no shader under its clip', () => {
    const AREA = { shape: 'circle', origin: 'self', sizeFeet: 10, emanation: true } as unknown as Parameters<typeof aimArea>[2]
    const fake = fakeAtlas(scene(), { clips: true })
    const aim = aimArea(asApp(fake.app({ vault: vault() })), CHARACTER, AREA, { look: 'none', color: '#6b21a8', clip: CLIP })
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    aim.placeAtCaster(false)
    expect(fake.drawn).toHaveLength(1)
    expect(fake.drawn[0]).toMatchObject({ color: '#6b21a8' })
    expect(fake.drawn[0]).not.toHaveProperty('effect')
  })
})

describe('where no clip plays, the look does', () => {
  // The negative control for the gate: the same scene, one version older.
  it('on Atlas 0.21, whose token art is a picture', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true, version: '0.21.4-beta.0' })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added).toEqual([])
    expect(fake.drawn).toEqual([expect.objectContaining({ shape: 'circle', effect: 'lightning' })])
  })

  it('for a clip no longer in the vault', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault([]) })), effect('melee')).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added).toEqual([])
    expect(fake.drawn).toEqual([expect.objectContaining({ shape: 'line' })])
  })

  it('for a row with no clip', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    void ready(asApp(fake.app({ vault: vault() })), effect('on-target', null)).play('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added).toEqual([])
    expect(fake.drawn).toHaveLength(1)
  })
})

describe('a clip token is never a creature', () => {
  const withClip = () => ({ ...scene(), tok_9: { imagePath: CLIP, x: 700, y: 0, tags: [CLIP_TAG] } })

  it('is swept off the map when a cast is aimed, untracked', () => {
    const fake = fakeAtlas(withClip(), { clips: true })
    const aim = aimStrike(asApp(fake.app({ vault: vault() })), CHARACTER, null)
    expect(aim.kind).toBe('ready')
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
    expect(fake.tracking).toEqual(['untracked'])
  })

  // Read before the sweep could take it: the filter alone keeps it out.
  it('is no target, even on an Atlas whose store cannot remove it', () => {
    const fake = fakeAtlas(withClip())
    const aim = aimStrike(asApp(fake.app()), CHARACTER, null)
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    expect(aim.targets.map(t => t.id)).toEqual(['a'])
  })

  it('answers no pick on the map', () => {
    const fake = fakeAtlas(withClip())
    const aim = aimStrike(asApp(fake.app()), CHARACTER, null)
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    const picked: string[] = []
    aim.pickOnMap(id => picked.push(id))
    fake.select('tok_9')
    fake.select('a')
    expect(picked).toEqual(['a'])
  })
})

describe('an area’s clip', () => {
  const AREA = { shape: 'circle', origin: 'point', sizeFeet: 20 } as unknown as Parameters<typeof aimArea>[2]

  it('fills the placed area, and is gone before it settles', async () => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    const aim = aimArea(asApp(fake.app({ vault: vault() })), CHARACTER, AREA, { look: 'fire', color: '#ec7500', clip: CLIP })
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    let settled = false
    void aim.playClip({ shape: 'circle', points: [{ x: 420, y: 0 }, { x: 980, y: 0 }] }).then(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.added[0]).toMatchObject({ x: 420, y: 0, rotation: 0, imagePath: CLIP })
    await vi.advanceTimersByTimeAsync(CLIP_FALLBACK_MS)
    expect(settled).toBe(true)
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
  })

  it('settles at once with no clip', async () => {
    const fake = fakeAtlas(scene(), { clips: true })
    const aim = aimArea(asApp(fake.app({ vault: vault() })), CHARACTER, AREA, { look: 'fire', color: '#ec7500' })
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    await aim.playClip({ shape: 'circle', points: [{ x: 420, y: 0 }, { x: 980, y: 0 }] })
    expect(fake.added).toEqual([])
  })
})

describe('the library the picker browses', () => {
  const folderTree = {
    path: 'JB2A',
    children: [
      { path: 'JB2A/Generic', children: [{ path: 'JB2A/Generic/Impact_01.webm', extension: 'webm' }] },
      { path: 'JB2A/notes.md', extension: 'md' },
    ],
  }
  const app = (folders: Record<string, unknown>) =>
    asApp({
      vault: {
        getFolderByPath: (path: string) => folders[path] ?? null,
        getFileByPath: (path: string) => ({ path }),
        getResourcePath: (file: { path: string }) => `app://local/${file.path}`,
      },
    })

  it('walks the named folder, and offers its clips', () => {
    const library = vaultClipLibrary(app({ JB2A: folderTree }), () => 'JB2A/')
    expect(library.list().map(e => e.path)).toEqual(['JB2A/Generic/Impact_01.webm'])
    expect(library.imageUrl('JB2A/x.webp')).toBe('app://local/JB2A/x.webp')
  })

  it('offers nothing for a folder that is not there, or the top of the vault', () => {
    expect(vaultClipLibrary(app({ JB2A: folderTree }), () => 'Missing').list()).toEqual([])
    expect(vaultClipLibrary(app({ '': folderTree, '/': folderTree }), () => '/').list()).toEqual([])
  })
})

describe('an overlapping volley on the fake 0.22 scene (MYDND-329)', () => {
  const DIR = 'JB2A_DnD5e/Library/Cantrip/Eldritch_Blast'
  const BLAST_30 = `${DIR}/EldritchBlast_01_Regular_Purple_30ft_1600x400.webm`
  const CLIP_MS = 4370

  function observeTrackedWrites(fake: ReturnType<typeof fakeAtlas>) {
    const snapshots: { kind: 'hp' | 'push' | 'condition'; clipsOnMap: boolean; measuresOnMap: number }[] = []
    let updates = 0
    let moves = 0
    let conditions = 0
    fake.store.subscribe(() => {
      const clipsOnMap = Object.values(fake.tokens).some(t => isClipToken(t))
      const measuresOnMap = Object.keys(fake.measures).length
      if (fake.updates.length > updates) {
        updates = fake.updates.length
        snapshots.push({ kind: 'hp', clipsOnMap, measuresOnMap })
      }
      if (fake.moves.length > moves) {
        moves = fake.moves.length
        snapshots.push({ kind: 'push', clipsOnMap, measuresOnMap })
      }
      if (fake.conditionWrites.length > conditions) {
        conditions = fake.conditionWrites.length
        snapshots.push({ kind: 'condition', clipsOnMap, measuresOnMap })
      }
    })
    return snapshots
  }

  it('overlaps four Eldritch Blast clips into ~1 clip + stagger and writes nothing tracked while a clip is on the map', async () => {
    vi.useFakeTimers()
    vi.spyOn(clipModel, 'clipShownMs').mockReturnValue(CLIP_MS)
    const fake = fakeAtlas(
      {
        m: { name: 'Mordecai Vane', notePath: NOTE, x: 0, y: 0 },
        a: {
          name: 'Archmage',
          statblockPath: 'bestiary/archmage.md',
          x: 840,
          y: 0,
          resources: { hp: { current: 170, max: 170 } },
        },
      },
      { clips: true, conditionDefinitions: [{ id: 'dnd5e-poisoned', name: 'Poisoned' }] },
    )
    const app = asApp(
      fake.app({
        vault: {
          getFileByPath: (path: string) => (path === BLAST_30 || path === 'bestiary/archmage.md' ? { path } : null),
          getFolderByPath: (path: string) => (path === DIR ? { children: [{ path: BLAST_30 }] } : null),
          cachedRead: () => Promise.resolve('```statblock\nname: Archmage\nac: 17\n```'),
        },
        metadataCache: { getFileCache: () => ({ frontmatter: { ac: 17 } }) },
      }),
    )
    const aim = ready(app, { delivery: 'beam', look: 'none', color: '#7852ee', clip: BLAST_30 })
    const snapshots = observeTrackedWrites(fake)
    const start = Date.now()
    // 4 beams: hit (10+11=21), miss (2+11=13), crit (20+11=31), hit (12+11=23)
    const faces = [10, 2, 20, 12]
    const shot = { id: 'a', label: 'Archmage', ac: aim.acOf('a') }
    let settled = false
    const volleyPromise = fireShots({
      spell: 'Eldritch Blast',
      shots: [shot, shot, shot, shot],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve({ total: (faces.shift() ?? 10) + 11, modifier: 11 }),
      rollDamage: formula => Promise.resolve({ total: formula === '2d10' ? 12 : 6 }),
      play: (id, miss) => aim.play(id, miss) ?? undefined,
      hurt: (id, strikes) => aim.hurt(id, strikes),
      push: id => aim.push(id, 10),
      condition: { conditions: ['poisoned'], save: null },
      inflict: (id, conds) => aim.inflict(id, conds),
      staggerMs: VOLLEY_STAGGER_MS,
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
    }).then(v => {
      settled = true
      return v
    })

    // After 3 staggers (1200 ms), all 4 clips are on the map simultaneously and zero tracked writes have landed.
    await vi.advanceTimersByTimeAsync(VOLLEY_STAGGER_MS * 3)
    expect(fake.added).toHaveLength(4)
    expect(Object.values(fake.tokens).filter(t => isClipToken(t))).toHaveLength(4)
    expect(snapshots).toEqual([])
    expect(settled).toBe(false)

    // 1 ms before the 4th clip expires: beam 4 still present, still zero tracked writes.
    await vi.advanceTimersByTimeAsync(CLIP_MS - 1)
    expect(Object.values(fake.tokens).filter(t => isClipToken(t))).toHaveLength(1)
    expect(snapshots).toEqual([])
    expect(settled).toBe(false)

    // Final millisecond: last clip clears, then HP, pushes and condition land cleanly.
    await vi.advanceTimersByTimeAsync(1)
    const volley = await volleyPromise
    const elapsed = Date.now() - start

    expect(elapsed).toBe(VOLLEY_STAGGER_MS * 3 + CLIP_MS) // 5570 ms, vs 4 * 4370 = 17480 ms sequential
    expect(volley).toMatchObject({
      shots: 4,
      hits: 3,
      criticals: 1,
      misses: 1,
      damage: 24,
      wounds: { Archmage: { current: 146, max: 170 } },
      pushes: { Archmage: { feet: 30, stop: null } },
    })
    expect(fake.tokens.a.resources).toEqual({ hp: { current: 146, max: 170 } })
    expect(fake.moves).toHaveLength(3)
    expect(fake.conditionWrites).toEqual([{ tokenIds: ['a'], conditionId: 'dnd5e-poisoned', active: true }])
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
    expect(fake.measures).toEqual({})
    // Non-vacuous undo safety: every tracked write happened with zero clips and zero measures on the map.
    expect(snapshots).toHaveLength(7)
    expect(snapshots.every(s => !s.clipsOnMap && s.measuresOnMap === 0)).toBe(true)
    expect(snapshots.map(s => s.kind)).toEqual(['hp', 'hp', 'hp', 'push', 'push', 'push', 'condition'])
  })

  it('waits for an accepted Shield circle and deflected miss clip before a later hit writes (MYDND-329)', async () => {
    vi.useFakeTimers()
    vi.spyOn(clipModel, 'clipShownMs').mockReturnValue(CLIP_MS)
    const fake = fakeAtlas(
      {
        m: { name: 'Mordecai Vane', notePath: NOTE, x: 0, y: 0 },
        a: {
          name: 'Archmage',
          statblockPath: 'bestiary/archmage.md',
          x: 840,
          y: 0,
          resources: { hp: { current: 170, max: 170 } },
        },
      },
      { clips: true },
    )
    const app = asApp(
      fake.app({
        vault: {
          getFileByPath: (path: string) => (path === BLAST_30 || path === 'bestiary/archmage.md' ? { path } : null),
          getFolderByPath: (path: string) => (path === DIR ? { children: [{ path: BLAST_30 }] } : null),
          cachedRead: () => Promise.resolve('```statblock\nname: Archmage\nac: 17\n```'),
        },
        metadataCache: { getFileCache: () => ({ frontmatter: { ac: 17 } }) },
      }),
    )
    const aim = ready(app, { delivery: 'beam', look: 'none', color: '#7852ee', clip: BLAST_30 })
    const snapshots = observeTrackedWrites(fake)
    // Beam 1 hits 19 vs AC 17 -> Shield accepted (+5 -> 22); Beam 2 crits past Shield.
    const faces = [8, 20]
    const shot = { id: 'a', label: 'Archmage', ac: aim.acOf('a') }
    const volleyPromise = fireShots({
      spell: 'Eldritch Blast',
      shots: [shot, shot],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve({ total: (faces.shift() ?? 10) + 11, modifier: 11 }),
      rollDamage: () => Promise.resolve({ total: 14 }),
      play: (id, miss) => aim.play(id, miss) ?? undefined,
      hurt: (id, strikes) => aim.hurt(id, strikes),
      push: id => aim.push(id, 10),
      react: hit =>
        Promise.resolve({
          accepted: true,
          name: 'Shield',
          bonus: 5,
          untilNextTurn: true,
          settled: aim.playReaction(hit.targetId, SHIELD_DEFAULT_LOOK) ?? undefined,
        }),
      staggerMs: VOLLEY_STAGGER_MS,
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
    })

    await vi.advanceTimersByTimeAsync(VOLLEY_STAGGER_MS + CLIP_MS)
    const volley = await volleyPromise

    expect(volley).toMatchObject({
      hits: 1,
      criticals: 1,
      misses: 1,
      damage: 14,
      blocked: ['Archmage blocked with Shield'],
      wounds: { Archmage: { current: 156, max: 170 } },
      pushes: { Archmage: { feet: 10, stop: null } },
    })
    expect(fake.drawn.some(m => m.shape === 'circle')).toBe(true)
    expect(fake.added).toHaveLength(2)
    expect(snapshots).toHaveLength(2)
    expect(snapshots.every(s => !s.clipsOnMap && s.measuresOnMap === 0)).toBe(true)
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
    expect(fake.measures).toEqual({})
  })
})

describe('a clip’s length, read off the map’s own document (MYDND-463)', () => {
  /** The map with a `<video>` to measure by: `answers` says, per cast, how long the clip is or that it never loads. */
  const measured = (path: string, answers: (number | 'never')[]) => {
    vi.useFakeTimers()
    const fake = fakeAtlas(scene(), { clips: true })
    const app = asApp(fake.app({ vault: { ...vault([path]), getResourcePath: () => 'app://clip' } }))
    let asked = 0
    const doc = fake.leaf.view.serviceManager!.getRendererService().getRenderer().getAppInstance().canvas!.ownerDocument
    doc.createElement = ((): unknown => {
      const answer = answers[asked]
      asked += 1
      return {
        duration: answer,
        load: () => {},
        removeAttribute: () => {},
        addEventListener: (type: string, heard: () => void) => {
          if (type === 'loadedmetadata' && answer !== 'never') setTimeout(heard, 10)
        },
      }
    }) as unknown as typeof doc.createElement
    /** One cast to its end: how long the clip stood on the map. */
    const shownFor = async (): Promise<number> => {
      let gone = false
      const before = fake.added.length
      void ready(app, { ...effect('on-target'), clip: path }).play('a')?.then(() => (gone = true))
      while (fake.added.length === before) await vi.advanceTimersByTimeAsync(10)
      const start = Date.now()
      while (!gone) await vi.advanceTimersByTimeAsync(10)
      return Date.now() - start
    }
    return { shownFor, asked: () => asked }
  }

  it('is measured again after a cast it was not ready for, then kept', async () => {
    const { shownFor, asked } = measured('fx/slow.webm', ['never', 7])
    expect(await shownFor()).toBeCloseTo(CLIP_FALLBACK_MS, -2)
    expect(await shownFor()).toBeCloseTo(clipModel.clipShownMs(7), -2)
    expect(await shownFor()).toBeCloseTo(clipModel.clipShownMs(7), -2)
    expect(asked()).toBe(2)
    expect(clipModel.clipShownMs(7)).not.toBe(CLIP_FALLBACK_MS)
  })

  it('is read once for a clip that has loaded and has none', async () => {
    const { shownFor, asked } = measured('fx/endless.webm', [Infinity])
    await shownFor()
    await shownFor()
    expect(asked()).toBe(1)
  })
})
