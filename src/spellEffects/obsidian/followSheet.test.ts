import type { App } from 'obsidian'
import { describe, expect, it, vi } from 'vitest'

import { registerTokensFollowSheets, type WearSheet } from './followSheet'

/** MYDND-437: a character's token on the map shows the hit points its sheet does. */

const GIBBS = 'characters/Gibbs.md'
const GOBLIN = 'bestiary/goblin.md'

interface Hp {
  current: number
  max: number
}
interface Token {
  statblockPath?: string
  notePath?: string
  x?: number
  resources: Record<string, Hp>
}

const sheet = (damage: number, { max = 18, more = '' } = {}): string =>
  ['---', 'vc_ddb_id: "local:gibbs"', '---', '```charsheet', 'name: Gibbs', `hp: { max: ${max}, current: ${max} }`, '```', '```vault-vitals', `hp: { damage: ${damage}, temp: 0 }`, more, '```'].join('\n')

const token = (path: string, current: number, max: number): Token => ({ statblockPath: path, resources: { hp: { current, max } } })

/** A map as Atlas keeps one: every write makes a new `tokens` object only where a token changed. */
function openMap(tokens: Record<string, Token>, mapPath = 'maps/cave.map') {
  const listeners = new Set<() => void>()
  const tracked: boolean[] = []
  let quiet = false
  const state = {
    mapPath,
    objects: { tokens },
    updateToken(id: string, change: Partial<Token>) {
      tracked.push(!quiet)
      set({ ...state.objects.tokens, [id]: { ...state.objects.tokens[id]!, ...change } })
    },
  }
  const set = (next: Record<string, Token>, path = state.mapPath): void => {
    state.mapPath = path
    state.objects = { tokens: next }
    listeners.forEach(l => l())
  }
  const store = {
    getState: () => state,
    subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    temporal: {
      getState: () => ({
        untracked: <T,>(write: () => T): T => {
          quiet = true
          try {
            return write()
          } finally {
            quiet = false
          }
        },
      }),
    },
  }
  return {
    leaf: { view: { atlasStore: store } },
    listeners,
    tracked,
    set,
    hp: (id: string) => state.objects.tokens[id]?.resources.hp,
    tokens: () => state.objects.tokens,
  }
}

const plugin = (notes: Record<string, string>, ...maps: ReturnType<typeof openMap>[]) =>
  wearing(sheet => Promise.resolve(sheet), notes, ...maps)

/** The plugin, with what laying the worn gear over a sheet does. */
function wearing(wear: WearSheet, notes: Record<string, string>, ...maps: ReturnType<typeof openMap>[]) {
  let layout = (): void => undefined
  let heard: (file: unknown, text: string, cache: unknown) => void = () => undefined
  const unload: (() => void)[] = []
  const open = [...maps]
  const frontmatter = (path: string) => (notes[path]?.includes('vc_ddb_id') ? { vc_ddb_id: 'local:gibbs' } : { type: 'monster' })
  const cachedRead = vi.fn((file: { path: string }) => Promise.resolve(notes[file.path]!))
  const app = {
    workspace: {
      onLayoutReady: (run: () => void) => run(),
      on: (_name: string, run: () => void) => ((layout = run), {}),
      getLeavesOfType: () => open.map(m => m.leaf),
    },
    vault: { getFileByPath: (path: string) => (path in notes ? { path } : null), cachedRead },
    metadataCache: {
      getFileCache: (file: { path: string }) => ({ frontmatter: frontmatter(file.path) }),
      on: (_name: string, run: typeof heard) => ((heard = run), {}),
    },
  } as unknown as App
  registerTokensFollowSheets({ app, registerEvent: () => undefined, register: run => unload.push(run) }, wear)
  return {
    open,
    cachedRead,
    layout: () => layout(),
    unload: () => unload.forEach(run => run()),
    /** The note written, and Obsidian's word of it. */
    write(path: string, text: string) {
      notes[path] = text
      heard({ path }, text, { frontmatter: frontmatter(path) })
    },
  }
}

