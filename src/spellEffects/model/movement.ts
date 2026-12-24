// Reachable grid cells for a character's movement on an Atlas VTT map (MYDND-320).
// Pure Dijkstra flood fill over square and hex grids with walls, difficult terrain,
// token footprints, and Prone crawling cost.

import { standsOnMap, type Point, type RawToken, type SceneScale } from './beam'
import type { SpaceRule } from './passing'
import { crosses, onFloor, stopsMovement, widthOf, type RawWall } from './push'
export { effectiveSpeeds, type EffectiveMovement } from './movementSpeed'

export type GridKind = 'square' | 'hex-horizontal' | 'hex-vertical'
export type DiagonalRule = 'equidistant' | 'alternating' | 'manhattan' | 'euclidean'

/** A map feature as Atlas stores it in `objects.mapFeatures`, as far as movement reads it. */
export interface RawMapFeature {
  polygon?: readonly Point[]
  level?: unknown
  terrain?: { difficult?: unknown; cover?: unknown }
}

export interface ReachableCell {
  /** Grid coordinates: `(col, row)` on a square grid, axial `(q, r)` on a hex grid. */
  col: number
  row: number
  /** Cell centre in world pixels. */
  center: Point
  /** Minimum movement cost to reach this cell, in feet. */
  cost: number
  /** `'move'` within 1× speed; `'dash'` above 1× up to 2× speed. */
  band: 'move' | 'dash'
  /** True when entering this cell incurred difficult terrain. */
  difficult: boolean
}

export interface ReachableResult {
  gridType: GridKind
  cellSize: number
  offsetX: number
  offsetY: number
  origin: { col: number; row: number; center: Point }
  /** Footprint width in cells on a square grid (1, 2, 3…); 1 on hex grids. */
  footprint: number
  speed: number
  dashSpeed: number
  mode: string
  cells: ReachableCell[]
  /** True when the search hit `MAX_SEARCH_STATES` before the range ran out, so the edge is missing. */
  truncated: boolean
}

const SQRT3 = Math.sqrt(3)
/**
 * A ceiling on settled search states, so an absurd speed on a fine grid cannot
 * hang the pane. A 120 ft flyer's Dash on 5 ft squares under the 5-10-5 rule is
 * about 19,000; the result says `truncated` when this is reached.
 */
const MAX_SEARCH_STATES = 250_000
const MAX_RANGE_FEET = 600

const SQUARE_DIRS: readonly (readonly [number, number, boolean])[] = [
  [1, 0, false],
  [-1, 0, false],
  [0, 1, false],
  [0, -1, false],
  [1, 1, true],
  [1, -1, true],
  [-1, 1, true],
  [-1, -1, true],
]

const HEX_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
]

export const isHexGrid = (type: string | undefined): type is 'hex-horizontal' | 'hex-vertical' =>
  type === 'hex-horizontal' || type === 'hex-vertical'

export function normaliseGridKind(type: unknown): GridKind {
  return type === 'hex-horizontal' || type === 'hex-vertical' ? type : 'square'
}

// ---------------------------------------------------------------------------
// Grid geometry (square + pointy/flat hex)
// ---------------------------------------------------------------------------

function squareCellCenter(col: number, row: number, cell: number, offsetX: number, offsetY: number): Point {
  return {
    x: offsetX + (col + 0.5) * cell,
    y: offsetY + (row + 0.5) * cell,
  }
}

function hexOriginCenter(gridType: 'hex-horizontal' | 'hex-vertical', cell: number, offsetX: number, offsetY: number): Point {
  const diameter = (2 * cell) / SQRT3
  const width = gridType === 'hex-vertical' ? cell : diameter
  const height = gridType === 'hex-vertical' ? diameter : cell
  return { x: offsetX + width / 2, y: offsetY + height / 2 }
}

function axialToPixel(
  gridType: 'hex-horizontal' | 'hex-vertical',
  cell: number,
  offsetX: number,
  offsetY: number,
  q: number,
  r: number,
): Point {
  const radius = cell / SQRT3
  const origin = hexOriginCenter(gridType, cell, offsetX, offsetY)
  if (gridType === 'hex-vertical') {
    return {
      x: origin.x + cell * (q + r / 2),
      y: origin.y + 1.5 * radius * r,
    }
  }
  return {
    x: origin.x + 1.5 * radius * q,
    y: origin.y + cell * (r + q / 2),
  }
}

