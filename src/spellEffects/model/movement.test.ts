import { describe, expect, it } from 'vitest'

import type { ResolvedEffect } from '../../compendium'
import {
  effectiveSpeeds,
  hexVertices,
  reachableCells,
  type RawMapFeature,
  type ReachableResult,
} from './movement'
import type { SpeedSheet } from './movementSpeed'
import type { RawToken, SceneScale } from './beam'
import type { SpaceRule } from './passing'
import type { RawWall } from './push'

const SCALE: SceneScale = { cell: 100, feetPerCell: 5 }

/** Centre of square `(col, row)` at 100px per cell, zero offset. */
const sq = (col: number, row: number) => ({ x: (col + 0.5) * 100, y: (row + 0.5) * 100 })

const baseSheet = (overrides: SpeedSheet = {}): SpeedSheet => ({
  speed: 30,
  speeds: { walk: 30 },
  proficiency_bonus: 3,
  abilities: [],
  ...overrides,
})

const cellAt = (res: ReachableResult | null, col: number, row: number) =>
  res?.cells.find(c => c.col === col && c.row === row) ?? null

describe('effectiveSpeeds', () => {
  it('takes sheet.speed as the walk when sheet.speeds has none', () => {
    expect(effectiveSpeeds({ sheet: { speed: 30, speeds: { fly: 60 } } }).speeds).toEqual({ walk: 30, fly: 60 })
  })

  it('reads sheet.speeds and falls back to sheet.speed when speeds is absent', () => {
    expect(effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30, fly: 50, swim: 20 } }) }).speeds).toEqual({
      walk: 30,
      fly: 50,
      swim: 20,
    })
    expect(effectiveSpeeds({ sheet: baseSheet({ speeds: undefined, speed: 25 }) }).speeds).toEqual({ walk: 25 })
  })

  it('replaces walk with Wild Shape walkSpeed without erasing other speeds', () => {
    const out = effectiveSpeeds({
      sheet: baseSheet({ speeds: { walk: 30, swim: 20 } }),
      form: { id: 'wolf', name: 'Wolf', cr: 0.25, ac: 13, walkSpeed: 40 },
    })
    expect(out.speeds).toEqual({ walk: 40, swim: 20 })
  })

  it('applies activated speed effects only when switched on, without double-counting passive effects', () => {
    const effects = [
      // Passive effect: already baked into sheet.speeds — must NOT be added again.
      { type: 'speed', mode: 'walk', amount: 10, add: true, activation: 'passive' },
      // Activated bonus (e.g. Boots of Speed / Step of the Wind): applies only when active.
      { type: 'speed', mode: 'walk', amount: 10, add: true, activation: 'activated', sourceFeatureId: 'boots', benefitKey: 'click' },
      // Activated fly speed floor.
      { type: 'speed', mode: 'fly', amount: 60, activation: 'activated', sourceFeatureId: 'wings', benefitKey: 'unfurl' },
      // Activated equalsWalk climb speed.
      { type: 'speed', mode: 'climb', equalsWalk: true, activation: 'activated', sourceFeatureId: 'spider', benefitKey: 'climb' },
    ] as unknown as ResolvedEffect[]

    const off = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30 } }), effects, activeEffects: [] })
    expect(off.speeds).toEqual({ walk: 30 })

    const on = effectiveSpeeds({
      sheet: baseSheet({ speeds: { walk: 30 } }),
      effects,
      activeEffects: ['feature:boots:click', 'feature:wings:unfurl', 'feature:spider:climb'],
    })
    expect(on.speeds).toEqual({ walk: 40, fly: 60, climb: 40 })
  })

  it('resolves an activated amount off an ability, a class level or the proficiency bonus (MYDND-403)', () => {
    const fly = (amount: unknown) =>
      effectiveSpeeds({
        sheet: baseSheet({ abilities: [{ label: 'WIS', score: 18, mod: 4 }] }),
        classes: [{ name: 'Monk', level: 6 }],
        effects: [
          { type: 'speed', mode: 'fly', amount, activation: 'activated', sourceFeatureId: 'wings', benefitKey: 'unfurl' },
        ] as unknown as ResolvedEffect[],
        activeEffects: ['feature:wings:unfurl'],
      }).speeds.fly
    expect(fly({ kind: 'ability_modifier', ability: 'wis' })).toBe(4)
    expect(fly({ kind: 'class_level', class: 'Monk' })).toBe(6)
    expect(fly({ kind: 'proficiency_bonus', times: 10 })).toBe(30)
    expect(fly({ kind: 'class_level', class: 'Druid' })).toBeUndefined()
  })

  it('zeroes all speeds under Grappled, Restrained, Paralyzed, Petrified, Stunned, or Unconscious', () => {
    for (const cond of ['Grappled', 'restrained', 'PARALYZED', 'Petrified', 'Stunned', 'Unconscious']) {
      const out = effectiveSpeeds({
        sheet: baseSheet({ speeds: { walk: 30, fly: 50 } }),
        conditions: [cond],
      })
      expect(out.speeds).toEqual({ walk: 0, fly: 0 })
      expect(out.limitedBy).toEqual([cond])
    }
  })

  it('takes the vitals level, −5 ft per level, and the higher of level and string wins (MYDND-310)', () => {
    const two = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30, fly: 50 } }), exhaustion: 2 })
    expect(two.speeds).toEqual({ walk: 20, fly: 40 })
    expect(two.limitedBy).toEqual(['Exhaustion 2'])
    const both = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30 } }), exhaustion: 1, conditions: ['exhaustion 3'] })
    expect(both.speeds.walk).toBe(15)
    expect(effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30 } }), exhaustion: 0 }).speeds.walk).toBe(30)
  })

  it('applies 2024 Exhaustion (−5 ft per level, floored at 0) and flags Prone', () => {
    const ex1 = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30, fly: 50 } }), conditions: ['exhaustion'] })
    expect(ex1.speeds).toEqual({ walk: 25, fly: 45 })

    const ex3 = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 10, fly: 30 } }), conditions: ['Exhaustion 3'] })
    expect(ex3.speeds).toEqual({ walk: 0, fly: 15 })

    const prone = effectiveSpeeds({ sheet: baseSheet({ speeds: { walk: 30 } }), conditions: ['Prone'] })
    expect(prone.prone).toBe(true)
    expect(prone.speeds).toEqual({ walk: 30 })
  })
})