/** The note reads are promises. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('a map that opens', () => {
  it('brings a character’s token level with its sheet, outside the undo history', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    plugin({ [GIBBS]: sheet(4) }, map)
    await settle()
    expect(map.hp('a')).toEqual({ current: 14, max: 18 })
    expect(map.tracked).toEqual([false])
  })

  it('never reads or touches a monster', async () => {
    const map = openMap({ g: token(GOBLIN, 3, 7) })
    const { cachedRead, write } = plugin({ [GOBLIN]: '```statblock\nname: Goblin\nhp: 7\n```' }, map)
    await settle()
    write(GOBLIN, '```statblock\nname: Goblin\nhp: 7\nac: 15\n```')
    await settle()
    expect(map.hp('g')).toEqual({ current: 3, max: 7 })
    expect(cachedRead).not.toHaveBeenCalled()
  })

  it('is found when it opens later, and let go when it closes', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    const p = plugin({ [GIBBS]: sheet(4) })
    p.open.push(map)
    p.layout()
    await settle()
    expect(map.hp('a')?.current).toBe(14)
    p.open.length = 0
    p.layout()
    expect(map.listeners.size).toBe(0)
  })

  it('looks again at another map in the same tab, though a copied map keeps its tokens’ ids', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    plugin({ [GIBBS]: sheet(4) }, map)
    await settle()
    map.set({ a: token(GIBBS, 18, 18) }, 'maps/cave copy.map')
    await settle()
    expect(map.hp('a')?.current).toBe(14)
  })
})

describe('a sheet that changes', () => {
  it('moves every token of the character, on every open map, and keeps their other resources', async () => {
    const one = openMap({ a: { ...token(GIBBS, 18, 18), resources: { hp: { current: 18, max: 18 }, ki: { current: 1, max: 3 } } } })
    const two = openMap({ b: { notePath: GIBBS, resources: { hp: { current: 18, max: 18 } } }, g: token(GOBLIN, 3, 7) })
    const { write } = plugin({ [GIBBS]: sheet(0), [GOBLIN]: '' }, one, two)
    await settle()
    write(GIBBS, sheet(5))
    await settle()
    expect(one.tokens().a?.resources).toEqual({ hp: { current: 13, max: 18 }, ki: { current: 1, max: 3 } })
    expect(two.hp('b')?.current).toBe(13)
    expect(two.hp('g')?.current).toBe(3)
  })

  it('leaves a token the GM has set by hand until the hit points themselves change', async () => {
    const map = openMap({ a: token(GIBBS, 14, 18) })
    const { write } = plugin({ [GIBBS]: sheet(4) }, map)
    await settle()
    map.set({ a: token(GIBBS, 9, 18) })
    write(GIBBS, sheet(4, { more: 'slots: { "1": 1 }' }))
    await settle()
    expect(map.hp('a')?.current).toBe(9)
    write(GIBBS, sheet(6))
    await settle()
    expect(map.hp('a')?.current).toBe(12)
  })

  it('reaches the new hit points after a level, whichever of Atlas and us hears first', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    const { write } = plugin({ [GIBBS]: sheet(0) }, map)
    await settle()
    write(GIBBS, sheet(0, { max: 25 }))
    // Atlas raises the maximum a moment later, and keeps the current.
    map.set({ a: token(GIBBS, 18, 25) })
    await settle()
    expect(map.hp('a')).toEqual({ current: 25, max: 25 })
  })

  it('wins over a read that began before it', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    const { write } = plugin({ [GIBBS]: sheet(4) }, map)
    write(GIBBS, sheet(10))
    await settle()
    expect(map.hp('a')?.current).toBe(8)
  })
})

describe('a token placed', () => {
  it('starts from the sheet, and a drag reads nothing', async () => {
    const map = openMap({})
    const { cachedRead } = plugin({ [GIBBS]: sheet(4) }, map)
    map.set({ a: token(GIBBS, 18, 18) })
    await settle()
    expect(map.hp('a')?.current).toBe(14)
    cachedRead.mockClear()
    for (let x = 0; x < 20; x++) map.set({ a: { ...map.tokens().a!, x } })
    await settle()
    expect(cachedRead).not.toHaveBeenCalled()
  })
})

describe('what is worn (MYDND-449)', () => {
  /** An amulet worth 7 hit points, on every sheet. */
  const amulet: WearSheet = async s => ({ ...s, hp: { ...s.hp!, max: s.hp!.max + 7 } })

  it('counts, when the token appears and when the note changes', async () => {
    const map = openMap({ a: token(GIBBS, 25, 25) })
    const { write } = wearing(amulet, { [GIBBS]: sheet(18) }, map)
    await settle()
    expect(map.hp('a')?.current).toBe(7)
    write(GIBBS, sheet(20))
    await settle()
    expect(map.hp('a')?.current).toBe(5)
  })

  it('leaves the bare hit points where the items cannot be read', async () => {
    const map = openMap({ a: token(GIBBS, 18, 18) })
    wearing(() => Promise.reject(new Error('gone')), { [GIBBS]: sheet(4) }, map)
    await settle()
    expect(map.hp('a')?.current).toBe(14)
  })

  it('shows the newest change, though an older one took longer to read', async () => {
    const waiting: (() => void)[] = []
    let held = false
    const slow: WearSheet = s => (held ? new Promise(resolve => waiting.push(() => resolve(s))) : Promise.resolve(s))
    const map = openMap({ a: token(GIBBS, 18, 18) })
    const { write } = wearing(slow, { [GIBBS]: sheet(0) }, map)
    await settle()
    held = true
    write(GIBBS, sheet(4))
    write(GIBBS, sheet(10))
    await settle()
    waiting[1]!()
    await settle()
    expect(map.hp('a')?.current).toBe(8)
    waiting[0]!()
    await settle()
    expect(map.hp('a')?.current).toBe(8)
  })
})

it('stops with the plugin', () => {
  const map = openMap({ a: token(GIBBS, 18, 18) })
  const { unload } = plugin({ [GIBBS]: sheet(0) }, map)
  expect(map.listeners.size).toBe(1)
  unload()
  expect(map.listeners.size).toBe(0)
})
