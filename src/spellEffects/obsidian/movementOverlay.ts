// Temporary movement-range highlight overlay drawn over an open Atlas VTT map
// canvas (MYDND-320). Uses only runtime accessors (no `require('atlas-vtt')`,
// no PixiJS dependency) and never writes to Atlas' store or undo stack.

import type { App } from 'obsidian'

import { casterId, type Point } from '../model/beam'
import { hexVertices, isHexGrid, reachableCells, type ReachableCell, type ReachableResult } from '../model/movement'
import { mapIsOff, trackOnMap } from './onTheMap'
import { atlasTab, gridMetaOf, scaleOf, spacesOn, type AtlasTab, type ViewportLike } from './scene'

const OVERLAY_CLASS = 'my-dnd-vault__atlas-overlay'

interface ModePalette {
  moveFill: string
  moveStroke: string
  dashFill: string
  dashStroke: string
  hatch: string
}

const MODE_PALETTES: Record<string, ModePalette> = {
  walk: {
    moveFill: 'rgba(45, 168, 218, 0.28)',
    moveStroke: 'rgba(72, 200, 245, 0.72)',
    dashFill: 'rgba(235, 176, 66, 0.16)',
    dashStroke: 'rgba(242, 192, 92, 0.52)',
    hatch: 'rgba(255, 255, 255, 0.26)',
  },
  fly: {
    moveFill: 'rgba(118, 150, 255, 0.28)',
    moveStroke: 'rgba(148, 178, 255, 0.76)',
    dashFill: 'rgba(235, 176, 66, 0.16)',
    dashStroke: 'rgba(242, 192, 92, 0.52)',
    hatch: 'rgba(255, 255, 255, 0.24)',
  },
  swim: {
    moveFill: 'rgba(38, 148, 210, 0.28)',
    moveStroke: 'rgba(80, 186, 240, 0.72)',
    dashFill: 'rgba(235, 176, 66, 0.16)',
    dashStroke: 'rgba(242, 192, 92, 0.52)',
    hatch: 'rgba(255, 255, 255, 0.26)',
  },
  climb: {
    moveFill: 'rgba(86, 184, 120, 0.28)',
    moveStroke: 'rgba(120, 214, 152, 0.72)',
    dashFill: 'rgba(235, 176, 66, 0.16)',
    dashStroke: 'rgba(242, 192, 92, 0.52)',
    hatch: 'rgba(255, 255, 255, 0.26)',
  },
  burrow: {
    moveFill: 'rgba(208, 148, 68, 0.28)',
    moveStroke: 'rgba(235, 178, 96, 0.72)',
    dashFill: 'rgba(235, 176, 66, 0.16)',
    dashStroke: 'rgba(242, 192, 92, 0.52)',
    hatch: 'rgba(255, 255, 255, 0.26)',
  },
}

const paletteFor = (mode: string): ModePalette => MODE_PALETTES[mode] ?? MODE_PALETTES.walk

export interface MovementRangeRequest {
  mode: string
  speed: number
  prone?: boolean
  includeDash?: boolean
  /** Called once whenever this overlay is cleared (toggle, Escape, token move, replaced, map closed or plugin off). */
  onClear?: () => void
  /** Sheet's own document, so Escape also works when Atlas is in a pop-out window. */
  sheetDocument?: Document | null
}

export type MovementRangeOutcome =
  | { kind: 'none' }
  | { kind: 'no-caster' }
  | { kind: 'no-speed' }
  | {
      kind: 'shown'
      result: ReachableResult
      moveCells: number
      dashCells: number
      clear: () => void
    }

interface ActiveOverlay {
  clear: () => void
}

/** At most one movement highlight lives on the map at a time. */
let activeOverlay: ActiveOverlay | null = null

/** Clears whichever movement-range highlight is currently shown, if any. */
export function clearMovementRange(): void {
  activeOverlay?.clear()
}

