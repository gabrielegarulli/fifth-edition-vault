import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import type { Catalog, CatalogRow, Detail } from '../../model/catalog'
import { ObsidianProvider } from '../../obsidian/ObsidianContext'
import { ReadFailed } from '../DetailPane'
import { bumpVaultGeneration } from './generationBus'
import { useDetail } from './useDetail'
import { useDetails } from './useDetails'

/**
 * A note that cannot be read (MYDND-459): it is said, it never passes for a
 * note with nothing in it, and it is read again when the vault changes.
 */

type Read = (id: string) => Promise<string>

/** A catalog of whatever `read` answers, and how often each note was read. */
function catalogOf(read: Read) {
  const reads: string[] = []
  const catalog = {
    byId: (id: string) => ({ id, name: id, path: `things/${id}.md` }),
    detail: async (id: string): Promise<Detail<unknown>> => {
      reads.push(id)
      return { id, prose: await read(id), fence: null }
    },
    watchesPath: (path: string) => path.startsWith('things/'),
  } as unknown as Catalog<CatalogRow, unknown>
  return { catalog, reads }
}

function fakeApp() {
  const listeners: Array<(file: { path: string }) => void> = []
  const quiet = { on: () => ({}), offref: () => {} }
  const app = {
    workspace: quiet,
    vault: quiet,
    metadataCache: {
      ...quiet,
      on: (event: string, fn: (file: { path: string }) => void) => {
        if (event === 'changed') listeners.push(fn)
        return {}
      },
    },
  } as unknown as ObsidianApp
  return { app, changed: (path: string) => listeners.forEach(fn => fn({ path })) }
}

function One({ catalog, id }: { catalog: Catalog<CatalogRow, unknown>; id: string }) {
  const { detail, loading, error } = useDetail(catalog, id)
  return (
    <>
      <output>{loading ? 'loading' : 'ready'}</output>
      {error ? <ReadFailed error={error} /> : <p data-testid="text">{detail?.prose ?? 'none'}</p>}
    </>
  )
}

function Many({ catalog, ids }: { catalog: Catalog<CatalogRow, unknown>; ids: string[] }) {
  const { details, loading, error } = useDetails(catalog, ids)
  return (
    <>
      <output>{loading ? 'loading' : 'ready'}</output>
      {error ? <ReadFailed error={error} /> : null}
      <p data-testid="text">{[...details].map(([id, d]) => `${id}=${d?.prose}`).join(' ')}</p>
    </>
  )
}

const settle = () => act(async () => {})
const text = () => screen.getByTestId('text').textContent
const state = () => screen.getByRole('status').textContent

describe('useDetail on a note that cannot be read', () => {
  it('says which note and why, stays loading, and reads it again when the vault changes', async () => {
    let broken = true
    const { catalog } = catalogOf(() => (broken ? Promise.reject(new Error('EBUSY')) : Promise.resolve('hello')))
    const { app } = fakeApp()
    render(<ObsidianProvider app={app}><One catalog={catalog} id="a" /></ObsidianProvider>)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Could not read things/a.md: EBUSY. Report code ZPTUR6.')
    expect(state()).toBe('loading')

    broken = false
    act(() => bumpVaultGeneration())
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(text()).toBe('hello')
    expect(state()).toBe('ready')
  })
})

describe('useDetail on an open note that changes', () => {
  it('reads it again for its own change only, with the old text up until the new is in', async () => {
    vi.useFakeTimers()
    try {
      const answers: Array<(prose: string) => void> = []
      const { catalog, reads } = catalogOf(() => new Promise(resolve => answers.push(resolve)))
      const { app, changed } = fakeApp()
      render(<ObsidianProvider app={app}><One catalog={catalog} id="a" /></ObsidianProvider>)
      await act(async () => answers[0]('first'))
      expect(text()).toBe('first')

      changed('things/b.md')
      changed('log/a.md')
      await act(async () => vi.advanceTimersByTime(1000))
      expect(reads).toEqual(['a'])

      changed('things/a.md')
      await act(async () => vi.advanceTimersByTime(1000))
      expect(reads).toEqual(['a', 'a'])
      expect(text()).toBe('first')
      expect(state()).toBe('ready')
      await act(async () => answers[1]('second'))
      expect(text()).toBe('second')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('useDetails with one note that cannot be read', () => {
  it('keeps the others, names the one, and stays loading until it is read', async () => {
    let broken = true
    const { catalog } = catalogOf(id => (id === 'b' && broken ? Promise.reject(new Error('EBUSY')) : Promise.resolve(id.toUpperCase())))
    const { app } = fakeApp()
    render(<ObsidianProvider app={app}><Many catalog={catalog} ids={['a', 'b', 'c']} /></ObsidianProvider>)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Could not read things/b.md: EBUSY. Report code EWS27Y.')
    expect(text()).toBe('a=A c=C')
    expect(state()).toBe('loading')

    broken = false
    act(() => bumpVaultGeneration())
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(text()).toBe('a=A b=B c=C')
    expect(state()).toBe('ready')
  })
})
