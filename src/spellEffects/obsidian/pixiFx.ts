// Procedural spell effects on Atlas' own PixiJS 8 stage (MYDND-339): the
// particle and choreography engine of `spell-animations.html` (`fxEngine.ts`,
// `fxCast.ts`, `fxAreas.ts`, `fxDraw.ts`) rendered natively on Atlas' WebGL
// renderer using pooled GPU `Sprite`s (with pre-baked white-on-alpha static
// stamp textures from `fxTextures.ts`) and 4 reusable `Graphics` batches.
// Zero per-frame Canvas 2D draws, zero per-frame `texImage2D` uploads, and
// nothing of Atlas or Pixi is imported.

import type { App } from 'obsidian'

import type { Point } from '../model/beam'
import { Engine, type Effect } from '../model/fxEngine'
import type { FtPoint, FxCast } from '../model/fxProfiles'
import { castSpell } from './fxCast'
import { DESIGN_PX_PER_FT, drawDecals, drawLights, drawParticles, type Draw, type FxLayer, type FxPainter } from './fxDraw'
import { STAMP_KINDS, STAMP_SPECS, paintStamp, type StampKind } from './fxTextures'
import { mapIsOff, trackOnMap } from './onTheMap'
import { atlasTab, scaleOf, windowOf, type AtlasTab } from './scene'

/**
 * ## Why native PixiJS 8 sprites + Graphics (Pass 2)
 *
 * Pass 1 drew into an offscreen Canvas 2D up to 2048×2048 and uploaded it via
 * `texture.source.update()` every tick. Live profiling on Atlas 0.22.1 (165 Hz)
 * exposed two ceilings inherent to that approach:
 *
 * 1. Large spells (60 ft cones, cylinders, walls) pushed 1.5–1.8 GB/s of
 *    Skia→WebGL texture uploads and triggered 20–97 ms GPU surface alloc/GC
 *    hitches (`cone60` dropped 25% of frames; `cylinder` spiked to 96.9 ms).
 * 2. Offscreen canvases cannot blend additively (`lighter`) against Atlas' map
 *    underneath; they blit as `normal`.
 *
 * Instead, `fxTextures.ts` paints 16 tiny white-on-alpha templates (16–128 px,
 * ~350 KB total VRAM) **once per Pixi app**, then every frame renders purely
 * through pooled Pixi `Sprite`s (`tint`, `alpha`, `scale`, `rotation`, hardware
 * `blendMode = 'normal' | 'add'` on leaf display objects — never on a
 * `Container`, which would force an extra RenderTexture pass) plus 4 reusable
 * `Graphics` batches. One shared `FxHost` per Atlas viewport runs overlapping
 * casts (4-beam Eldritch Blast, simultaneous area spells) on a single ticker
 * and detaches completely when idle.
 *
 * ## AGPL / no-Pixi boundary
 *
 * Neither Atlas nor PixiJS is imported: `Container`, `Sprite`, `Graphics` and
 * `Texture` are read off display objects already on `app.stage` (walking each
 * prototype chain to Pixi's base class, since Atlas' token sprite subclass
 * requires constructor options). Where any is missing, `fxReady` is false and
 * the cast keeps Atlas' own look.
 *
 * ## What sees it
 *
 * The root `Container` is a child of Atlas' viewport, so it pans and zooms with
 * the map in native world coordinates (sharp at any zoom, no `MAX_CANVAS` cap),
 * and Atlas' player window renders the same stage (`withPlayerSafeFrame`). It
 * is never written to Atlas' store or undo history; hidden casters keep Atlas'
 * own look so the player window never reveals them.
 */

interface PixiContainer {
  children?: unknown
  destroyed?: boolean
  label?: string
  zIndex?: number
  visible?: boolean
  alpha?: number
  addChild?: (child: unknown) => unknown
  removeChild?: (child: unknown) => unknown
  destroy?: (options?: unknown) => void
}

interface PixiSprite extends PixiContainer {
  texture: PixiTexture
  anchor: { x?: number; y?: number; set?: (x: number, y?: number) => void }
  x: number
  y: number
  rotation: number
  tint: number
  blendMode: string
  scale: { x?: number; y?: number; set?: (x: number, y?: number) => void }
}