function worldToScreenMatrix(viewport: ViewportLike | null): [number, number, number, number, number, number] {
  if (typeof viewport?.toScreen !== 'function') return [1, 0, 0, 1, 0, 0]
  const p0 = viewport.toScreen(0, 0)
  const px = viewport.toScreen(1, 0)
  const py = viewport.toScreen(0, 1)
  if (!p0 || !px || !py) return [1, 0, 0, 1, 0, 0]
  return [px.x - p0.x, px.y - p0.y, py.x - p0.x, py.y - p0.y, p0.x, p0.y]
}

function traceCell(ctx: CanvasRenderingContext2D, cell: ReachableCell, result: ReachableResult): void {
  if (isHexGrid(result.gridType)) {
    const verts = hexVertices(cell.center, result.gridType, result.cellSize)
    ctx.moveTo(verts[0].x, verts[0].y)
    for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y)
    ctx.closePath()
  } else {
    const half = result.cellSize / 2
    ctx.rect(cell.center.x - half, cell.center.y - half, result.cellSize, result.cellSize)
  }
}

function drawResult(
  canvas: HTMLCanvasElement,
  hostCanvas: HTMLElement,
  viewport: ViewportLike | null,
  result: ReachableResult,
): void {
  const win = hostCanvas.ownerDocument?.defaultView
  const dpr = typeof win?.devicePixelRatio === 'number' && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1
  const cssW = hostCanvas.clientWidth || hostCanvas.offsetWidth || (hostCanvas as HTMLCanvasElement).width || 0
  const cssH = hostCanvas.clientHeight || hostCanvas.offsetHeight || (hostCanvas as HTMLCanvasElement).height || 0
  if (cssW <= 0 || cssH <= 0) return

  const pixelW = Math.round(cssW * dpr)
  const pixelH = Math.round(cssH * dpr)
  if (canvas.width !== pixelW) canvas.width = pixelW
  if (canvas.height !== pixelH) canvas.height = pixelH

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, pixelW, pixelH)

  const [a, b, c, d, e, f] = worldToScreenMatrix(viewport)
  const scale = Math.hypot(a, b) || 1
  ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr)

  const palette = paletteFor(result.mode)
  const moveCells = result.cells.filter(cell => cell.band === 'move')
  const dashCells = result.cells.filter(cell => cell.band === 'dash')
  const lineWidth = Math.max(1, 1.5 / scale)

  // Dash band first, with a dashed border so normal and Dash stay distinct without colour alone.
  if (dashCells.length > 0) {
    ctx.beginPath()
    for (const cell of dashCells) traceCell(ctx, cell, result)
    ctx.fillStyle = palette.dashFill
    ctx.fill()
    ctx.strokeStyle = palette.dashStroke
    ctx.lineWidth = lineWidth
    ctx.setLineDash([Math.max(4, 6 / scale), Math.max(3, 4 / scale)])
    ctx.stroke()
    ctx.setLineDash([])
  }

  // Normal move band with a crisp solid border.
  if (moveCells.length > 0) {
    ctx.beginPath()
    for (const cell of moveCells) traceCell(ctx, cell, result)
    ctx.fillStyle = palette.moveFill
    ctx.fill()
    ctx.strokeStyle = palette.moveStroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }

  // Diagonal hatch marks on difficult terrain cells (ground modes only).
  if (result.mode !== 'fly') {
    const difficultCells = result.cells.filter(cell => cell.difficult)
    if (difficultCells.length > 0) {
      const inset = result.cellSize * 0.28
      ctx.beginPath()
      for (const cell of difficultCells) {
        ctx.moveTo(cell.center.x - inset, cell.center.y + inset)
        ctx.lineTo(cell.center.x + inset, cell.center.y - inset)
      }
      ctx.strokeStyle = palette.hatch
      ctx.lineWidth = Math.max(1, 1.25 / scale)
      ctx.stroke()
    }
  }
}

