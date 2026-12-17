import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp, EventRef } from 'obsidian'

import { ObsidianProvider } from '../../obsidian/ObsidianContext'
import { detachVaultJournal } from '../../obsidian/vaultJournal'
import { bumpVaultGeneration } from './generationBus'
import { useCatalogRows, useVaultGeneration, type VaultWatch } from './useVaultGeneration'

type Handler = (...args: unknown[]) => void

function emitter() {
  const listeners = new Map<EventRef, { event: string; fn: Handler }>()
  let nextId = 1
  return {
    on(event: string, fn: Handler): EventRef {
      const ref = { id: nextId++ } as unknown as EventRef
      listeners.set(ref, { event, fn })
      return ref
    },
    offref(ref: EventRef): void {
      listeners.delete(ref)
    },
    trigger(event: string, ...args: unknown[]): void {
      for (const { event: e, fn } of [...listeners.values()]) {
        if (e === event) fn(...args)
      }
    },
    count: (event?: string) =>
      [...listeners.values()].filter(l => event === undefined || l.event === event).length,
  }
}

function fakeApp(options: { layoutReady?: boolean } = {}) {
  const metadataCache = emitter()
  const vault = emitter()
  const workspace = { ...emitter(), layoutReady: options.layoutReady === true }
  const app = {
    metadataCache,
    vault,
    workspace,
  } as unknown as ObsidianApp
  return { app, metadataCache, vault, workspace }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useVaultGeneration (MYDND-339)', () => {
  it('skips log/-only batches by default while { includeLog: true } receives them', () => {
    vi.useFakeTimers()
    const { app, metadataCache } = fakeApp()

    function Probe() {
      const normal = useVaultGeneration()
      const withLog = useVaultGeneration({ includeLog: true })
      return (
        <div>
          <span data-testid="normal">{normal}</span>
          <span data-testid="withLog">{withLog}</span>
        </div>
      )
    }

    render(
      <ObsidianProvider app={app}>
        <Probe />
      </ObsidianProvider>,
    )

    act(() => {
      metadataCache.trigger('changed', { path: 'log/Disposable Heroes/2026-12-09.md' })
      vi.advanceTimersByTime(300)
    })

    expect(screen.getByTestId('normal').textContent).toBe('0')
    expect(screen.getByTestId('withLog').textContent).toBe('1')

    // A non-log change still bumps both.
    act(() => {
      metadataCache.trigger('changed', { path: 'characters/Mordecai.md' })
      vi.advanceTimersByTime(300)
    })

    expect(screen.getByTestId('normal').textContent).toBe('1')
    expect(screen.getByTestId('withLog').textContent).toBe('2')
  })

  it('scopes useCatalogRows against a watched catalog and still bumps on wildcards', () => {
    vi.useFakeTimers()
    const { app, metadataCache } = fakeApp()
    let reads = 0
    const spellWatch: VaultWatch = {
      watchesPath: path => path.startsWith('spells/') || path.startsWith('Homebrew/'),
    }

    function Probe() {
      const rows = useCatalogRows(() => {
        reads += 1
        return [reads]
      }, spellWatch)
      return <span data-testid="reads">{rows[0]}</span>
    }

    render(
      <ObsidianProvider app={app}>
        <Probe />
      </ObsidianProvider>,
    )
    expect(reads).toBe(1)

    // Editing a character or roll log must not rebuild the spell catalog.
    act(() => {
      metadataCache.trigger('changed', { path: 'characters/Mordecai.md' })
      metadataCache.trigger('changed', { path: 'log/Campaign/2026-12-09.md' })
      vi.advanceTimersByTime(300)
    })
    expect(reads).toBe(1)

    // Editing a spell note or homebrew note rebuilds it.
    act(() => {
      metadataCache.trigger('changed', { path: 'spells/fireball.md' })
      vi.advanceTimersByTime(300)
    })
    expect(reads).toBe(2)

    act(() => {
      metadataCache.trigger('changed', { path: 'Homebrew/Custom Spell.md' })
      vi.advanceTimersByTime(300)
    })
    expect(reads).toBe(3)

    // Wildcard signals (`resolved` before the app settles, bare `changed`, and
    // `bumpVaultGeneration`) always rebuild. This app's layout is never ready,
    // so its `resolved` never stops counting (MYDND-370 is below).
    act(() => {
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
    expect(reads).toBe(4)

    act(() => {
      metadataCache.trigger('changed')
      vi.advanceTimersByTime(300)
    })
    expect(reads).toBe(5)

    act(() => bumpVaultGeneration())
    expect(reads).toBe(6)
  })

  it('shares one Obsidian watcher per app across mounted hooks, kept after they unmount until the plugin unloads (MYDND-374)', () => {
    const { app, metadataCache, vault } = fakeApp()

    function Consumer() {
      useVaultGeneration()
      return null
    }

    const { unmount } = render(
      <ObsidianProvider app={app}>
        <Consumer />
        <Consumer />
        <Consumer />
        <Consumer />
      </ObsidianProvider>,
    )

    expect(metadataCache.count('changed')).toBe(1)
    expect(metadataCache.count('resolved')).toBe(1)
    expect(vault.count('create')).toBe(1)
    expect(vault.count('delete')).toBe(1)
    expect(vault.count('rename')).toBe(1)

    unmount()

    // The vault journal stays, so a catalog's cache hears a change made while
    // no page is mounted; `onunload` detaches it.
    expect(metadataCache.count()).toBe(2)
    expect(vault.count()).toBe(3)
    detachVaultJournal(app)
    expect(metadataCache.count()).toBe(0)
    expect(vault.count()).toBe(0)
  })
})

/**
 * Obsidian sends `changed` and then a path-less `resolved` for every edit after
 * the initial load. The tests above send `changed` alone, which is why they
 * passed while the real app rebuilt every catalog on each roll (MYDND-370).
 */
describe('useVaultGeneration and resolved (MYDND-370)', () => {
  const spellWatch: VaultWatch = { watchesPath: path => path.startsWith('spells/') }

  function spellProbe() {
    const counter = { reads: 0 }
    function Probe() {
      const rows = useCatalogRows(() => {
        counter.reads += 1
        return [counter.reads]
      }, spellWatch)
      return <span>{rows[0]}</span>
    }
    return { counter, Probe }
  }

  /** One edit as Obsidian reports it: `changed` for the file, then `resolved`. */
  function edit(metadataCache: ReturnType<typeof emitter>, path: string) {
    act(() => {
      metadataCache.trigger('changed', { path })
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
  }

  it('a log/ append and a character edit, each followed by resolved, do not rebuild the spell catalog', () => {
    vi.useFakeTimers()
    const { app, metadataCache } = fakeApp({ layoutReady: true })
    const { counter, Probe } = spellProbe()
    render(
      <ObsidianProvider app={app}>
        <Probe />
      </ObsidianProvider>,
    )
    expect(counter.reads).toBe(1)

    // Startup: the cache settles once, and that does rebuild.
    act(() => {
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
    expect(counter.reads).toBe(2)

    edit(metadataCache, 'log/Campaign/2026-12-14.md')
    edit(metadataCache, 'characters/Mordecai.md')
    expect(counter.reads).toBe(2)

    // The positive control: a spell edit, sent the same way, still rebuilds.
    edit(metadataCache, 'spells/fireball.md')
    expect(counter.reads).toBe(3)
  })

  it('resolved is a wildcard before layoutReady, paths or not, and through the first one after it', () => {
    vi.useFakeTimers()
    const { app, metadataCache, workspace } = fakeApp({ layoutReady: false })
    const { counter, Probe } = spellProbe()
    render(
      <ObsidianProvider app={app}>
        <Probe />
      </ObsidianProvider>,
    )
    expect(counter.reads).toBe(1)

    // Before the layout is ready, notes arrive from the persisted cache without
    // a `changed` each, so a batch naming only a character must still rebuild.
    edit(metadataCache, 'characters/Mordecai.md')
    expect(counter.reads).toBe(2)

    // The first `resolved` after layoutReady still counts, and settles the app.
    workspace.layoutReady = true
    act(() => {
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
    expect(counter.reads).toBe(3)

    act(() => {
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
    expect(counter.reads).toBe(3)
  })

  it('stays settled when the last subscriber unmounts and a new one attaches', () => {
    vi.useFakeTimers()
    const { app, metadataCache } = fakeApp({ layoutReady: true })
    const first = spellProbe()
    const { unmount } = render(
      <ObsidianProvider app={app}>
        <first.Probe />
      </ObsidianProvider>,
    )
    act(() => {
      metadataCache.trigger('resolved')
      vi.advanceTimersByTime(300)
    })
    expect(first.counter.reads).toBe(2)
    unmount()
    expect(metadataCache.count()).toBe(2)

    const second = spellProbe()
    render(
      <ObsidianProvider app={app}>
        <second.Probe />
      </ObsidianProvider>,
    )
    expect(second.counter.reads).toBe(1)
    edit(metadataCache, 'log/Campaign/2026-12-14.md')
    expect(second.counter.reads).toBe(1)
  })
})