interface PixiGraphics extends PixiContainer {
  blendMode: string
  clear(): PixiGraphics
  circle(x: number, y: number, r: number): PixiGraphics
  arc(x: number, y: number, r: number, start: number, end: number): PixiGraphics
  moveTo(x: number, y: number): PixiGraphics
  lineTo(x: number, y: number): PixiGraphics
  closePath(): PixiGraphics
  poly(pts: readonly number[], close?: boolean): PixiGraphics
  fill(style: { color: number; alpha: number }): PixiGraphics
  stroke(style: { color: number; width: number; alpha: number; cap?: string; join?: string }): PixiGraphics
}

interface PixiTexture {
  destroyed?: boolean
  destroy?: (destroySource?: boolean) => void
}

interface TextureClass {
  from(source: unknown, skipCache?: boolean): PixiTexture
}

type ContainerClass = new () => PixiContainer
type SpriteClass = new (texture: PixiTexture) => PixiSprite
type GraphicsClass = new () => PixiGraphics

interface PixiApp {
  stage?: PixiContainer
  canvas?: { ownerDocument?: { createElement?: (tag: 'canvas') => HTMLCanvasElement } } | null
  ticker?: { add?: (fn: (ticker: { deltaMS?: number }) => void) => unknown; remove?: (fn: (ticker: { deltaMS?: number }) => void) => unknown }
}

interface Stage {
  ticker: NonNullable<PixiApp['ticker']>
  viewport: PixiContainer
  doc: object
  Container: ContainerClass
  Sprite: SpriteClass
  Graphics: GraphicsClass
  Texture: TextureClass
  makeCanvas(width: number, height: number): HTMLCanvasElement | null
}

const isSprite = (value: unknown): value is PixiSprite => {
  const s = value as { texture?: unknown; anchor?: unknown } | null
  return !!s && typeof s === 'object' && !!s.texture && typeof s.texture === 'object' && !!s.anchor && typeof s.anchor === 'object'
}

const isGraphics = (value: unknown): value is PixiGraphics => {
  const g = value as { context?: unknown; clear?: unknown; circle?: unknown; stroke?: unknown } | null
  return (
    !!g &&
    typeof g === 'object' &&
    !!g.context &&
    typeof g.context === 'object' &&
    typeof g.clear === 'function' &&
    typeof g.circle === 'function' &&
    typeof g.stroke === 'function'
  )
}

/**
 * The class whose prototype itself defines `member`, up `value`'s chain: Pixi's
 * own base class, not a subclass of Atlas' that may want constructor options.
 */
function baseClass(value: unknown, member: string): unknown {
  let proto: unknown = value === null || typeof value !== 'object' ? null : Object.getPrototypeOf(value)
  while (proto && !Object.prototype.hasOwnProperty.call(proto, member)) proto = Object.getPrototypeOf(proto)
  return proto ? (proto as { constructor?: unknown }).constructor : null
}

/** Finds the first Sprite and first Graphics under `root` in one breadth-first pass (at most 5,000 nodes). */
function discoverDisplayClasses(root: unknown): { sprite: PixiSprite | null; graphics: PixiGraphics | null } {
  const queue: unknown[] = [root]
  let sprite: PixiSprite | null = null
  let graphics: PixiGraphics | null = null
  for (let head = 0; head < queue.length && head < 5000; head++) {
    const node = queue[head]
    if (!sprite && isSprite(node)) sprite = node
    if (!graphics && isGraphics(node)) graphics = node
    if (sprite && graphics) break
    const children = (node as PixiContainer | null)?.children
    if (Array.isArray(children)) for (let i = 0; i < children.length; i++) queue.push(children[i])
  }
  return { sprite, graphics }
}

