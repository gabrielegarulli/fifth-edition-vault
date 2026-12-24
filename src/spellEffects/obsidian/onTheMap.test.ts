import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App } from 'obsidian'

import { fakeAtlas, type FakeAtlasOptions } from '../../test-support/atlasScene.stub.test'
import type { RawToken } from '../model/beam'
import { parseSpellArea } from '../model/area'
import type { SceneEffect } from '../model/sceneEffect'

/**
 * Nothing of ours is left on a map (MYDND-463), against the fake scene. Being
 * turned off is for good, as the plugin's is, so every test here loads the
 * modules anew. What this cannot prove is that Obsidian calls us: that wants
 * the real app.
 */

const NOTE = 'characters/Mordecai Vane.md'
const CHARACTER = { name: 'Mordecai Vane', notePath: NOTE }
const CLIP = 'JB2A_DnD5e/Library/Generic/Impact/Impact_01_Regular_Blue_400x400.webm'
const LINE: SceneEffect = { delivery: 'beam', look: 'lightning', color: '#086ddd' }
const FIREBALL = parseSpellArea(
  'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
  '150 feet',
)!

const scene = (): Record<string, RawToken & Record<string, unknown>> => ({
  m: { name: 'Mordecai Vane', notePath: NOTE, x: 0, y: 0 },
  a: { name: 'Archmage', x: 840, y: 0 },
})

/** The plugin over one open map: `unload` is Obsidian turning it off, `closeTab` the map's tab closing. */
async function plugged(options: FakeAtlasOptions = {}) {
  vi.resetModules()
  const [onTheMap, bridge, areas, overlay, pixi, sceneModule] = await Promise.all([
    import('./onTheMap'),
    import('./bridge'),
    import('./areaBridge'),
    import('./movementOverlay'),
    import('./pixiFx'),
    import('./scene'),
  ])
  const fake = fakeAtlas(scene(), options)
  const leaves = [fake.leaf]
  let layoutChanged = (): void => {}
  const app = fake.app({
    vault: { getFileByPath: (path: string) => (path === CLIP ? { path } : null) },
    workspace: {
      getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? leaves : []),
      on: (_: string, heard: () => void) => {
        layoutChanged = heard
        return {}
      },
    },
  }) as unknown as App
  const cleanups: (() => unknown)[] = []
  onTheMap.registerMapCleanup({ app, registerEvent: () => {}, register: run => void cleanups.push(run) })

  const aimed = (effect: SceneEffect) => {
    const aim = bridge.aimSpell(app, CHARACTER, effect, '120 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    return aim
  }
  const area = () => {
    const aim = areas.aimArea(app, CHARACTER, FIREBALL, { look: 'fire', color: '#ec7500' }, '150 feet')
    if (aim.kind !== 'ready') throw new Error(aim.kind)
    return aim
  }
  return {
    app,
    fake,
    aimed,
    area,
    overlay,
    play: () => pixi.playSpellFx(sceneModule.atlasTab(app)!, { shape: 'single', type: 'force', types: ['force'], caster: { x: 70, y: 70 }, aim: { x: 910, y: 70 }, hits: [{ x: 910, y: 70 }] }),
    unload: () => cleanups.forEach(run => run()),
    changeLayout: () => layoutChanged(),
    closeTab: () => {
      leaves.length = 0
      layoutChanged()
    },
  }
}

