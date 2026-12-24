import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App } from 'obsidian'

import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { clearMovementRange, showMovementRange } from './movementOverlay'

const NOTE = 'characters/Lyra.md'
const CHARACTER = { name: 'Lyra', notePath: NOTE }

const asApp = (app: unknown): App => app as App

afterEach(() => {
  clearMovementRange()
})

describe('showMovementRange (runtime Atlas bridge)', () => {
  it('degrades gracefully when Atlas is absent, no map is open, or the character has no token', () => {
    expect(showMovementRange({} as App, CHARACTER, { mode: 'walk', speed: 30 })).toEqual({ kind: 'none' })
    expect(
      showMovementRange(asApp({ workspace: { getLeavesOfType: () => [] } }), CHARACTER, { mode: 'walk', speed: 30 }),
    ).toEqual({ kind: 'none' })

    const fake = fakeAtlas({ other: { name: 'Goblin', x: 70, y: 70 } })
    expect(showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'walk', speed: 30 })).toEqual({ kind: 'no-caster' })
  })

  it('reports no-speed when speed is 0 without touching the store', () => {
    const fake = fakeAtlas({ l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70 } })
    expect(showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'walk', speed: 0 })).toEqual({ kind: 'no-speed' })
    expect(fake.moves).toEqual([])
    expect(fake.drawn).toEqual([])
    expect(fake.tracking).toEqual([])
  })

  it('computes move and Dash cells from Atlas scene objects without writing to Atlas undo history', () => {
    const fake = fakeAtlas(
      { l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70 } },
      {
        cell: 140,
        state: {
          objects: {
            tokens: { l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70 } },
            walls: { w1: { type: 'solid', p1: { x: 140, y: -1000 }, p2: { x: 140, y: 1000 } } },
            mapFeatures: {
              mud: {
                polygon: [
                  { x: -140, y: -1000 },
                  { x: 0, y: -1000 },
                  { x: 0, y: 1000 },
                  { x: -140, y: 1000 },
                ],
                terrain: { difficult: true },
              },
            },
          },
        },
      },
    )

    const out = showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'walk', speed: 10 })
    expect(out.kind).toBe('shown')
    if (out.kind !== 'shown') return
    expect(out.moveCells).toBeGreaterThan(0)
    expect(out.dashCells).toBeGreaterThan(0)
    // Nothing written to Atlas' store or undo stack.
    expect(fake.moves).toEqual([])
    expect(fake.updates).toEqual([])
    expect(fake.drawn).toEqual([])
    expect(fake.tracking).toEqual([])
    // Wall at x = 140 kept col 1 unreachable.
    expect(out.result.cells.some(c => c.col >= 1)).toBe(false)
    // Mud at col -1 cost 10 ft instead of 5 ft.
    expect(out.result.cells.find(c => c.col === -1 && c.row === 0)).toMatchObject({ cost: 10, difficult: true })
  })

  // MYDND-409. A corridor one square wide, so past the other token is only through it.
  it('goes through an ally or a downed enemy, by the token\'s side, size and conditions', () => {
    const past = (other: Record<string, unknown>, frontmatter?: Record<string, unknown>, lyra: Record<string, unknown> = {}) => {
      const tokens = {
        l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70, ...lyra },
        other: { name: 'Other', statblockPath: 'other.md', x: 210, y: 70, ...other },
      }
      const wall = (y: number) => ({ type: 'solid', p1: { x: -1000, y }, p2: { x: 1000, y } })
      const fake = fakeAtlas(tokens, { cell: 140, state: { objects: { tokens, walls: { a: wall(0), b: wall(140) } } } })
      const app = fake.app({
        vault: { getFileByPath: (path: string) => ({ path }) },
        metadataCache: { getFileCache: (file: { path: string }) => (file.path === 'other.md' ? { frontmatter } : null) },
      })
      const out = showMovementRange(asApp(app), CHARACTER, { mode: 'walk', speed: 30, includeDash: false })
      if (out.kind !== 'shown') throw new Error(out.kind)
      const cost = (col: number) => out.result.cells.find(c => c.col === col && c.row === 0)?.cost ?? null
      expect(cost(1)).toBeNull()
      return cost(2)
    }
    expect(past({})).toBeNull()
    expect(past({ side: 'players' })).toBe(10)
    expect(past({ vision: { enabled: true } })).toBe(10)
    expect(past({}, { vc_ddb_id: 'local:1' })).toBe(10)
    expect(past({ conditions: ['dnd5e-unconscious'] })).toBe(15)
    expect(past({ conditions: ['dnd5e-prone'] })).toBeNull()
    expect(past({}, { size: 'Tiny' })).toBe(10)
    expect(past({}, { size: 'Huge' })).toBe(15)
    // A character the GM has put on the other side is no ally of those players.
    expect(past({ vision: { enabled: true } }, undefined, { side: 'opponents' })).toBeNull()
  })

  it('clears on Escape, on token movement, or when replaced by another highlight', () => {
    const fake = fakeAtlas({ l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70 } })
    const onClear1 = vi.fn()
    const out1 = showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'walk', speed: 30, onClear: onClear1 })
    expect(out1.kind).toBe('shown')
    expect(fake.listening()).toBe(1)
    expect(fake.listeningForKeys()).toBe(1)

    // Escape clears it and removes listeners.
    fake.press('Escape')
    expect(onClear1).toHaveBeenCalledTimes(1)
    expect(fake.listening()).toBe(0)
    expect(fake.listeningForKeys()).toBe(0)

    // Showing again and moving the token clears it automatically.
    const onClear2 = vi.fn()
    showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'fly', speed: 50, onClear: onClear2 })
    expect(fake.listening()).toBe(1)
    ;(fake.store.getState().moveToken as (id: string, x: number, y: number) => void)('l', 210, 70)
    expect(onClear2).toHaveBeenCalledTimes(1)
    expect(fake.listening()).toBe(0)

    // Opening a second highlight replaces and clears the first.
    const onClear3 = vi.fn()
    const onClear4 = vi.fn()
    showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'walk', speed: 30, onClear: onClear3 })
    showMovementRange(asApp(fake.app()), CHARACTER, { mode: 'fly', speed: 50, onClear: onClear4 })
    expect(onClear3).toHaveBeenCalledTimes(1)
    expect(onClear4).not.toHaveBeenCalled()
    clearMovementRange()
    expect(onClear4).toHaveBeenCalledTimes(1)
  })
})