describe('reachableCells (square grid)', () => {
  it('computes move and Dash bands on an open square grid and excludes the origin cell', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const res = reachableCells({ tokens, tokenId: 'hero', speed: 10, scale: SCALE })!

    // Chebyshev radius 2 = (5×5) - 1 = 24 move cells; radius 4 = (9×9) - 25 = 56 dash cells.
    const move = res.cells.filter(c => c.band === 'move')
    const dash = res.cells.filter(c => c.band === 'dash')
    expect(move).toHaveLength(24)
    expect(dash).toHaveLength(56)
    expect(cellAt(res, 0, 0)).toBeNull()
    expect(cellAt(res, 2, 2)).toMatchObject({ cost: 10, band: 'move' })
    expect(cellAt(res, 4, 0)).toMatchObject({ cost: 20, band: 'dash' })
    expect(cellAt(res, 5, 0)).toBeNull()
  })

  it('returns an empty cell list when effective speed is 0', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const res = reachableCells({ tokens, tokenId: 'hero', speed: 0, scale: SCALE })!
    expect(res.cells).toEqual([])
  })

  it('blocks solid walls and closed doors, allows open doors, and prevents diagonal corner cutting', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    // Vertical wall along x = 100 from y = 0 to y = 100 (separating (0,0) and (1,0), corner at (100,100)).
    const walls: Record<string, RawWall> = {
      w1: { type: 'solid', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
      // Closed door along y = 0 blocking north into (0,-1).
      dClosed: { type: 'door', closed: true, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
      // Open door along y = 100 allowing south into (0,1).
      dOpen: { type: 'door', closed: false, p1: { x: 0, y: 100 }, p2: { x: 100, y: 100 } },
    }
    const res = reachableCells({ tokens, walls, tokenId: 'hero', speed: 10, scale: SCALE, includeDash: false })!

    // Cannot step straight north through closed door (must go around via (-1,0)→(-1,-1)→(0,-1), 3 steps = 15 ft > 10 ft).
    // Wait: (0,0) -> (-1,-1) diagonal touches (0,0) corner of dClosed, so (-1,-1) is also blocked!
    expect(cellAt(res, 0, -1)).toBeNull()
    // Can step straight south through open door at cost 5 ft.
    expect(cellAt(res, 0, 1)).toMatchObject({ cost: 5, band: 'move' })
    // Diagonal (0,0) -> (1,1) passes through corner (100,100) of w1, so must go (0,0)->(0,1)->(1,1) = 10 ft!
    expect(cellAt(res, 1, 1)).toMatchObject({ cost: 10, band: 'move' })
    // Cannot step directly east into (1,0), and going around takes 3 steps (15 ft > 10 ft).
    expect(cellAt(res, 1, 0)).toBeNull()
  })

  it('charges 2x movement in difficult terrain for Walk and routes around it via Dijkstra', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    // Difficult terrain covering square (1, 0) only: x in [100, 200], y in [0, 100].
    const mapFeatures: Record<string, RawMapFeature> = {
      mud: {
        polygon: [
          { x: 100, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 100 },
          { x: 100, y: 100 },
        ],
        terrain: { difficult: true },
      },
    }
    const walk = reachableCells({ tokens, mapFeatures, tokenId: 'hero', speed: 10, mode: 'walk', scale: SCALE, includeDash: false })!
    // Stepping directly into (1,0) costs 10 ft (2x).
    expect(cellAt(walk, 1, 0)).toMatchObject({ cost: 10, difficult: true, band: 'move' })
    // Reaching (2,0) via (1,0) would cost 15 ft, but stepping around via (1,1) diagonal costs 5 + 5 = 10 ft!
    expect(cellAt(walk, 2, 0)).toMatchObject({ cost: 10, difficult: false, band: 'move' })

    // Strip of difficult terrain across ALL rows at col = 1 forces 2x cost:
    const fullStrip: Record<string, RawMapFeature> = {
      swamp: {
        polygon: [
          { x: 100, y: -1000 },
          { x: 200, y: -1000 },
          { x: 200, y: 1000 },
          { x: 100, y: 1000 },
        ],
        terrain: { difficult: true },
      },
    }
    const walkStrip = reachableCells({
      tokens,
      mapFeatures: fullStrip,
      tokenId: 'hero',
      speed: 10,
      mode: 'walk',
      scale: SCALE,
      includeDash: false,
    })!
    expect(cellAt(walkStrip, 1, 0)).toMatchObject({ cost: 10, difficult: true })
    expect(cellAt(walkStrip, 2, 0)).toBeNull() // 10 + 5 = 15 > 10 ft
  })

  it('lets Fly ignore ground difficult terrain, but no wall, while Walk pays for the terrain', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const walls: Record<string, RawWall> = {
      castleWall: { type: 'solid', p1: { x: 0, y: -500 }, p2: { x: 0, y: 500 } },
    }
    const mapFeatures: Record<string, RawMapFeature> = {
      rubble: {
        polygon: [
          { x: 100, y: -500 },
          { x: 300, y: -500 },
          { x: 300, y: 500 },
          { x: 100, y: 500 },
        ],
        terrain: { difficult: true },
      },
    }

    const walk = reachableCells({ tokens, walls, mapFeatures, tokenId: 'hero', speed: 10, mode: 'walk', scale: SCALE, includeDash: false })!
    // Walk pays double in the rubble (east) and is stopped by the castle wall (west).
    expect(cellAt(walk, 1, 0)).toMatchObject({ cost: 10, difficult: true })
    expect(cellAt(walk, 2, 0)).toBeNull()
    expect(cellAt(walk, -1, 0)).toBeNull()

    const fly = reachableCells({ tokens, walls, mapFeatures, tokenId: 'hero', speed: 10, mode: 'fly', scale: SCALE, includeDash: false })!
    // Fly ignores the rubble difficult terrain (cost 5 ft per cell)...
    expect(cellAt(fly, 1, 0)).toMatchObject({ cost: 5, difficult: false })
    expect(cellAt(fly, 2, 0)).toMatchObject({ cost: 10, difficult: false })
    // ...while still blocked by the full castle wall to the west.
    expect(cellAt(fly, -1, 0)).toBeNull()
  })

  it("reads Atlas' wall kinds: `limited` still stops a flyer, a sight- or light-only wall stops no one", () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const east = { p1: { x: 100, y: -500 }, p2: { x: 100, y: 500 } }
    const reach = (wall: RawWall, mode: string) =>
      reachableCells({ tokens, walls: { w: wall }, tokenId: 'hero', speed: 10, mode, scale: SCALE, includeDash: false })

    // `limited` is Atlas' "see past the first": a sight setting, not a low wall.
    expect(cellAt(reach({ type: 'solid', limited: true, ...east } as RawWall, 'fly'), 1, 0)).toBeNull()
    for (const blocks of ['sight', 'light']) {
      expect(cellAt(reach({ type: 'solid', blocks, ...east }, 'walk'), 1, 0)).toMatchObject({ cost: 5 })
    }
    expect(cellAt(reach({ type: 'solid', blocks: 'movement', ...east }, 'walk'), 1, 0)).toBeNull()
  })

  it('says when a huge range runs past the search ceiling, and not otherwise', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const fine: SceneScale = { cell: 100, feetPerCell: 1 }
    const normal = reachableCells({ tokens, tokenId: 'hero', speed: 120, mode: 'fly', scale: SCALE, diagonalRule: 'alternating' })!
    expect(normal.truncated).toBe(false)
    const huge = reachableCells({ tokens, tokenId: 'hero', speed: 600, mode: 'fly', scale: fine })!
    expect(huge.truncated).toBe(true)
  })

  it('stacks Prone crawling cost (+1x) with difficult terrain (+1x = 3x total)', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const mapFeatures: Record<string, RawMapFeature> = {
      mud: {
        polygon: [
          { x: 100, y: -500 },
          { x: 200, y: -500 },
          { x: 200, y: 500 },
          { x: 100, y: 500 },
        ],
        terrain: { difficult: true },
      },
    }
    const res = reachableCells({
      tokens,
      mapFeatures,
      tokenId: 'hero',
      speed: 15,
      mode: 'walk',
      scale: SCALE,
      prone: true,
      includeDash: false,
    })!
    // Normal square while Prone = 10 ft; difficult square while Prone = 15 ft.
    expect(cellAt(res, -1, 0)).toMatchObject({ cost: 10, band: 'move' })
    expect(cellAt(res, -2, 0)).toBeNull() // 20 > 15
    expect(cellAt(res, 1, 0)).toMatchObject({ cost: 15, difficult: true, band: 'move' })
  })

  // MYDND-409: Prone, a creature may also stand up for half its Speed.
  it('stands a Prone creature up where that goes further, which is only with a Dash', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const res = reachableCells({ tokens, tokenId: 'hero', speed: 30, mode: 'walk', scale: SCALE, prone: true })!
    // Three squares crawled is all of 30 ft; standing first leaves 15 ft, the same three.
    expect(cellAt(res, 3, 0)).toMatchObject({ cost: 30, band: 'move' })
    // Nine squares: 15 to stand and 45 walked. Crawled they would be 90.
    expect(cellAt(res, 9, 0)).toMatchObject({ cost: 60, band: 'dash' })
    expect(cellAt(res, 10, 0)).toBeNull()
    // One square is still cheaper crawled.
    expect(cellAt(res, 1, 0)).toMatchObject({ cost: 10 })
  })

  it('has a Prone flyer stand first, since nobody crawls through the air', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }
    const res = reachableCells({ tokens, tokenId: 'hero', speed: 30, mode: 'fly', scale: SCALE, prone: true })!
    expect(cellAt(res, 1, 0)).toMatchObject({ cost: 20 })
  })

  it('passes through the spaces the rules allow, never ending there (MYDND-409)', () => {
    const walls: Record<string, RawWall> = {
      top: { type: 'solid', p1: { x: -200, y: 0 }, p2: { x: 500, y: 0 } },
      bot: { type: 'solid', p1: { x: -200, y: 100 }, p2: { x: 500, y: 100 } },
    }
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 }, other: { ...sq(1, 0), size: 1 } }
    const past = (rule: SpaceRule, mapFeatures?: Record<string, RawMapFeature>, prone = false) => {
      const res = reachableCells({ tokens, walls, mapFeatures, tokenId: 'hero', speed: 30, mode: 'walk', scale: SCALE, includeDash: false, spaces: { other: rule }, prone })
      expect(cellAt(res, 1, 0)).toBeNull()
      return cellAt(res, 2, 0)?.cost ?? null
    }
    expect(past('clear')).toBe(10)
    expect(past('difficult')).toBe(15)
    expect(past('blocked')).toBeNull()
    // Difficult Terrain under a creature that is Difficult Terrain is still one lot of it.
    const square = [{ x: 100, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 100, y: 100 }]
    expect(past('difficult', { mud: { polygon: square, terrain: { difficult: true } } })).toBe(15)
    // Crawling: 15 ft through the creature, 10 more; standing (15) and walking (15) is no cheaper.
    expect(past('difficult', undefined, true)).toBe(25)
  })

  it('takes the harder of two creatures sharing a square', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0) }, a: { ...sq(1, 0) }, b: { ...sq(1, 0) } }
    const walls: Record<string, RawWall> = {
      top: { type: 'solid', p1: { x: -200, y: 0 }, p2: { x: 500, y: 0 } },
      bot: { type: 'solid', p1: { x: -200, y: 100 }, p2: { x: 500, y: 100 } },
    }
    const res = (a: SpaceRule, b: SpaceRule) => reachableCells({ tokens, walls, tokenId: 'hero', speed: 30, mode: 'walk', scale: SCALE, spaces: { a, b } })
    expect(cellAt(res('clear', 'blocked'), 2, 0)).toBeNull()
    expect(cellAt(res('blocked', 'clear'), 2, 0)).toBeNull()
    expect(cellAt(res('clear', 'difficult'), 2, 0)?.cost).toBe(15)
  })

  it('stops ground movement at occupied squares, while Fly flies over without ending on them', () => {
    // 1-square-wide horizontal corridor along row 0 (walls along y = 0 and y = 100).
    const walls: Record<string, RawWall> = {
      top: { type: 'solid', p1: { x: -200, y: 0 }, p2: { x: 500, y: 0 } },
      bot: { type: 'solid', p1: { x: -200, y: 100 }, p2: { x: 500, y: 100 } },
    }
    const tokens: Record<string, RawToken> = {
      hero: { ...sq(0, 0), size: 1 },
      orc: { ...sq(1, 0), size: 1 },
    }
    const walk = reachableCells({ tokens, walls, tokenId: 'hero', speed: 15, mode: 'walk', scale: SCALE, includeDash: false })!
    expect(cellAt(walk, 1, 0)).toBeNull()
    expect(cellAt(walk, 2, 0)).toBeNull()

    const fly = reachableCells({ tokens, walls, tokenId: 'hero', speed: 15, mode: 'fly', scale: SCALE, includeDash: false })!
    expect(cellAt(fly, 1, 0)).toBeNull() // cannot end on orc's square
    expect(cellAt(fly, 2, 0)).toMatchObject({ cost: 10, band: 'move' }) // flew right over!
  })

  it('enforces multi-cell footprints (Large 2x2) against narrow 1-square doorways', () => {
    // Large 2×2 token starts covering (0,0), (1,0), (0,1), (1,1) → centred at intersection (100, 100).
    const tokens: Record<string, RawToken> = { ogre: { x: 100, y: 100, size: 1.5 } }
    // Vertical wall at x = 200 with only a 1-square gap at y ∈ [0, 100] (solid below y = 100 and above y = 0).
    const walls: Record<string, RawWall> = {
      above: { type: 'solid', p1: { x: 200, y: -400 }, p2: { x: 200, y: 0 } },
      below: { type: 'solid', p1: { x: 200, y: 100 }, p2: { x: 200, y: 500 } },
    }
    const res = reachableCells({ tokens, walls, tokenId: 'ogre', speed: 10, scale: SCALE, includeDash: false })!
    // Ogre cannot fit its 2×2 footprint through the 1-square doorway into col 2.
    expect(cellAt(res, 2, 0)).toBeNull()
    expect(cellAt(res, 2, 1)).toBeNull()
    // Can step west into col -1 cleanly.
    expect(cellAt(res, -1, 0)).toMatchObject({ cost: 5, band: 'move' })
    expect(cellAt(res, -1, 1)).toMatchObject({ cost: 5, band: 'move' })
  })

  it('respects alternating (5-10-5) and manhattan diagonal rules', () => {
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1 } }

    const alt = reachableCells({
      tokens,
      tokenId: 'hero',
      speed: 10,
      scale: SCALE,
      diagonalRule: 'alternating',
      includeDash: false,
    })!
    // 1st diagonal = 5 ft, 2nd diagonal = +10 ft = 15 ft (> 10 ft).
    expect(cellAt(alt, 1, 1)).toMatchObject({ cost: 5 })
    expect(cellAt(alt, 2, 2)).toBeNull()

    const man = reachableCells({
      tokens,
      tokenId: 'hero',
      speed: 10,
      scale: SCALE,
      diagonalRule: 'manhattan',
      includeDash: false,
    })!
    // Under Manhattan, (1,1) takes 2 orthogonal steps = 10 ft; (2,1) takes 3 = 15 ft (> 10 ft).
    expect(cellAt(man, 1, 1)).toMatchObject({ cost: 10 })
    expect(cellAt(man, 2, 0)).toMatchObject({ cost: 10 })
    expect(cellAt(man, 2, 1)).toBeNull()
  })

  it('filters walls and difficult terrain by floor level', () => {
    const floors = [{ id: 'ground' }, { id: 'upper' }]
    const tokens: Record<string, RawToken> = { hero: { ...sq(0, 0), size: 1, level: 'ground' } }
    const walls: Record<string, RawWall> = {
      upperWall: { type: 'solid', level: 'upper', p1: { x: 100, y: -500 }, p2: { x: 100, y: 500 } },
    }
    const mapFeatures: Record<string, RawMapFeature> = {
      upperMud: {
        level: 'upper',
        polygon: [
          { x: 100, y: -500 },
          { x: 200, y: -500 },
          { x: 200, y: 500 },
          { x: 100, y: 500 },
        ],
        terrain: { difficult: true },
      },
    }
    const res = reachableCells({
      tokens,
      walls,
      mapFeatures,
      floors,
      tokenId: 'hero',
      speed: 10,
      scale: SCALE,
      includeDash: false,
    })!
    expect(cellAt(res, 1, 0)).toMatchObject({ cost: 5, difficult: false })
  })
})

describe('reachableCells (hex grids)', () => {
  it('computes 6-neighbour hex rings for both pointy-top and flat-top layouts', () => {
    for (const gridType of ['hex-vertical', 'hex-horizontal'] as const) {
      const tokens: Record<string, RawToken> = { hero: { x: 60, y: 60, size: 1 } }
      const res = reachableCells({
        tokens,
        tokenId: 'hero',
        speed: 10,
        scale: SCALE,
        gridType,
        includeDash: false,
      })!
      // Ring 1 = 6 hexes (5 ft), Ring 2 = 12 hexes (10 ft) → 18 total hexes.
      expect(res.cells).toHaveLength(18)
      expect(res.cells.filter(c => c.cost === 5)).toHaveLength(6)
      expect(res.cells.filter(c => c.cost === 10)).toHaveLength(12)

      // hexVertices returns 6 corners at circumradius = cell / sqrt(3).
      const verts = hexVertices(res.origin.center, gridType, SCALE.cell)
      expect(verts).toHaveLength(6)
      const r = SCALE.cell / Math.sqrt(3)
      for (const v of verts) {
        expect(Math.hypot(v.x - res.origin.center.x, v.y - res.origin.center.y)).toBeCloseTo(r, 5)
      }
    }
  })
})
