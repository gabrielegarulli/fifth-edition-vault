import { parse } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { TFile, TFolder, type App, type EventRef } from 'obsidian'

import { createCompendium } from '../../compendium/model/compendium'
import { DEFAULT_NOTE_FOLDERS } from '../model/folders'
import { rulesSource } from '../model/rulesFolder'
import { bumpVaultGeneration } from '../ui/hooks/generationBus'
import { ObsidianVaultSource } from './source'
import { detachVaultJournal, vaultJournal } from './vaultJournal'

/**
 * The journal over a host `App` and the catalogs that cache against it
 * (MYDND-374), through the real `ObsidianVaultSource`. The vault is a few
 * `TFolder`s and `TFile`s with a `getFileCache` that counts its calls, which is
 * what a walk of a folder costs in Obsidian, and what `e2e/vaultWatcher.spec.ts`
 * counts in the real app.
 */
function emitter() {
  const listeners = new Map<EventRef, { event: string; fn: (...args: unknown[]) => void }>()
  return {
    on(event: string, fn: (...args: unknown[]) => void): EventRef {
      const ref = {} as EventRef
      listeners.set(ref, { event, fn })
      return ref
    },
    offref(ref: EventRef): void {
      listeners.delete(ref)
    },
    trigger(event: string, ...args: unknown[]): void {
      for (const { event: e, fn } of [...listeners.values()]) if (e === event) fn(...args)
    },
    count: () => listeners.size,
  }
}

function fakeApp(files: Record<string, Record<string, unknown>>) {
  const folders = new Map<string, TFolder>()
  const folder = (path: string): TFolder => {
    let found = folders.get(path)
    if (!found) {
      found = Object.assign(new TFolder(), { path, children: [] as unknown[] })
      folders.set(path, found)
      const slash = path.lastIndexOf('/')
      if (slash > 0) (folder(path.slice(0, slash)) as unknown as { children: unknown[] }).children.push(found)
    }
    return found
  }
  const fileCaches = new Map<string, Record<string, unknown>>()
  const add = (path: string, frontmatter: Record<string, unknown>): void => {
    fileCaches.set(path, frontmatter)
    const slash = path.lastIndexOf('/')
    const name = path.slice(slash + 1)
    const file = Object.assign(new TFile(), { path, basename: name.replace(/\.md$/, ''), extension: 'md' })
    ;(folder(path.slice(0, slash)) as unknown as { children: unknown[] }).children.push(file)
  }
  for (const [path, fm] of Object.entries(files)) add(path, fm)

  const counter = { reads: 0 }
  const metadataCache = {
    ...emitter(),
    getFileCache(file: { path: string }) {
      counter.reads += 1
      const frontmatter = fileCaches.get(file.path)
      return frontmatter ? { frontmatter } : null
    },
  }
  const vault = { ...emitter(), getFolderByPath: (path: string) => folders.get(path) ?? null }
  const workspace = { layoutReady: true }
  const app = { metadataCache, vault, workspace } as unknown as App
  return { app, metadataCache, vault, counter, add }
}

const spell = (title: string) => ({ title, level: 1, tags: ['spell'] })

let apps: App[] = []
afterEach(() => {
  for (const app of apps) detachVaultJournal(app)
  apps = []
})

function setup() {
  const fake = fakeApp({
    'spells/light.md': spell('Light'),
    'spells/haste.md': spell('Haste'),
    'characters/Mordecai.md': { title: 'Mordecai' },
  })
  apps.push(fake.app)
  const spells = createCompendium(
    rulesSource(new ObsidianVaultSource(fake.app), () => ({ ...DEFAULT_NOTE_FOLDERS, rulesRoot: '' })),
    parse,
  ).spells
  return { ...fake, spells }
}

describe('the vault journal over an App (MYDND-374)', () => {
  it('lets a catalog read its folder once until a note under it changes', () => {
    const { spells, metadataCache, counter } = setup()
    expect(spells.list().map(r => r.id)).toEqual(['haste', 'light'])
    // Startup: the first `resolved` after layoutReady counts, and settles.
    metadataCache.trigger('resolved')
    spells.list()
    const afterFirst = counter.reads
    expect(afterFirst).toBeGreaterThan(0)

    spells.list()
    spells.hidden()
    spells.byId('light')
    expect(counter.reads).toBe(afterFirst)

    // A character edit, then Obsidian's `resolved` behind it: still cached.
    metadataCache.trigger('changed', { path: 'characters/Mordecai.md' })
    metadataCache.trigger('resolved')
    spells.list()
    expect(counter.reads).toBe(afterFirst)

    // The positive control: a spell edit re-reads.
    metadataCache.trigger('changed', { path: 'spells/light.md' })
    spells.list()
    expect(counter.reads).toBeGreaterThan(afterFirst)
  })

  it('misses no change made while nothing is mounted, a create included', () => {
    const { spells, vault, add } = setup()
    spells.list()
    // No hook, no page: the journal alone is listening.
    add('spells/fireball.md', spell('Fireball'))
    vault.trigger('create', { path: 'spells/fireball.md' })
    expect(spells.byId('fireball')?.name).toBe('Fireball')
  })

  it('records both paths of a rename, and a folder-setting bump as everything, immediately', () => {
    const { app, vault } = setup()
    const journal = vaultJournal(app)!
    const gen = journal.generation()
    vault.trigger('rename', { path: 'Homebrew/ward.md' }, 'drafts/ward.md')
    expect(journal.since(gen)).toEqual(new Set(['Homebrew/ward.md', 'drafts/ward.md']))

    const seen: Array<[readonly string[] | null, boolean]> = []
    const unsubscribe = journal.subscribe((paths, immediate) => seen.push([paths, immediate]))
    bumpVaultGeneration()
    unsubscribe()
    expect(seen).toEqual([[null, true]])
  })

  it('takes resolved as everything until the layout has settled once, then ignores it', () => {
    const fake = fakeApp({})
    apps.push(fake.app)
    ;(fake.app.workspace as { layoutReady: boolean }).layoutReady = false
    const journal = vaultJournal(fake.app)!

    let gen = journal.generation()
    fake.metadataCache.trigger('resolved')
    expect(journal.since(gen)).toBe('all')

    ;(fake.app.workspace as { layoutReady: boolean }).layoutReady = true
    gen = journal.generation()
    fake.metadataCache.trigger('resolved')
    expect(journal.since(gen)).toBe('all')

    gen = journal.generation()
    fake.metadataCache.trigger('resolved')
    expect(journal.generation()).toBe(gen)
  })

  it('is one journal per App, attached once, and detached by detachVaultJournal', () => {
    const { app, metadataCache, vault } = setup()
    new ObsidianVaultSource(app).changes()
    expect(vaultJournal(app)).toBe(vaultJournal(app))
    expect(metadataCache.count()).toBe(2)
    expect(vault.count()).toBe(3)
    detachVaultJournal(app)
    expect(metadataCache.count()).toBe(0)
    expect(vault.count()).toBe(0)
  })

  it('caches nothing for a host it cannot listen to', () => {
    const source = new ObsidianVaultSource({} as App)
    const changes = source.changes()
    const gen = changes.generation()
    expect(changes.generation()).not.toBe(gen)
    expect(changes.since(gen)).toBe('all')
  })
})
