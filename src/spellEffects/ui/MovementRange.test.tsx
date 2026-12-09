import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { App } from 'obsidian'

import { NoRolls } from '../../dice/host'
import { ObsidianProvider } from '../../platform/host'
import { Notice } from '../../test-support/obsidian.stub.test'
import { effectiveSpeeds } from '../model/movement'
import { clearMovementRange } from '../obsidian/movementOverlay'
import { MovementRangeProvider, MovementSpeed } from './MovementRange'

const NOTE = 'characters/Lyra.md'
const CHARACTER = { name: 'Lyra', notePath: NOTE }

/** Builds a real DOM container + canvas + fake Atlas store/viewport for jsdom UI tests. */
function makeDomAtlas(tokens: Record<string, Record<string, unknown>> = { l: { name: 'Lyra', notePath: NOTE, x: 70, y: 70 } }) {
  const container = document.createElement('div')
  const hostCanvas = document.createElement('canvas')
  Object.defineProperty(hostCanvas, 'offsetParent', { value: container, configurable: true })
  Object.defineProperty(hostCanvas, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(hostCanvas, 'clientHeight', { value: 600, configurable: true })
  container.appendChild(hostCanvas)
  document.body.appendChild(container)

  const listeners = new Set<(s: Record<string, unknown>) => void>()
  const vpHandlers = new Map<string, Set<() => void>>()
  const viewport = {
    toScreen: (x: number, y: number) => ({ x, y }),
    on: (event: string, fn: () => void) => {
      let set = vpHandlers.get(event)
      if (!set) vpHandlers.set(event, (set = new Set()))
      set.add(fn)
    },
    off: (event: string, fn: () => void) => {
      vpHandlers.get(event)?.delete(fn)
    },
  }

  const state = (): Record<string, unknown> => ({
    objects: { tokens, walls: {}, mapFeatures: {} },
    grid: { type: 'square', size: 140, offsetX: 0, offsetY: 0 },
    moveToken(id: string, x: number, y: number) {
      tokens[id] = { ...tokens[id], x, y }
      for (const l of [...listeners]) l(state())
    },
  })
  const store = {
    getState: state,
    subscribe(listener: (s: Record<string, unknown>) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const leaf = {
    view: {
      atlasStore: store,
      serviceManager: {
        getRendererService: () => ({
          getRenderer: () => ({
            getGridOptions: () => ({ size: 140, type: 'square', offsetX: 0, offsetY: 0 }),
            getAppInstance: () => ({ canvas: hostCanvas }),
            getViewportInstance: () => viewport,
          }),
          getViewport: () => viewport,
        }),
      },
    },
  }
  const app = {
    plugins: { plugins: { 'atlas-vtt': {} } },
    workspace: { getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [leaf] : []) },
  } as unknown as App

  return { container, hostCanvas, store, vpHandlers, app, dispose: () => container.remove() }
}

const cleanups: (() => void)[] = []

afterEach(() => {
  clearMovementRange()
  cleanup()
  while (cleanups.length > 0) cleanups.pop()?.()
  Notice.shown.length = 0
  vi.restoreAllMocks()
})

describe('MovementSpeed & MovementRangeProvider', () => {
  const movement = effectiveSpeeds({
    sheet: { speed: 30, speeds: { walk: 30, fly: 50 } },
  })

  it('degrades to plain read-only text when Atlas VTT is not installed (e.g. web build)', () => {
    render(
      <ObsidianProvider app={{} as App}>
        <MovementRangeProvider character={CHARACTER} movement={movement}>
          <MovementSpeed mode="walk" speed={30} />
          <MovementSpeed mode="fly" speed={50} label="Fly" />
        </MovementRangeProvider>
      </ObsidianProvider>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('30 ft')).toBeTruthy()
    expect(screen.getByText('Fly')).toBeTruthy()
  })

  it('renders plain text under NoRolls even when Atlas is installed', () => {
    const atlas = makeDomAtlas()
    cleanups.push(atlas.dispose)
    render(
      <ObsidianProvider app={atlas.app}>
        <NoRolls>
          <MovementRangeProvider character={CHARACTER} movement={movement}>
            <MovementSpeed mode="walk" speed={30} />
          </MovementRangeProvider>
        </NoRolls>
      </ObsidianProvider>,
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('30 ft')).toBeTruthy()
  })

  it('toggles the overlay canvas on click, switches modes, and clears on Escape or token move', () => {
    const atlas = makeDomAtlas()
    cleanups.push(atlas.dispose)
    // jsdom has no 2D canvas backend; stub getContext so drawResult executes without warnings.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

    render(
      <ObsidianProvider app={atlas.app}>
        <MovementRangeProvider character={CHARACTER} movement={movement}>
          <MovementSpeed mode="walk" speed={30} />
          <MovementSpeed mode="fly" speed={50} label="Fly" />
        </MovementRangeProvider>
      </ObsidianProvider>,
    )

    const walkBtn = screen.getByRole('button', { name: 'Walk 30 ft' })
    const flyBtn = screen.getByRole('button', { name: 'Fly 50 ft' })
    expect(walkBtn.getAttribute('aria-pressed')).toBe('false')
    expect(flyBtn.getAttribute('aria-pressed')).toBe('false')

    // Click Walk → mounts one overlay canvas directly over Atlas' canvas.
    fireEvent.click(walkBtn)
    expect(walkBtn.getAttribute('aria-pressed')).toBe('true')
    expect(atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')).toHaveLength(1)

    // Click Fly → switches active button while keeping exactly one overlay canvas.
    fireEvent.click(flyBtn)
    expect(walkBtn.getAttribute('aria-pressed')).toBe('false')
    expect(flyBtn.getAttribute('aria-pressed')).toBe('true')
    expect(atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')).toHaveLength(1)

    // Click Fly again → toggles off and removes the overlay canvas.
    fireEvent.click(flyBtn)
    expect(flyBtn.getAttribute('aria-pressed')).toBe('false')
    expect(atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')).toHaveLength(0)

    // Re-open Walk, then press Escape → clears overlay and resets aria-pressed.
    fireEvent.click(walkBtn)
    expect(walkBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(walkBtn.getAttribute('aria-pressed')).toBe('false')
    expect(atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')).toHaveLength(0)

    // Re-open Walk, then move token in Atlas → clears overlay and resets aria-pressed.
    fireEvent.click(walkBtn)
    expect(walkBtn.getAttribute('aria-pressed')).toBe('true')
    act(() => {
      ;(atlas.store.getState().moveToken as (id: string, x: number, y: number) => void)('l', 210, 70)
    })
    expect(walkBtn.getAttribute('aria-pressed')).toBe('false')
    expect(atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')).toHaveLength(0)
  })

  it('takes the highlight down when a condition changes the speed it was drawn for, and not on a plain re-render', () => {
    const atlas = makeDomAtlas()
    cleanups.push(atlas.dispose)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const sheet = (conditions: string[]) => (
      <ObsidianProvider app={atlas.app}>
        <MovementRangeProvider
          character={CHARACTER}
          movement={effectiveSpeeds({ sheet: { speed: 30, speeds: { walk: 30 } }, conditions })}
        >
          <MovementSpeed mode="walk" speed={30} />
        </MovementRangeProvider>
      </ObsidianProvider>
    )
    const overlays = () => atlas.container.querySelectorAll('canvas.my-dnd-vault__atlas-overlay')

    const { rerender } = render(sheet([]))
    fireEvent.click(screen.getByRole('button', { name: 'Walk 30 ft' }))
    expect(overlays()).toHaveLength(1)

    // The same speeds, a new object: the sheet re-renders on every vault change.
    rerender(sheet([]))
    expect(overlays()).toHaveLength(1)

    rerender(sheet(['Prone']))
    expect(overlays()).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Walk 30 ft' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('notifies cleanly when the character is Grappled (0 ft speed) or has no token on the map', () => {
    const atlas = makeDomAtlas({ goblin: { name: 'Goblin', x: 70, y: 70 } })
    cleanups.push(atlas.dispose)

    render(
      <ObsidianProvider app={atlas.app}>
        <MovementRangeProvider character={CHARACTER} movement={movement}>
          <MovementSpeed mode="walk" speed={30} />
        </MovementRangeProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Walk 30 ft' }))
    expect(Notice.shown.at(-1)).toContain('has no token on this map')

    const grappled = effectiveSpeeds({
      sheet: { speed: 30, speeds: { walk: 30 } },
      conditions: ['Grappled'],
    })
    cleanup()
    render(
      <ObsidianProvider app={atlas.app}>
        <MovementRangeProvider character={CHARACTER} movement={grappled}>
          <MovementSpeed mode="walk" speed={30} />
        </MovementRangeProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Walk 0 ft' }))
    expect(Notice.shown.at(-1)).toContain('0 ft walk speed (Grappled)')
  })
})
