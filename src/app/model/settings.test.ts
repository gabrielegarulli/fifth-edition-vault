import { describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS, mergeSettings, NO_CHANGES, SettingsStore } from './settings'
import { sameValue } from '../../platform'

/**
 * A fake plugin host's `data.json` (MYDND-377): `loadData` and `saveData` over
 * one JSON string, as Obsidian's are over the file. `external` is another
 * device's save arriving by sync; `saves` counts this device's own.
 */
function fakeDisk(initial: unknown) {
  let file: string | null = initial === null ? null : JSON.stringify(initial)
  const disk = {
    saves: 0,
    read: (): Record<string, unknown> => JSON.parse(file ?? 'null') as Record<string, unknown>,
    external: (data: unknown) => {
      file = data === null ? null : JSON.stringify(data)
    },
  }
  const store = new SettingsStore({
    load: async () => JSON.parse(file ?? 'null') as unknown,
    save: async settings => {
      disk.saves += 1
      file = JSON.stringify(settings)
    },
  })
  return { disk, store }
}

const stored = {
  activeCampaignId: 'the-sunless-citadel',
  look: { theme: 'vault', embers: true },
  folders: { rulesRoot: 'rules', campaigns: 'campaigns' },
  clipsFolder: 'clips',
}

describe('SettingsStore.reload (MYDND-377)', () => {
  it('picks up another device’s folders and look, and a later unrelated save keeps them', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()

    // Another device moves the rules folder and switches to Parchment.
    disk.external({
      ...disk.read(),
      look: { ...(disk.read().look as object), theme: 'parchment' },
      folders: { ...(disk.read().folders as object), rulesRoot: 'compendium' },
    })
    const changes = await store.reload()

    expect(changes).toEqual({ look: true, campaign: false, folders: true })
    expect(store.current.look.theme).toBe('parchment')
    expect(store.current.folders.rulesRoot).toBe('compendium')

    // This device then changes something else entirely.
    await store.set({ clipsFolder: 'my-clips' })

    const file = disk.read() as { look: { theme: string }; folders: { rulesRoot: string }; clipsFolder: string }
    expect(file.look.theme).toBe('parchment')
    expect(file.folders.rulesRoot).toBe('compendium')
    expect(file.clipsFolder).toBe('my-clips')
  })

  it('reports a changed campaign, and the character folder as a folder change', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()

    disk.external({ ...disk.read(), activeCampaignId: 'tomb-of-annihilation', ddb: { folder: 'party' } })

    expect(await store.reload()).toEqual({ look: false, campaign: true, folders: true })
    expect(store.current.activeCampaignId).toBe('tomb-of-annihilation')
    expect(store.current.ddb.folder).toBe('party')
    // The rest of the D&D Beyond group still has its defaults under the merge.
    expect(store.current.ddb.tokenFolder).toBe(DEFAULT_SETTINGS.ddb.tokenFolder)
  })

  it('changes and notifies nothing when the file says what this device already has', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()
    const before = store.current

    // This device's own save echoing back, keys in another order.
    const { clipsFolder, ...rest } = disk.read()
    disk.external({ clipsFolder, ...rest })

    expect(await store.reload()).toEqual(NO_CHANGES)
    expect(store.current).toBe(before)
    expect(disk.saves).toBe(0)
  })

  it('keeps the objects of the slices the file left alone', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()
    const { look, pages, ddb } = store.current

    disk.external({ ...disk.read(), folders: { rulesRoot: 'compendium' } })
    await store.reload()

    // So the look's `useSyncExternalStore` is not handed a new snapshot.
    expect(store.current.look).toBe(look)
    expect(store.current.pages).toBe(pages)
    expect(store.current.ddb).toBe(ddb)
  })

  it('keeps what this device has when the file is gone or not an object', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()
    const before = store.current

    disk.external(null)
    expect(await store.reload()).toEqual(NO_CHANGES)
    disk.external(['not', 'settings'])
    expect(await store.reload()).toEqual(NO_CHANGES)

    expect(store.current).toBe(before)
    expect(store.current.activeCampaignId).toBe('the-sunless-citadel')
  })

  it('never writes the file itself', async () => {
    const { disk, store } = fakeDisk(stored)
    await store.load()
    disk.external({ ...disk.read(), clipsFolder: 'elsewhere' })
    await store.reload()
    expect(disk.saves).toBe(0)
  })
})

describe('mergeSettings', () => {
  it('reads a file the same through load and reload', async () => {
    const legacy = { ...stored, look: undefined, vaultLook: true, embers: true }
    const loaded = fakeDisk(legacy)
    await loaded.store.load()

    const reloaded = fakeDisk({})
    await reloaded.store.load()
    reloaded.disk.external(legacy)
    await reloaded.store.reload()

    expect(reloaded.store.current).toEqual(loaded.store.current)
    expect(loaded.store.current).toEqual(mergeSettings(legacy))
  })

  it('reads the look’s two older keys once and drops them', () => {
    const merged = mergeSettings({ vaultLook: true, embers: true }) as unknown as Record<string, unknown>
    expect(merged.look).toMatchObject({ theme: 'vault', embers: true })
    expect('vaultLook' in merged).toBe(false)
    expect('embers' in merged).toBe(false)
  })

  it('is the defaults for a fresh install', () => {
    expect(mergeSettings(null)).toEqual({ ...DEFAULT_SETTINGS, menu: undefined })
  })
})

describe('sameValue', () => {
  it('ignores key order and undefined keys, and not values', () => {
    expect(sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false)
    expect(sameValue([1, 2], [2, 1])).toBe(false)
    expect(sameValue({ a: [] }, { a: {} })).toBe(false)
  })
})