/** Atlas' ticker, viewport, Pixi display classes and canvas factory, or null where any is missing. */
function stageOf(tab: AtlasTab): Stage | null {
  const renderer = tab.renderer as { getAppInstance?: () => unknown } | null
  const app = (typeof renderer?.getAppInstance === 'function' ? renderer.getAppInstance() : null) as PixiApp | null
  const viewport = tab.viewport as PixiContainer | null
  if (!app?.stage || !viewport || typeof viewport.addChild !== 'function') return null
  const ticker = app.ticker
  if (typeof ticker?.add !== 'function' || typeof ticker.remove !== 'function') return null
  const { sprite, graphics } = discoverDisplayClasses(app.stage)
  const Sprite = baseClass(sprite, 'texture')
  const Graphics = baseClass(graphics, 'context')
  const Texture = (sprite?.texture as { constructor?: Partial<TextureClass> } | undefined)?.constructor
  const Container = baseClass(app.stage, 'addChild') ?? (app.stage as { constructor?: unknown }).constructor
  const doc = app.canvas?.ownerDocument
  const create = doc?.createElement
  if (
    typeof Container !== 'function' ||
    typeof Sprite !== 'function' ||
    typeof Graphics !== 'function' ||
    typeof Texture?.from !== 'function' ||
    typeof create !== 'function' ||
    !doc
  ) {
    return null
  }
  const makeCanvas = (width: number, height: number): HTMLCanvasElement | null => {
    const canvas = create.call(doc, 'canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return {
    ticker,
    viewport,
    doc,
    Container: Container as ContainerClass,
    Sprite: Sprite as SpriteClass,
    Graphics: Graphics as GraphicsClass,
    Texture: Texture as TextureClass,
    makeCanvas,
  }
}

/** Whether a procedural effect can be drawn on this map now. */
export const fxReady = (tab: AtlasTab | null): boolean => !!tab && stageOf(tab) !== null

/** Whether the open map can take a procedural effect now: read when Cast is pressed. */
export const canDrawFx = (app: App): boolean => fxReady(atlasTab(app))

/** A cast placed on the map: its points in map pixels, its sizes in feet. */
export interface MapCast extends Omit<FxCast, 'caster' | 'aim' | 'hits'> {
  caster: Point
  aim: Point
  hits: readonly Point[]
}

/** The label on our root container in Atlas' viewport. */
export const FX_LABEL = 'my-dnd-vault-fx'

type StampAtlas = Record<StampKind, PixiTexture>

/** Static stamp textures cached once per `(document, TextureClass)` (~350 KB total VRAM, zero per-cast uploads). */
const ATLAS_CACHE = new WeakMap<object, Map<TextureClass, StampAtlas>>()

function stampAtlasFor(stage: Stage): StampAtlas | null {
  let byClass = ATLAS_CACHE.get(stage.doc)
  if (!byClass) {
    byClass = new Map()
    ATLAS_CACHE.set(stage.doc, byClass)
  }
  const existing = byClass.get(stage.Texture)
  if (existing && !existing.glow.destroyed) return existing
  const built = {} as StampAtlas
  for (const kind of STAMP_KINDS) {
    const spec = STAMP_SPECS[kind]
    const c = stage.makeCanvas(spec.width, spec.height)
    const g = c?.getContext('2d') ?? null
    if (!c || !g) return null
    paintStamp(g, kind)
    built[kind] = stage.Texture.from(c, true)
  }
  byClass.set(stage.Texture, built)
  return built
}

interface SpritePool {
  readonly container: PixiContainer
  readonly blendMode: 'normal' | 'add'
  readonly sprites: PixiSprite[]
  readonly kinds: StampKind[]
  used: number
  prevUsed: number
}

interface PendingCast {
  readonly effects: readonly Effect<Draw>[]
  readonly settle: () => void
  readonly clearTimers: () => void
}

interface FxHost {
  readonly root: PixiContainer
  readonly engine: Engine<Draw>
  readonly pools: Record<FxLayer, SpritePool>
  readonly decalNormalGfx: PixiGraphics
  readonly decalAddGfx: PixiGraphics
  readonly fxNormalGfx: PixiGraphics
  readonly fxAddGfx: PixiGraphics
  readonly painter: FxPainter
  readonly casts: Set<PendingCast>
  stage: Stage
  atlas: StampAtlas
  attached: boolean
  /** Off the list of what is on the map (`onTheMap.ts`); set while attached. */
  forget: (() => void) | null
  ticking: boolean
  readonly tick: (ticker: { deltaMS?: number }) => void
}

/** One shared pooled GPU FX host per Atlas viewport. */
const HOSTS = new WeakMap<object, FxHost>()

function makePool(stage: Stage, root: PixiContainer, blendMode: 'normal' | 'add'): SpritePool {
  const container = new stage.Container()
  root.addChild?.(container)
  return { container, blendMode, sprites: [], kinds: [], used: 0, prevUsed: 0 }
}

function makeGfx(stage: Stage, root: PixiContainer, blendMode: 'normal' | 'add'): PixiGraphics {
  const g = new stage.Graphics()
  g.blendMode = blendMode
  root.addChild?.(g)
  return g
}

function createHost(stage: Stage, atlas: StampAtlas): FxHost {
  const root = new stage.Container()
  root.label = FX_LABEL
  root.zIndex = 1_000_000

  // Z-order matches spell-animations.html: decals -> lights -> effects -> particles.
  const decalNormal = makePool(stage, root, 'normal')
  const decalNormalGfx = makeGfx(stage, root, 'normal')
  const decalAdd = makePool(stage, root, 'add')
  const decalAddGfx = makeGfx(stage, root, 'add')
  const light = makePool(stage, root, 'add')
  const fxNormal = makePool(stage, root, 'normal')
  const fxNormalGfx = makeGfx(stage, root, 'normal')
  const fxAdd = makePool(stage, root, 'add')
  const fxAddGfx = makeGfx(stage, root, 'add')
  const partNormal = makePool(stage, root, 'normal')
  const partAdd = makePool(stage, root, 'add')

  const pools: Record<FxLayer, SpritePool> = { decalNormal, decalAdd, light, fxNormal, fxAdd, partNormal, partAdd }
  const poolList = Object.values(pools)
  const engine = new Engine<Draw>()
  const casts = new Set<PendingCast>()

  const gfxFor = (add: boolean, decal?: boolean): PixiGraphics =>
    decal ? (add ? decalAddGfx : decalNormalGfx) : add ? fxAddGfx : fxNormalGfx

  const host: FxHost = {
    root,
    engine,
    pools,
    decalNormalGfx,
    decalAddGfx,
    fxNormalGfx,
    fxAddGfx,
    casts,
    stage,
    atlas,
    attached: false,
    forget: null,
    ticking: false,
    painter: {
      pxPerFt: DESIGN_PX_PER_FT,
      unitPx: 1,
      stamp(layer, kind, x, y, w, h, color, alpha, rotation = 0) {
        if (alpha <= 0.004 || w <= 0 || h <= 0) return
        const pool = pools[layer]
        const spec = STAMP_SPECS[kind]
        const tex = host.atlas[kind]
        const idx = pool.used++
        let sp = pool.sprites[idx]
        if (!sp) {
          sp = new host.stage.Sprite(tex)
          sp.blendMode = pool.blendMode
          sp.anchor?.set?.(spec.ax, spec.ay)
          pool.container.addChild?.(sp)
          pool.sprites[idx] = sp
          pool.kinds[idx] = kind
        } else if (pool.kinds[idx] !== kind || sp.texture !== tex) {
          sp.texture = tex
          sp.anchor?.set?.(spec.ax, spec.ay)
          pool.kinds[idx] = kind
        }
        sp.x = x
        sp.y = y
        sp.scale?.set?.(w / spec.width, h / spec.height)
        sp.tint = color
        sp.alpha = alpha
        sp.rotation = rotation
        sp.visible = true
      },
      strokeCircle(add, x, y, r, color, alpha, width, decal) {
        if (alpha <= 0.004 || r <= 0 || width <= 0) return
        gfxFor(add, decal).circle(x, y, r).stroke({ color, width, alpha, cap: 'round', join: 'round' })
      },
      fillCircle(add, x, y, r, color, alpha, decal) {
        if (alpha <= 0.004 || r <= 0) return
        gfxFor(add, decal).circle(x, y, r).fill({ color, alpha })
      },
      strokeArc(add, x, y, r, start, end, color, alpha, width) {
        if (alpha <= 0.004 || r <= 0 || width <= 0) return
        // Move to arc start so Pixi doesn't connect from the previous subpath.
        const sx = x + Math.cos(start) * r
        const sy = y + Math.sin(start) * r
        gfxFor(add, false).moveTo(sx, sy).arc(x, y, r, start, end).stroke({ color, width, alpha, cap: 'round' })
      },
      strokeLine(add, x1, y1, x2, y2, color, alpha, width, decal) {
        if (alpha <= 0.004 || width <= 0) return
        gfxFor(add, decal).moveTo(x1, y1).lineTo(x2, y2).stroke({ color, width, alpha, cap: 'round' })
      },
      strokePath(add, pts, color, alpha, width, close = false, decal) {
        if (alpha <= 0.004 || width <= 0 || pts.length < 4) return
        const g = gfxFor(add, decal)
        g.moveTo(pts[0], pts[1])
        for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1])
        if (close) g.closePath()
        g.stroke({ color, width, alpha, cap: 'round', join: 'round' })
      },
      fillPoly(add, pts, color, alpha, decal) {
        if (alpha <= 0.004 || pts.length < 6) return
        gfxFor(add, decal).poly(pts, true).fill({ color, alpha })
      },
    },
    tick(ticker) {
      if (host.root.destroyed || host.stage.viewport.destroyed) return detachHost(host, true)
      const ms = typeof ticker?.deltaMS === 'number' && Number.isFinite(ticker.deltaMS) ? ticker.deltaMS : 16.7
      try {
        host.engine.update(Math.min(0.05, Math.max(0, ms / 1000)))
        settleFinishedCasts(host)
        if (host.engine.idle) return detachHost(host, false)
        drawHost(host, poolList)
      } catch {
        return detachHost(host, true)
      }
    },
  }
  return host
}

