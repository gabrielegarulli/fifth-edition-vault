import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp, EventRef } from 'obsidian'

import { ObsidianProvider } from '../../obsidian/ObsidianContext'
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

function fakeApp() {
  const metadataCache = emitter()
  const vault = emitter()
  const app = {
    metadataCache,
    vault,
    workspace: emitter(),
  } as unknown as ObsidianApp
  return { app, metadataCache, vault }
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

    // Wildcard signals (`resolved`, bare `changed`, and `bumpVaultGeneration`) always rebuild.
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

  it('shares one Obsidian watcher per app across mounted hooks and detaches when empty', () => {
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

    expect(metadataCache.count()).toBe(0)
    expect(vault.count()).toBe(0)
  })
})
