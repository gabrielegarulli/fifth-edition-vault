import type { Plugin } from 'obsidian'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { COUNTERS_STAMP_KEY } from '../store/atlasCounters'
import { registerAtlasCounterFold } from './atlasCounterFold'
import type { NoteStoresHost } from './noteStores'

/** MYDND-436: the listener that folds a press as Atlas writes it. */

const fold = vi.hoisted(() => vi.fn<(path: string) => Promise<void>>())
vi.mock('./noteStores', () => ({ characterNoteStores: () => ({ foldAtlasCounters: fold }) }))

type Changed = (file: { path: string; basename: string }, text: string, cache: { frontmatter?: Record<string, unknown> }) => void

function listen(): (used: number, stamped?: number) => void {
  let changed: Changed = () => {}
  const plugin = {
    app: { metadataCache: { on: (_: string, handler: Changed) => ((changed = handler), {}) } },
    registerEvent: () => {},
  } as unknown as Plugin
  registerAtlasCounterFold(plugin, {} as NoteStoresHost)
  return (used, stamped = 0) =>
    changed({ path: 'characters/Mira.md', basename: 'Mira' }, '', {
      frontmatter: { slots: [{ name: '1st level', max: 4, used }], [COUNTERS_STAMP_KEY]: [`slots ${stamped} 1st level`] },
    })
}

describe('registerAtlasCounterFold', () => {
  beforeEach(() => {
    fold.mockReset().mockResolvedValue(undefined)
  })

  it('folds a press, and hears nothing in the write that answers it', () => {
    const changed = listen()
    changed(1)
    expect(fold).toHaveBeenCalledExactlyOnceWith('characters/Mira.md')
    changed(1, 1)
    expect(fold).toHaveBeenCalledTimes(1)
  })

  it('folds the same press again once the last one was taken in', () => {
    const changed = listen()
    changed(1)
    changed(1, 1)
    changed(0, 0)
    changed(1)
    expect(fold).toHaveBeenCalledTimes(2)
  })

  it('never writes twice for a press that will not fold, and says so once', async () => {
    fold.mockRejectedValue(new Error('The `vault-vitals` block cannot be read'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const changed = listen()
    changed(1)
    changed(1)
    await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(1))
    expect(fold).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })
})