function drawHost(host: FxHost, pools: readonly SpritePool[]): void {
  for (let i = 0; i < pools.length; i++) pools[i].used = 0
  host.decalNormalGfx.clear()
  host.decalAddGfx.clear()
  host.fxNormalGfx.clear()
  host.fxAddGfx.clear()

  drawDecals(host.painter, host.engine.decals)
  drawLights(host.painter, host.engine.lights)
  for (let i = 0; i < host.engine.effects.length; i++) host.engine.effects[i].draw(host.painter)
  drawParticles(host.painter, host.engine.particles)

  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i]
    for (let j = pool.used; j < pool.prevUsed; j++) pool.sprites[j].visible = false
    pool.prevUsed = pool.used
  }
}

function settleFinishedCasts(host: FxHost): void {
  for (const c of [...host.casts]) {
    const stillRunning = c.effects.some(fx => host.engine.effects.includes(fx))
    if (!stillRunning) c.settle()
  }
}

function detachHost(host: FxHost, resetEngine: boolean): void {
  if (resetEngine) {
    host.engine.effects.length = 0
    host.engine.particles.length = 0
    host.engine.lights.length = 0
    host.engine.decals.length = 0
  }
  for (const pool of Object.values(host.pools)) {
    for (let i = 0; i < pool.prevUsed; i++) pool.sprites[i].visible = false
    pool.used = 0
    pool.prevUsed = 0
  }
  if (!host.root.destroyed) {
    try {
      host.decalNormalGfx.clear()
      host.decalAddGfx.clear()
      host.fxNormalGfx.clear()
      host.fxAddGfx.clear()
    } catch {
      // Graphics context may already be broken; still detach the container and ticker below.
    }
  }
  if (host.ticking) {
    host.ticking = false
    host.stage.ticker.remove?.(host.tick)
  }
  if (host.attached) {
    host.attached = false
    host.forget?.()
    host.forget = null
    if (!host.root.destroyed && !host.stage.viewport.destroyed) {
      host.stage.viewport.removeChild?.(host.root)
    }
  }
  if (resetEngine && HOSTS.get(host.stage.viewport) === host) {
    HOSTS.delete(host.stage.viewport)
  }
  for (const c of [...host.casts]) {
    c.clearTimers()
    c.settle()
  }
  host.casts.clear()
}

