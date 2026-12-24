import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App } from 'obsidian'

import { INDEX_WAIT_MS, waitUntilIndexed } from './indexed'

/** Obsidian's vault and metadata cache, a file written before it is indexed. */
function fakeApp(files: string[], indexed: string[] = []) {
  const cache = new Set(indexed)
  const listeners = new Map<object, (file: { path: string }) => void>()
  const app = {
    vault: { getFileByPath: (path: string) => (files.includes(path) ? { path } : null) },
    metadataCache: {
      getFileCache: (file: { path: string }) => (cache.has(file.path) ? {} : null),
      on: (_event: string, fn: (file: { path: string }) => void) => {
        const ref = {}
        listeners.set(ref, fn)
        return ref
      },
      offref: (ref: object) => listeners.delete(ref),
    },
  } as unknown as App
  const index = (path: string) => {
    cache.add(path)
    for (const fn of [...listeners.values()]) fn({ path })
  }
  return { app, index, listeners }
}

/** What the promise has said so far: nothing, or its answer. */
async function answer(wait: Promise<boolean>): Promise<boolean | 'waiting'> {
  return Promise.race([wait, Promise.resolve().then(() => Promise.resolve()).then(() => 'waiting' as const)])
}

describe('waitUntilIndexed (MYDND-459)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not wait for notes the cache already holds, nor for none', async () => {
    const { app, listeners } = fakeApp(['a.md'], ['a.md'])
    expect(await waitUntilIndexed(app, ['a.md'])).toBe(true)
    expect(await waitUntilIndexed(app, [])).toBe(true)
    expect(listeners.size).toBe(0)
  })

  it('waits for the last of them, whatever else is indexed meanwhile', async () => {
    const { app, index, listeners } = fakeApp(['a.md', 'b.md'])
    const wait = waitUntilIndexed(app, ['a.md', 'b.md'])
    index('a.md')
    index('other.md')
    expect(await answer(wait)).toBe('waiting')
    index('b.md')
    expect(await wait).toBe(true)
    expect(listeners.size).toBe(0)
  })

  it('gives up after its time, and stops listening', async () => {
    const { app, listeners } = fakeApp(['a.md'])
    const wait = waitUntilIndexed(app, ['a.md'])
    vi.advanceTimersByTime(INDEX_WAIT_MS - 1)
    expect(await answer(wait)).toBe('waiting')
    vi.advanceTimersByTime(1)
    expect(await wait).toBe(false)
    expect(listeners.size).toBe(0)
  })
})
