import type { App } from 'obsidian'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TableEntry } from './atlas'
import { ENTRY_WAIT_MS, rollAtTable, type TableRoll } from './table'

/**
 * MYDND-432. The shapes are Atlas 0.24.0's, as its log handed them over at a
 * real table on 2026-12-22.
 */

const KEEP = { dice: [{ count: 1, sides: 20 }], advantage: { kind: 'keep' }, disadvantage: { kind: 'keep' }, crit: 'natural' }

const entry = (over: Partial<TableEntry> = {}): TableEntry => ({
  kind: 'roll',
  id: 'e1',
  who: 'gm',
  flavor: 'Stealth',
  roll: { rolls: [{ die: 'd20', value: 14 }], modifiers: 5, total: 19 },
  ...over,
})

function atlas({
  running = true,
  tokens = { t1: { statblockPath: 'characters/Ana.md' } } as Record<string, unknown>,
  shared = ['t1'],
  set = KEEP as unknown,
  entries = [entry()],
  reason = null as string | null,
} = {}) {
  const listeners = new Set<(entry: TableEntry) => void>()
  const rolled: Record<string, unknown>[] = []
  const tableChat = {
    get running() {
      return running
    },
    roll: vi.fn((roll: { speaker: string }) => {
      if (reason) return Promise.resolve({ ok: false, reason })
      if (!shared.includes(roll.speaker)) return Promise.resolve({ ok: false, reason: 'speaker' })
      rolled.push(roll)
      for (const e of entries) for (const l of [...listeners]) l(e)
      return Promise.resolve({ ok: true })
    }),
    onEntry: (listener: (entry: TableEntry) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const view = {
    atlasStore: { getState: () => ({ objects: { tokens } }) },
    serviceManager: { getToolController: () => ({ getDiceTool: () => ({ rollDice: vi.fn(), rollingDice: () => set }) }) },
  }
  const app = {
    workspace: { getLeavesOfType: () => [{ view }] },
    plugins: { plugins: { 'atlas-vtt': { tableChat } } },
  } as unknown as App
  return { app, rolled, listeners, tableChat }
}

const STEALTH: TableRoll = { label: 'Stealth', notePath: 'characters/Ana.md', groups: [{ qty: 1, sides: 20 }], modifier: 5, advantage: null }
const ADVANTAGE: TableRoll = { ...STEALTH, groups: [{ qty: 1, sides: 20 }, { qty: 1, sides: 20 }], advantage: 'advantage' }
const pair = (kept: number, dropped: number, over = {}) =>
  entry({ roll: { rolls: [{ die: 'd20', value: dropped, dropped: true }, { die: 'd20', value: kept }], modifiers: 5, total: kept + 5, ...over } })

beforeEach(() => {
  vi.useFakeTimers()
  // Node has no `window`, whose timers these are.
  vi.stubGlobal('window', globalThis)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a roll at the table', () => {
  it('is public, named, and made by the character’s token; its faces come from the log', async () => {
    const t = atlas()
    expect(await rollAtTable(t.app, STEALTH)).toEqual({ thrown: true, faces: [[14]] })
    expect(t.rolled).toEqual([{ formula: '1d20+5', mode: 'public', flavor: 'Stealth', speaker: 't1' }])
    expect(t.listeners.size).toBe(0)
  })

  it('writes advantage last, and hands the engine both dice', async () => {
    const t = atlas({ entries: [pair(17, 4, { advantage: 'advantage' })] })
    expect(await rollAtTable(t.app, ADVANTAGE)).toEqual({ thrown: true, faces: [[17], [4]] })
    expect(t.rolled[0].formula).toBe('1d20+5 adv')
    const d = atlas({ entries: [pair(4, 17)] })
    expect(await rollAtTable(d.app, { ...ADVANTAGE, advantage: 'disadvantage' })).toEqual({ thrown: true, faces: [[4], [17]] })
    expect(d.rolled[0].formula).toBe('1d20+5 dis')
  })

  it('takes no one else’s roll for its own', async () => {
    const other = (over: Partial<TableEntry>) => entry({ roll: { rolls: [{ die: 'd20', value: 1 }], modifiers: 5, total: 6 }, ...over })
    const t = atlas({
      entries: [
        other({ who: 'player-1' }),
        other({ flavor: 'Perception' }),
        other({ mode: 'gm' }),
        other({ kind: 'chat' }),
        other({ roll: { rolls: [{ die: 'd6', value: 1 }], modifiers: 5, total: 6 } }),
        entry(),
      ],
    })
    expect(await rollAtTable(t.app, STEALTH)).toEqual({ thrown: true, faces: [[14]] })
  })

  it('tries each of the character’s tokens until one is on the shared scene', async () => {
    const tokens = { t0: { statblockPath: 'characters/Bob.md' }, t1: { statblockPath: 'characters/Ana.md' }, t2: { notePath: 'characters/Ana.md' } }
    const t = atlas({ tokens, shared: ['t2'] })
    expect(await rollAtTable(t.app, STEALTH)).toMatchObject({ thrown: true })
    expect(t.tableChat.roll.mock.calls.map(([r]) => r.speaker)).toEqual(['t1', 't2'])
  })

  it.each([
    ['no table runs', { running: false }, STEALTH],
    ['the character has no token', { tokens: {} }, STEALTH],
    ['its token is on another scene', { shared: [] }, STEALTH],
    ['Atlas refuses the roll', { reason: 'roll' }, STEALTH],
    ['the dice set does not keep a d20 for advantage', { set: { ...KEEP, advantage: { kind: 'die' } } }, ADVANTAGE],
    ['it is too long for one formula', {}, { ...STEALTH, groups: Array.from({ length: 12 }, () => ({ qty: 1, sides: 6 })) }],
  ])('throws nothing where %s', async (_name, state, roll) => {
    const t = atlas(state)
    expect(await rollAtTable(t.app, roll)).toEqual({ thrown: false })
    expect(t.rolled).toEqual([])
  })

  it('throws nothing in an Atlas without a table log', async () => {
    expect(await rollAtTable({ workspace: { getLeavesOfType: () => [] } } as unknown as App, STEALTH)).toEqual({ thrown: false })
  })

  it('says it threw where the log never tells, so nobody throws it again', async () => {
    const t = atlas({ entries: [] })
    const roll = rollAtTable(t.app, STEALTH)
    await vi.advanceTimersByTimeAsync(ENTRY_WAIT_MS)
    expect(await roll).toEqual({ thrown: true, faces: null })
    expect(t.listeners.size).toBe(0)
  })
})