function cubeRound(fq: number, fr: number): { col: number; row: number } {
  const fs = -fq - fr
  let rq = Math.round(fq)
  let rr = Math.round(fr)
  const rs = Math.round(fs)
  const dq = Math.abs(rq - fq)
  const dr = Math.abs(rr - fr)
  const ds = Math.abs(rs - fs)
  if (dq > dr && dq > ds) rq = -rr - rs
  else if (dr > ds) rr = -rq - rs
  return { col: rq, row: rr }
}

function pixelToAxial(
  gridType: 'hex-horizontal' | 'hex-vertical',
  cell: number,
  offsetX: number,
  offsetY: number,
  point: Point,
): { col: number; row: number } {
  const radius = cell / SQRT3
  const origin = hexOriginCenter(gridType, cell, offsetX, offsetY)
  const dx = point.x - origin.x
  const dy = point.y - origin.y
  if (gridType === 'hex-vertical') {
    const fr = ((2 / 3) * dy) / radius
    const fq = dx / cell - fr / 2
    return cubeRound(fq, fr)
  }
  const fq = ((2 / 3) * dx) / radius
  const fr = dy / cell - fq / 2
  return cubeRound(fq, fr)
}

/** The six vertices of a hex centred at `center`, in world pixels (for drawing). */
export function hexVertices(
  center: Point,
  gridType: 'hex-horizontal' | 'hex-vertical',
  cell: number,
): Point[] {
  const radius = cell / SQRT3
  const startAngle = gridType === 'hex-vertical' ? Math.PI / 6 : 0
  const verts: Point[] = []
  for (let i = 0; i < 6; i++) {
    const angle = startAngle + (i * Math.PI) / 3
    verts.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) })
  }
  return verts
}

// ---------------------------------------------------------------------------
// Walls, difficult terrain polygons, and occupied spaces
// ---------------------------------------------------------------------------

const isPoint = (p: unknown): p is Point =>
  typeof p === 'object' &&
  p !== null &&
  Number.isFinite((p as { x?: unknown }).x) &&
  Number.isFinite((p as { y?: unknown }).y)