function hostFor(stage: Stage, atlas: StampAtlas): FxHost {
  const existing = HOSTS.get(stage.viewport)
  if (existing && !existing.root.destroyed) {
    existing.stage = stage
    existing.atlas = atlas
    return existing
  }
  const created = createHost(stage, atlas)
  HOSTS.set(stage.viewport, created)
  return created
}

/** How much of the engine was in use before a cast, to put it back to. */
type Filled = Record<'effects' | 'particles' | 'lights' | 'decals', number>

const filled = ({ engine }: FxHost): Filled => ({
  effects: engine.effects.length,
  particles: engine.particles.length,
  lights: engine.lights.length,
  decals: engine.decals.length,
})

/**
 * Takes a cast that failed as it started back out of the host (MYDND-463). The
 * other casts keep running; with none, the whole layer goes, or it would sit on
 * the map with no ticker to end it.
 */
function dropFailed(host: FxHost, before: Filled): void {
  if (host.casts.size === 0) {
    detachHost(host, true)
    return
  }
  const { engine } = host
  for (const kind of ['effects', 'particles', 'lights', 'decals'] as const) {
    engine[kind].length = Math.min(engine[kind].length, before[kind])
  }
}

/**
 * Plays a cast natively on Atlas' PixiJS 8 stage and settles once its effect
 * has run (its particles and decals fade on after), or answers null where the
 * stage cannot take it, or fails as it starts, so the caller falls back to
 * Atlas' own look. Null too once the plugin is off.
 *
 * Overlapping casts (such as a multi-beam Eldritch Blast volley) share one
 * pooled GPU `FxHost` per viewport and settle independently as each beam ends.
 * A covered window stops the ticker, so fallback timers settle and clear the
 * cast regardless.
 */
