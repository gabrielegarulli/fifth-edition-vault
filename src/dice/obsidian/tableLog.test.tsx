import type { App } from 'obsidian'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Notice } from '../../test-support/obsidian.stub.test'
import type { TableEntry } from './atlas'
import { registerTableLog } from './tableLog'

/** MYDND-435: one line per public roll of a player's, whoever's Atlas object is there. */

const entry = (over: Partial<TableEntry> = {}): TableEntry => ({
  kind: 'roll',
  id: 'e1',
  who: 'player-1',
  name: 'Phil',
  at: Date.UTC(2026, 11, 22, 20),
  flavor: 'Stealth',
  face: { name: 'Gibbs the Bold' },
  roll: { formula: '1d20+5', rolls: [{ die: 'd20', value: 14 }], modifiers: 5, total: 19 },
  ...over,
})

function chat() {
  const listeners = new Set<(entry: TableEntry) => void>()
  return {
    running: true,
    roll: vi.fn(),
    onEntry: (listener: (entry: TableEntry) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    listeners,
    say: (e: TableEntry) => listeners.forEach(l => l(e)),
  }
}

function plugin({ tokens = { t1: { name: 'Gibbs the Bold', statblockPath: 'characters/Gibbs.md' } } as Record<string, unknown>, campaign = 'heroes' as string | null, atlas = chat() as ReturnType<typeof chat> | null } = {}) {
  const state = { atlas }
  const changed: (() => void)[] = []
  const unload: (() => void)[] = []
  const lines: { campaign: string; text: string; character: string | null }[] = []
  const append = vi.fn((to: string, line: { text: string; character: string | null }): Promise<unknown> => {
    lines.push({ campaign: to, text: line.text, character: line.character })
    return Promise.resolve()
  })
  const app = {
    workspace: {
      onLayoutReady: (run: () => void) => run(),
      on: (_name: string, run: () => void) => (changed.push(run), {}),
      getLeavesOfType: () => [{ view: { atlasStore: { getState: () => ({ objects: { tokens } }) } } }],
    },
    vault: { getFileByPath: (path: string) => (path === 'characters/Gibbs.md' ? { basename: 'Gibbs' } : null) },
    metadataCache: { getFileCache: () => ({ frontmatter: { name: 'Gibbs' } }) },
    plugins: {
      plugins: {
        get 'atlas-vtt'() {
          return state.atlas ? { tableChat: state.atlas } : undefined
        },
      },
    },
  } as unknown as App
  registerTableLog({ app, registerEvent: () => undefined, register: run => unload.push(run) }, { append, campaign: () => campaign })
  return { state, lines, append, change: () => changed.forEach(run => run()), unload: () => unload.forEach(run => run()) }
}

beforeEach(() => {
  Notice.shown.length = 0
})

describe('the table’s rolls in the session log', () => {
  it('writes one line, under the character behind the token', () => {
    const t = plugin()
    t.state.atlas!.say(entry())
    expect(t.lines).toEqual([{ campaign: 'heroes', text: 'Stealth: 14 + 5 = 19', character: 'Gibbs' }])
  })

  it('writes it once, though a reaction sends it again', () => {
    const t = plugin()
    t.state.atlas!.say(entry())
    t.state.atlas!.say(entry())
    expect(t.lines).toHaveLength(1)
  })

  it('names the token where it is no note’s, or two notes’, and the player where there is none', () => {
    const t = plugin({ tokens: { a: { name: 'Wolf', statblockPath: 'characters/Gibbs.md' }, b: { name: 'Wolf', statblockPath: 'b.md' } } })
    t.state.atlas!.say(entry({ face: { name: 'Wolf' } }))
    t.state.atlas!.say(entry({ id: 'e2', face: { name: 'Nobody' } }))
    t.state.atlas!.say(entry({ id: 'e3', face: undefined }))
    expect(t.lines.map(l => l.character)).toEqual(['Wolf', 'Nobody', 'Phil'])
  })

  it('writes nothing for the GM, a whisper, or no campaign', () => {
    const t = plugin()
    t.state.atlas!.say(entry({ who: 'gm' }))
    t.state.atlas!.say(entry({ mode: 'gm' }))
    const none = plugin({ campaign: null })
    none.state.atlas!.say(entry())
    expect([...t.lines, ...none.lines]).toEqual([])
  })

  it('finds an Atlas that loads late, and follows one that is reloaded', () => {
    const t = plugin({ atlas: null })
    const first = chat()
    t.state.atlas = first
    t.change()
    t.change()
    expect(first.listeners.size).toBe(1)
    const second = chat()
    t.state.atlas = second
    t.change()
    expect(first.listeners.size).toBe(0)
    second.say(entry())
    expect(t.lines).toHaveLength(1)
    t.unload()
    expect(second.listeners.size).toBe(0)
  })

  it('says so when the log cannot be written', async () => {
    const t = plugin()
    t.append.mockRejectedValueOnce(new Error('the block does not parse'))
    t.state.atlas!.say(entry())
    await vi.waitFor(() => expect(Notice.shown.some(m => m.includes('does not parse'))).toBe(true))
  })
})