interface IndexedPolygon {
  polygon: readonly Point[]
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function indexDifficultFeatures(
  features: Readonly<Record<string, RawMapFeature>>,
  floor: string | null,
  first: string | null,
): IndexedPolygon[] {
  const out: IndexedPolygon[] = []
  for (const feat of Object.values(features)) {
    if (feat?.terrain?.difficult !== true) continue
    if (!onFloor(feat, floor, first)) continue
    const poly: readonly unknown[] | null = Array.isArray(feat.polygon) ? feat.polygon : null
    if (!poly || poly.length < 3) continue
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const points: Point[] = []
    let valid = true
    for (const p of poly) {
      if (!isPoint(p)) {
        valid = false
        break
      }
      points.push(p)
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
    if (valid) out.push({ polygon: points, minX, minY, maxX, maxY })
  }
  return out
}

/** Standard ray-casting point-in-polygon test. */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    const straddles = (a.y > point.y) !== (b.y > point.y)
    if (straddles && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  }
  return inside
}

function isDifficultAt(point: Point, polygons: readonly IndexedPolygon[]): boolean {
  for (const poly of polygons) {
    if (point.x < poly.minX || point.x > poly.maxX || point.y < poly.minY || point.y > poly.maxY) continue
    if (pointInPolygon(point, poly.polygon)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Min-heap for Dijkstra
// ---------------------------------------------------------------------------

interface HeapNode {
  col: number
  row: number
  parity: number
  cost: number
}

class MinHeap {
  private readonly items: HeapNode[] = []

  get size(): number {
    return this.items.length
  }

  push(node: HeapNode): void {
    this.items.push(node)
    let i = this.items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.items[parent].cost <= this.items[i].cost) break
      const tmp = this.items[parent]
      this.items[parent] = this.items[i]
      this.items[i] = tmp
      i = parent
    }
  }

  pop(): HeapNode | undefined {
    const top = this.items[0]
    const last = this.items.pop()
    if (this.items.length > 0 && last) {
      this.items[0] = last
      let i = 0
      for (;;) {
        const left = 2 * i + 1
        const right = 2 * i + 2
        let smallest = i
        if (left < this.items.length && this.items[left].cost < this.items[smallest].cost) smallest = left
        if (right < this.items.length && this.items[right].cost < this.items[smallest].cost) smallest = right
        if (smallest === i) break
        const tmp = this.items[i]
        this.items[i] = this.items[smallest]
        this.items[smallest] = tmp
        i = smallest
      }
    }
    return top
  }
}

// ---------------------------------------------------------------------------
// Reachable-grid flood fill (Dijkstra)
// ---------------------------------------------------------------------------

/**
 * Computes all grid cells reachable by `tokenId` using `mode` at `speed` feet
 * (plus Dash range up to `2 * speed` feet when `includeDash` is true).
 */
export function reachableCells({
  tokens,
  walls = {},
  mapFeatures = {},
  floors = [],
  tokenId,
  speed,
  mode = 'walk',
  scale,
  gridType = 'square',
  offsetX = 0,
  offsetY = 0,
  diagonalRule = 'equidistant',
  prone = false,
  includeDash = true,
  spaces = {},
}: {
  tokens: Readonly<Record<string, RawToken>>
  walls?: Readonly<Record<string, RawWall>>
  mapFeatures?: Readonly<Record<string, RawMapFeature>>
  floors?: readonly { id?: unknown }[]
  tokenId: string
  speed: number
  mode?: string
  scale: SceneScale
  gridType?: GridKind
  offsetX?: number
  offsetY?: number
  diagonalRule?: DiagonalRule
  prone?: boolean
  includeDash?: boolean
  /** How the mover meets each other token's space (`spaceRule`); one not named here is blocked. */
  spaces?: Readonly<Record<string, SpaceRule>>
}): ReachableResult | null {
  const token = tokens[tokenId]
  if (!token || !Number.isFinite(token.x) || !Number.isFinite(token.y)) return null
  if (!(scale.cell > 0) || !(scale.feetPerCell > 0)) return null

  const normalizedMode = mode.trim().toLowerCase() || 'walk'
  const effectiveSpeed = Math.max(0, Math.min(speed, MAX_RANGE_FEET))
  const dashSpeed = includeDash ? Math.min(effectiveSpeed * 2, MAX_RANGE_FEET * 2) : effectiveSpeed
  const hex = isHexGrid(gridType)
  const footprint = hex ? 1 : Math.max(1, Math.round(widthOf(token)))

  const first = typeof floors[0]?.id === 'string' ? floors[0].id : null
  const floor = typeof token.level === 'string' ? token.level : first

  // Origin cell coordinates (account for even footprints centred on grid intersections).
  const tokenPos: Point = { x: token.x as number, y: token.y as number }
  let originCol: number
  let originRow: number
  let originCenter: Point
  if (hex) {
    const axial = pixelToAxial(gridType, scale.cell, offsetX, offsetY, tokenPos)
    originCol = axial.col
    originRow = axial.row
    originCenter = axialToPixel(gridType, scale.cell, offsetX, offsetY, originCol, originRow)
  } else {
    const shift = footprint % 2 === 0 ? scale.cell / 2 : 0
    originCol = Math.floor((tokenPos.x - shift - offsetX) / scale.cell)
    originRow = Math.floor((tokenPos.y - shift - offsetY) / scale.cell)
    originCenter = {
      x: offsetX + (originCol + 0.5) * scale.cell + shift,
      y: offsetY + (originRow + 0.5) * scale.cell + shift,
    }
  }

  if (effectiveSpeed <= 0) {
    return {
      gridType,
      cellSize: scale.cell,
      offsetX,
      offsetY,
      origin: { col: originCol, row: originRow, center: originCenter },
      footprint,
      speed: effectiveSpeed,
      dashSpeed,
      mode: normalizedMode,
      cells: [],
      truncated: false,
    }
  }

  // A wall stops every mode alike, as push.ts reads Atlas: a flyer is no more
  // let through a wall than a walker. (Atlas' `limited` is a sight setting,
  // "see past the first", not a low wall.)
  const blockingWalls = Object.values(walls).filter(w => stopsMovement(w) && onFloor(w, floor, first))
  const difficultPolys =
    normalizedMode === 'fly' ? [] : indexDifficultFeatures(mapFeatures, floor, first)

  // Occupied cells on the same floor, keyed by "col,row". Two tokens in one
  // cell are as hard to pass as the harder of them.
  const occupied = new Map<string, SpaceRule>()
  const HARDNESS: Record<SpaceRule, number> = { clear: 0, difficult: 1, blocked: 2 }
  const occupy = (cell: string, rule: SpaceRule): void => {
    const held = occupied.get(cell)
    if (held === undefined || HARDNESS[rule] > HARDNESS[held]) occupied.set(cell, rule)
  }
  const cellKey = (c: number, r: number): string => `${c},${r}`
  for (const [id, other] of Object.entries(tokens)) {
    if (id === tokenId || !standsOnMap(other) || !onFloor(other, floor, first)) continue
    if (!Number.isFinite(other.x) || !Number.isFinite(other.y)) continue
    const otherPos: Point = { x: other.x as number, y: other.y as number }
    const rule = spaces[id] ?? 'blocked'
    if (hex) {
      const a = pixelToAxial(gridType, scale.cell, offsetX, offsetY, otherPos)
      occupy(cellKey(a.col, a.row), rule)
    } else {
      const w = Math.max(1, Math.round(widthOf(other)))
      const shift = w % 2 === 0 ? scale.cell / 2 : 0
      const baseCol = Math.floor((otherPos.x - shift - offsetX) / scale.cell)
      const baseRow = Math.floor((otherPos.y - shift - offsetY) / scale.cell)
      const low = -(Math.ceil(w / 2) - 1)
      const high = Math.floor(w / 2)
      for (let dy = low; dy <= high; dy++) {
        for (let dx = low; dx <= high; dx++) {
          occupy(cellKey(baseCol + dx, baseRow + dy), rule)
        }
      }
    }
  }

  const fpLow = hex ? 0 : -(Math.ceil(footprint / 2) - 1)
  const fpHigh = hex ? 0 : Math.floor(footprint / 2)

  // Cache cell centre & difficult-terrain lookups to avoid redundant polygon tests.
  const centerCache = new Map<string, Point>()
  const difficultCache = new Map<string, boolean>()

  const centerOf = (col: number, row: number): Point => {
    const k = cellKey(col, row)
    let p = centerCache.get(k)
    if (!p) {
      p = hex
        ? axialToPixel(gridType, scale.cell, offsetX, offsetY, col, row)
        : squareCellCenter(col, row, scale.cell, offsetX, offsetY)
      centerCache.set(k, p)
    }
    return p
  }

  const cellIsDifficult = (col: number, row: number): boolean => {
    if (difficultPolys.length === 0) return false
    const k = cellKey(col, row)
    let hit = difficultCache.get(k)
    if (hit === undefined) {
      hit = isDifficultAt(centerOf(col, row), difficultPolys)
      difficultCache.set(k, hit)
    }
    return hit
  }

  const stepCrossesWall = (fromCol: number, fromRow: number, toCol: number, toRow: number): boolean => {
    if (blockingWalls.length === 0) return false
    for (let dy = fpLow; dy <= fpHigh; dy++) {
      for (let dx = fpLow; dx <= fpHigh; dx++) {
        const a = centerOf(fromCol + dx, fromRow + dy)
        const b = centerOf(toCol + dx, toRow + dy)
        if (blockingWalls.some(w => crosses(a, b, w.p1 as Point, w.p2 as Point))) return true
      }
    }
    // For multi-cell tokens, also ensure no wall cuts through the destination footprint itself.
    if (footprint > 1) {
      for (let dy = fpLow; dy <= fpHigh; dy++) {
        for (let dx = fpLow; dx <= fpHigh; dx++) {
          const cur = centerOf(toCol + dx, toRow + dy)
          if (dx < fpHigh) {
            const right = centerOf(toCol + dx + 1, toRow + dy)
            if (blockingWalls.some(w => crosses(cur, right, w.p1 as Point, w.p2 as Point))) return true
          }
          if (dy < fpHigh) {
            const down = centerOf(toCol + dx, toRow + dy + 1)
            if (blockingWalls.some(w => crosses(cur, down, w.p1 as Point, w.p2 as Point))) return true
          }
        }
      }
    }
    return false
  }

  /** The hardest space the footprint would stand in here, or null where nobody is. */
  const footprintOccupied = (col: number, row: number): SpaceRule | null => {
    let hardest: SpaceRule | null = null
    for (let dy = fpLow; dy <= fpHigh; dy++) {
      for (let dx = fpLow; dx <= fpHigh; dx++) {
        const rule = occupied.get(cellKey(col + dx, row + dy))
        if (rule !== undefined && (hardest === null || HARDNESS[rule] > HARDNESS[hardest])) hardest = rule
      }
    }
    return hardest
  }

  const footprintDifficult = (col: number, row: number): boolean => {
    if (difficultPolys.length === 0) return false
    for (let dy = fpLow; dy <= fpHigh; dy++) {
      for (let dx = fpLow; dx <= fpHigh; dx++) {
        if (cellIsDifficult(col + dx, row + dy)) return true
      }
    }
    return false
  }

  // Dijkstra over (col, row, diagParity).
  const stateKey = (c: number, r: number, p: number): string => `${c},${r},${p}`
  const bestPlacement = new Map<string, { col: number; row: number; cost: number; difficult: boolean }>()
  const isFly = normalizedMode === 'fly'
  const eps = 1e-6
  let truncated = false

  /** Fills outward from the origin with `spent` feet already gone, keeping the cheapest way to each placement. */
  const flood = (spent: number, crawling: boolean): void => {
    const dist = new Map<string, number>()
    const heap = new MinHeap()
    dist.set(stateKey(originCol, originRow, 0), spent)
    heap.push({ col: originCol, row: originRow, parity: 0, cost: spent })
    let settled = 0

    while (heap.size > 0) {
      if (settled >= MAX_SEARCH_STATES) {
        truncated = true
        break
      }
      const cur = heap.pop()!
      const sk = stateKey(cur.col, cur.row, cur.parity)
      const best = dist.get(sk)
      if (best === undefined || cur.cost > best + eps) continue
      settled += 1

      const neighbors = hex
        ? HEX_DIRS.map(([dc, dr]) => [dc, dr, false] as const)
        : SQUARE_DIRS

      for (const [dc, dr, isDiag] of neighbors) {
        // Under Manhattan rules on a square grid, skip diagonals (2 straight steps reach the same square).
        if (!hex && diagonalRule === 'manhattan' && isDiag) continue

        const nc = cur.col + dc
        const nr = cur.row + dr

        // Only some creatures' spaces can be walked through (`spaceRule`); a flyer passes over them all.
        const space = footprintOccupied(nc, nr)
        if (space === 'blocked' && !isFly) continue

        if (stepCrossesWall(cur.col, cur.row, nc, nr)) continue

        let baseCells = 1
        let nextParity = cur.parity
        if (!hex && isDiag) {
          if (diagonalRule === 'alternating') {
            baseCells = cur.parity === 1 ? 2 : 1
            nextParity = cur.parity === 0 ? 1 : 0
          } else if (diagonalRule === 'euclidean') {
            baseCells = Math.SQRT2
          }
        }

        // Difficult Terrain is not cumulative: a creature standing in mud costs what the mud does.
        const difficult = footprintDifficult(nc, nr) || (space === 'difficult' && !isFly)
        const multiplier = 1 + (difficult ? 1 : 0) + (crawling ? 1 : 0)
        const stepCost = baseCells * multiplier * scale.feetPerCell
        const nextCost = cur.cost + stepCost

        if (nextCost > dashSpeed + eps) continue

        const nsk = stateKey(nc, nr, nextParity)
        const prev = dist.get(nsk)
        if (prev !== undefined && prev <= nextCost + eps) continue

        dist.set(nsk, nextCost)
        heap.push({ col: nc, row: nr, parity: nextParity, cost: nextCost })

        // Record valid end placements (nobody ends a move in another creature's space).
        if (space === null) {
          const pk = cellKey(nc, nr)
          const existing = bestPlacement.get(pk)
          if (!existing || nextCost < existing.cost - eps) {
            bestPlacement.set(pk, { col: nc, row: nr, cost: nextCost, difficult })
          }
        }
      }
    }
  }

  // Prone, a creature crawls or stands up, for half its Speed rounded down, and
  // each square takes the cheaper. Within one move crawling is never the worse
  // of the two; with a Dash, standing goes further. There is no crawling through
  // the air, so a flyer stands.
  if (!prone || !isFly) flood(0, prone)
  if (prone) flood(Math.floor(effectiveSpeed / 2), false)

  // Expand valid placements to highlighted grid cells, excluding the token's starting footprint.
  const originFootprint = new Set<string>()
  for (let dy = fpLow; dy <= fpHigh; dy++) {
    for (let dx = fpLow; dx <= fpHigh; dx++) {
      originFootprint.add(cellKey(originCol + dx, originRow + dy))
    }
  }

  const cellBest = new Map<string, ReachableCell>()
  for (const placement of bestPlacement.values()) {
    for (let dy = fpLow; dy <= fpHigh; dy++) {
      for (let dx = fpLow; dx <= fpHigh; dx++) {
        const cc = placement.col + dx
        const cr = placement.row + dy
        const ck = cellKey(cc, cr)
        if (originFootprint.has(ck)) continue
        const existing = cellBest.get(ck)
        if (!existing || placement.cost < existing.cost - eps) {
          const roundedCost = Math.round(placement.cost * 100) / 100
          cellBest.set(ck, {
            col: cc,
            row: cr,
            center: centerOf(cc, cr),
            cost: roundedCost,
            band: placement.cost <= effectiveSpeed + eps ? 'move' : 'dash',
            difficult: cellIsDifficult(cc, cr),
          })
        }
      }
    }
  }

  return {
    gridType,
    cellSize: scale.cell,
    offsetX,
    offsetY,
    origin: { col: originCol, row: originRow, center: originCenter },
    footprint,
    speed: effectiveSpeed,
    dashSpeed,
    mode: normalizedMode,
    cells: [...cellBest.values()],
    truncated,
  }
}