export function playSpellFx(tab: AtlasTab, onMap: MapCast): Promise<void> | null {
  const stage = mapIsOff() ? null : stageOf(tab)
  if (!stage) return null
  const { cell, feetPerCell } = scaleOf(tab)
  const mapPxPerFt = cell / feetPerCell
  if (!Number.isFinite(mapPxPerFt) || mapPxPerFt <= 0) return null
  const atlas = stampAtlasFor(stage)
  if (!atlas) return null

  const feet = (p: Point): FtPoint => ({ x: p.x / mapPxPerFt, y: p.y / mapPxPerFt })
  const cast: FxCast = { ...onMap, caster: feet(onMap.caster), aim: feet(onMap.aim), hits: onMap.hits.map(feet) }

  let host: FxHost
  try {
    host = hostFor(stage, atlas)
  } catch {
    // Built off the map, so there is nothing to take down.
    return null
  }
  const before = filled(host)
  let owned: Effect<Draw>[]
  try {
    host.painter.pxPerFt = mapPxPerFt
    host.painter.unitPx = mapPxPerFt / DESIGN_PX_PER_FT
    castSpell(host.engine, cast)
    owned = host.engine.effects.slice(before.effects)
    if (!host.attached) {
      stage.viewport.addChild?.(host.root)
      host.attached = true
      host.forget = trackOnMap(() => detachHost(host, true))
    }
    drawHost(host, Object.values(host.pools))
    if (!host.ticking) {
      stage.ticker.add?.(host.tick)
      host.ticking = true
    }
  } catch {
    dropFailed(host, before)
    return null
  }

  const longest = Math.max(0, ...owned.map(e => e.duration))
  const win = windowOf(tab)

  return new Promise<void>(done => {
    let settled = false
    let settleTimer: ReturnType<Window['setTimeout']> | undefined
    let clearTimer: ReturnType<Window['setTimeout']> | undefined
    const clearTimers = (): void => {
      if (settleTimer !== undefined) {
        win?.clearTimeout?.(settleTimer)
        settleTimer = undefined
      }
      if (clearTimer !== undefined) {
        win?.clearTimeout?.(clearTimer)
        clearTimer = undefined
      }
    }
    const settle = (): void => {
      if (settled) return
      settled = true
      if (settleTimer !== undefined) {
        win?.clearTimeout?.(settleTimer)
        settleTimer = undefined
      }
      done()
    }
    const entry: PendingCast = { effects: owned, settle, clearTimers }
    host.casts.add(entry)
    settleTimer = win?.setTimeout(settle, (longest + 1.5) * 1000)
    clearTimer = win?.setTimeout(() => {
      clearTimers()
      settle()
      host.casts.delete(entry)
      // Remove any still-pending effects of this cast (covered window) and detach if none left.
      for (const fx of owned) {
        const i = host.engine.effects.indexOf(fx)
        if (i >= 0) host.engine.effects.splice(i, 1)
      }
      if (host.casts.size === 0 && host.engine.effects.length === 0) detachHost(host, true)
    }, (longest + 6) * 1000)
  })
}