const settledBy = (run: Promise<unknown> | null) => {
  const seen = { done: false }
  void run?.then(() => (seen.done = true))
  return seen
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('turning the plugin off (MYDND-463)', () => {
  it('takes the movement range down, with its listeners', async () => {
    const { app, fake, overlay, unload } = await plugged()
    const onClear = vi.fn()
    expect(overlay.showMovementRange(app, CHARACTER, { mode: 'walk', speed: 30, onClear }).kind).toBe('shown')
    expect([fake.listening(), fake.listeningForKeys()]).toEqual([1, 1])
    unload()
    expect(onClear).toHaveBeenCalledTimes(1)
    expect([fake.listening(), fake.listeningForKeys()]).toEqual([0, 0])
  })

  it('stops a pick, so the next click on the map answers nothing', async () => {
    const { fake, aimed, unload } = await plugged()
    const [done, stopped] = [vi.fn(), vi.fn()]
    aimed(LINE).pickOnMap(done, stopped)
    unload()
    fake.select('a')
    expect(stopped).toHaveBeenCalledTimes(1)
    expect(done).not.toHaveBeenCalled()
  })

  it('stops a placement and takes its preview off', async () => {
    const { fake, area, unload } = await plugged()
    const [onConfirm, onCancel] = [vi.fn(), vi.fn()]
    area().placeOnMap({ keep: false, onConfirm, onCancel })
    fake.move(400, 0)
    expect(Object.keys(fake.measures)).toHaveLength(1)
    unload()
    fake.click(400, 0)
    expect(Object.keys(fake.measures)).toHaveLength(0)
    expect(fake.listeningForPointers()).toBe(0)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('takes an effect, a bolt, a clip and a passing template down at once, and lets each cast finish', async () => {
    const { fake, aimed, area, play, unload } = await plugged({ pixi: true, clips: true })
    const effect = settledBy(play())
    const bolt = settledBy(aimed(LINE).play('a'))
    const clip = settledBy(aimed({ ...LINE, delivery: 'on-target', clip: CLIP }).play('a'))
    area().placeAtCaster(false)
    await vi.advanceTimersByTimeAsync(0)
    expect([fake.pixi!.layers().length, Object.keys(fake.measures).length, fake.added.length]).toEqual([1, 2, 1])

    unload()
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.pixi!.layers()).toHaveLength(0)
    expect(fake.pixi!.running()).toBe(0)
    expect(fake.measures).toEqual({})
    expect(Object.keys(fake.tokens)).toEqual(['m', 'a'])
    expect([effect.done, bolt.done, clip.done]).toEqual([true, true, true])
    // Each write was off the undo history, and none is made again when its timer would have run.
    expect(fake.tracking.every(t => t === 'untracked')).toBe(true)
    const writes = fake.tracking.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.tracking).toHaveLength(writes)
  })

  it('leaves a template the GM chose to keep', async () => {
    const { fake, area, unload } = await plugged()
    area().placeAtCaster(true)
    unload()
    expect(Object.keys(fake.measures)).toHaveLength(1)
  })

  it('draws nothing more for a volley it caught halfway', async () => {
    const { app, fake, aimed, overlay, play, unload } = await plugged({ pixi: true, clips: true })
    const aim = aimed(LINE)
    const clipped = aimed({ ...LINE, delivery: 'on-target', clip: CLIP })
    unload()
    expect(play()).toBeNull()
    const later = [settledBy(aim.play('a')), settledBy(clipped.play('a'))]
    await vi.advanceTimersByTimeAsync(0)
    expect(later.map(l => l.done)).toEqual([true, true])
    expect([fake.pixi!.layers().length, fake.drawn.length, fake.added.length]).toEqual([0, 0, 0])
    expect(overlay.showMovementRange(app, CHARACTER, { mode: 'walk', speed: 30 })).toEqual({ kind: 'none' })
  })

  it('takes the rest down where one of them throws', async () => {
    const { app, fake, overlay, aimed, unload } = await plugged()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    overlay.showMovementRange(app, CHARACTER, {
      mode: 'walk',
      speed: 30,
      onClear: () => {
        throw new Error('the sheet has gone')
      },
    })
    const stopped = vi.fn()
    aimed(LINE).pickOnMap(vi.fn(), stopped)
    unload()
    expect(stopped).toHaveBeenCalledTimes(1)
    expect(fake.listening()).toBe(0)
  })
})

describe('closing the map’s tab (MYDND-463)', () => {
  it('takes down the movement range and a waiting pick, and their key listeners', async () => {
    const { app, fake, overlay, aimed, closeTab } = await plugged()
    const [onClear, stopped] = [vi.fn(), vi.fn()]
    overlay.showMovementRange(app, CHARACTER, { mode: 'walk', speed: 30, onClear })
    aimed(LINE).pickOnMap(vi.fn(), stopped)
    expect(fake.listeningForKeys()).toBe(2)
    closeTab()
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(stopped).toHaveBeenCalledTimes(1)
    expect(fake.listeningForKeys()).toBe(0)
  })

  it('leaves both alone when the layout changes round an open map', async () => {
    const { app, fake, overlay, aimed, changeLayout } = await plugged()
    overlay.showMovementRange(app, CHARACTER, { mode: 'walk', speed: 30 })
    const done = vi.fn()
    aimed(LINE).pickOnMap(done)
    changeLayout()
    fake.select('a')
    expect(done).toHaveBeenCalledExactlyOnceWith('a')
    expect(fake.listeningForKeys()).toBe(1)
  })
})

describe('stopping a pick or a placement by what it answered (MYDND-463)', () => {
  it('stops it once, and does nothing once it is over', async () => {
    const { fake, aimed, area } = await plugged()
    const [done, stopped] = [vi.fn(), vi.fn()]
    const stop = aimed(LINE).pickOnMap(done, stopped)
    fake.select('a')
    stop()
    expect(done).toHaveBeenCalledTimes(1)
    expect(stopped).not.toHaveBeenCalled()

    const [onConfirm, onCancel] = [vi.fn(), vi.fn()]
    const cancel = area().placeOnMap({ keep: false, onConfirm, onCancel })
    fake.click(400, 0)
    cancel()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
    expect(Object.keys(fake.measures)).toHaveLength(1)

    const again = area().placeOnMap({ keep: false, onConfirm, onCancel })
    again()
    again()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