function mountCanvas(tab: AtlasTab, result: ReachableResult): { remove: () => void; redraw: () => void } {
  const host = tab.canvas
  const doc = host?.ownerDocument
  const parent = host?.parentElement
  if (!host || !doc || !parent) {
    return { remove: () => {}, redraw: () => {} }
  }

  const overlay = doc.createElement('canvas')
  overlay.className = OVERLAY_CLASS
  overlay.setAttribute('aria-hidden', 'true')
  parent.insertBefore(overlay, host.nextSibling)

  const redraw = (): void => {
    drawResult(overlay, host, tab.viewport, result)
  }
  redraw()

  const vp = tab.viewport
  vp?.on?.('moved', redraw)
  vp?.on?.('zoomed', redraw)

  let ro: ResizeObserver | null = null
  const RO = doc.defaultView?.ResizeObserver
  if (typeof RO === 'function') {
    ro = new RO(redraw)
    ro.observe(host)
  }

  const remove = (): void => {
    vp?.off?.('moved', redraw)
    vp?.off?.('zoomed', redraw)
    ro?.disconnect()
    overlay.remove()
  }
  return { remove, redraw }
}

const samePos = (a: Point | null, b: Point | null): boolean =>
  a !== null && b !== null && a.x === b.x && a.y === b.y

/**
 * Computes and renders the reachable grid cells for `character` on the active
 * Atlas VTT map. Replaces any previous movement highlight and clears itself
 * on Escape, when the token moves / changes floor, when the map's tab closes and
 * when the plugin is turned off (`onTheMap.ts`).
 */
export function showMovementRange(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  request: MovementRangeRequest,
): MovementRangeOutcome {
  clearMovementRange()

  const tab = atlasTab(app)
  if (!tab || mapIsOff()) return { kind: 'none' }

  const state = tab.store.getState()
  const tokens = state?.objects?.tokens
  if (!tokens) return { kind: 'none' }

  const tokenId = casterId(tokens, character)
  const token = tokenId ? tokens[tokenId] : undefined
  if (!tokenId || !token || !Number.isFinite(token.x) || !Number.isFinite(token.y)) {
    return { kind: 'no-caster' }
  }

  if (!(request.speed > 0)) return { kind: 'no-speed' }

  const scale = scaleOf(tab)
  const { gridType, offsetX, offsetY, diagonalRule } = gridMetaOf(tab)
  const result = reachableCells({
    tokens,
    walls: state.objects?.walls,
    mapFeatures: state.objects?.mapFeatures,
    floors: state.levels,
    tokenId,
    speed: request.speed,
    mode: request.mode,
    scale,
    gridType,
    offsetX,
    offsetY,
    diagonalRule,
    prone: request.prone ?? false,
    includeDash: request.includeDash ?? true,
    spaces: spacesOn(app, tab, tokenId),
  })
  if (!result) return { kind: 'no-caster' }

  const mounted = mountCanvas(tab, result)
  const doc = tab.canvas?.ownerDocument ?? null
  const extraDoc = request.sheetDocument && request.sheetDocument !== doc ? request.sheetDocument : null
  const startPos: Point = { x: token.x as number, y: token.y as number }
  const startLevel = token.level

  let cleared = false
  let unsubscribeStore: (() => void) | null = null

  const clear = (): void => {
    if (cleared) return
    cleared = true
    forget()
    mounted.remove()
    unsubscribeStore?.()
    doc?.removeEventListener('keydown', onKey, true)
    extraDoc?.removeEventListener('keydown', onKey, true)
    if (activeOverlay === handle) activeOverlay = null
    request.onClear?.()
  }

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') clear()
  }

  const forget = trackOnMap(clear, tab.store)
  const handle: ActiveOverlay = { clear }
  activeOverlay = handle

  doc?.addEventListener('keydown', onKey, true)
  extraDoc?.addEventListener('keydown', onKey, true)
  if (typeof tab.store.subscribe === 'function') {
    const off = tab.store.subscribe(nextState => {
      const next = nextState?.objects?.tokens?.[tokenId]
      const nextPos =
        next && Number.isFinite(next.x) && Number.isFinite(next.y)
          ? { x: next.x as number, y: next.y as number }
          : null
      if (!next || !samePos(startPos, nextPos) || next.level !== startLevel) {
        clear()
      }
    })
    if (typeof off === 'function') unsubscribeStore = off as () => void
  }

  const moveCells = result.cells.filter(c => c.band === 'move').length
  const dashCells = result.cells.length - moveCells

  return { kind: 'shown', result, moveCells, dashCells, clear }
}
