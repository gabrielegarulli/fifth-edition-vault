/**
 * A fake Atlas VTT map, as `spellEffects/obsidian/bridge.ts` reaches it
 * (MYDND-211): a workspace leaf whose view has `atlasStore` and a renderer.
 *
 * The store holds what the test hands it, plus Atlas' writes as recorders:
 * `moveToken` and `updateToken` change the tokens, `addMeasure` and
 * `deleteMeasure` keep the bolts, and `select` stands in for a click on a token.
 * What it proves is the bridge's side of the chain; whether Atlas still has this
 * shape is checked in Obsidian, since the chain is undeclared.
 *
 * Imports nothing from `obsidian`, so the `logic` suite can use it too.
 */

export interface FakeMeasure {
  id: string
  shape?: string
  points?: { x: number; y: number }[]
  [key: string]: unknown
}

export interface FakeAtlasOptions {
  /** Merged into the store's state, over the defaults. */
  state?: Record<string, unknown>
  /** Pixels to a square, as the renderer's grid options say. 140 unless given. */
  cell?: number
  /** False for an Atlas with no renderer to ask. */
  renderer?: boolean
  /** False for an Atlas before 0.15.0, which keeps no measurements. */
  measures?: boolean
  /** False for a renderer with no canvas: nothing to time a bolt by, no document to hear Escape in. */
  canvas?: boolean
  /** True to mimic Atlas 0.21+ (`removeObjects` + `patchObject`) instead of legacy `deleteMeasure`. */
  modernRemoval?: boolean
  /** Per-system condition definitions exposed by `tokenRenderer.collectionRules().conditions()`. */
  conditionDefinitions?: readonly { id: string; name: string }[] | null
  /**
   * Atlas 0.22's animated tokens (MYDND-325): `addTokens`, and a `removeObjects`
   * that takes tokens too; the manifest says 0.22.2. Implies `modernRemoval`.
   */
  clips?: boolean
  /** The version the manifest reports, where a test wants an older one. */
  version?: string
  /**
   * A Pixi stage as Atlas 0.22.1 has one (MYDND-339): a viewport that takes
   * children, a ticker the test steps (`pixi.tick`), on the stage a token
   * sprite of Atlas' own subclass, whose constructor wants an argument, and a
   * document that makes canvases (`pixi.canvases`).
   */
  pixi?: boolean
}

/** Pixi's `Container`, as much of it as `pixiFx.ts` touches. */
export class FakeContainer {
  children: unknown[] = []
  label?: string
  zIndex = 0
  visible = true
  alpha = 1
  destroyed = false
  scale = {
    x: 1,
    y: 1,
    set(x: number, y = x) {
      this.x = x
      this.y = y
    },
  }
  addChild(child: unknown): unknown {
    this.children.push(child)
    return child
  }
  removeChild(child: unknown): unknown {
    this.children = this.children.filter(c => c !== child)
    return child
  }
  destroy(): void {
    this.destroyed = true
  }
}

/** Pixi's `Texture`: made `from` a canvas once per static stamp template. */
export class FakeTexture {
  destroyed = false
  source = {
    updates: 0,
    update() {
      this.updates++
    },
  }
  constructor(readonly canvas: unknown) {}
  static from(canvas: unknown): FakeTexture {
    return new FakeTexture(canvas)
  }
  destroy(): void {
    this.destroyed = true
  }
}

/** Pixi's `Sprite`: `texture` is its prototype's own, as Pixi's accessor is. */
export class FakeSprite extends FakeContainer {
  anchor = {
    x: 0,
    y: 0,
    set(x: number, y = x) {
      this.x = x
      this.y = y
    },
  }
  x = 0
  y = 0
  rotation = 0
  tint = 0xffffff
  blendMode = 'normal'
  viewUpdates = 0
  #texture: FakeTexture
  constructor(texture: FakeTexture) {
    super()
    this.#texture = texture
  }
  get texture(): FakeTexture {
    return this.#texture
  }
  set texture(texture: FakeTexture) {
    this.#texture = texture
  }
  onViewUpdate(): void {
    this.viewUpdates++
  }
}

/** Pixi's `Graphics`: `context` is its prototype's own, matching Pixi 8's accessor. */
export class FakeGraphics extends FakeContainer {
  blendMode = 'normal'
  draws = 0
  bad = 0
  broken = false
  #context: object = {}
  get context(): object {
    return this.#context
  }
  private check(...nums: unknown[]): void {
    if (this.broken) throw new Error('broken drawing')
    for (const v of nums) if (typeof v === 'number' && !Number.isFinite(v)) this.bad++
  }
  clear(): this {
    if (this.broken) throw new Error('broken drawing')
    return this
  }
  circle(x: number, y: number, r: number): this {
    this.check(x, y, r)
    return this
  }
  arc(x: number, y: number, r: number, start: number, end: number): this {
    this.check(x, y, r, start, end)
    return this
  }
  moveTo(x: number, y: number): this {
    this.check(x, y)
    return this
  }
  lineTo(x: number, y: number): this {
    this.check(x, y)
    return this
  }
  closePath(): this {
    this.check()
    return this
  }
  poly(pts: readonly number[]): this {
    this.check(...pts)
    return this
  }
  fill(style: { color: number; alpha: number }): this {
    this.check(style.color, style.alpha)
    this.draws++
    return this
  }
  stroke(style: { color: number; width: number; alpha: number }): this {
    this.check(style.color, style.width, style.alpha)
    this.draws++
    return this
  }
}

/** Atlas' own sprite, a token: a subclass that cannot be made without its options. */
class AtlasToken extends FakeSprite {
  constructor(options: { id: string }) {
    super(new FakeTexture(null))
    if (typeof options?.id !== 'string') throw new Error('AtlasToken needs its options')
  }
}

/** Atlas' own graphics subclass: wants constructor options so `baseClass` must walk up to `FakeGraphics`. */
class AtlasShape extends FakeGraphics {
  constructor(options: { id: string }) {
    super()
    if (typeof options?.id !== 'string') throw new Error('AtlasShape needs its options')
  }
}

/**
 * A Canvas 2D context that draws nothing and keeps count: how many fills,
 * strokes and stamps, and whether any number it was handed was not finite.
 */
export function fakeContext(canvas: { width: number; height: number }) {
  const gradient = { addColorStop: () => {} }
  const ctx = {
    canvas,
    draws: 0,
    bad: 0,
    broken: false,
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
  }
  const take = (draws: boolean) => (...args: unknown[]) => {
    if (ctx.broken) throw new Error('broken drawing')
    for (const v of args) if (typeof v === 'number' && !Number.isFinite(v)) ctx.bad++
    if (draws) ctx.draws++
  }
  const methods = ['save', 'restore', 'translate', 'rotate', 'setTransform', 'clearRect', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'ellipse', 'rect']
  const drawing = ['fill', 'stroke', 'fillRect', 'strokeRect', 'drawImage']
  return Object.assign(
    ctx,
    Object.fromEntries(methods.map(m => [m, take(false)])),
    Object.fromEntries(drawing.map(m => [m, take(true)])),
    {
      createRadialGradient: (...args: unknown[]) => (take(false)(...args), gradient),
      createLinearGradient: (...args: unknown[]) => (take(false)(...args), gradient),
    },
  )
}

export type FakeContext = ReturnType<typeof fakeContext>

/** A `<canvas>` whose 2D context is a `fakeContext`. */
export function fakeCanvas(width = 300, height = 150) {
  const canvas = { width, height, context: null as FakeContext | null, getContext: (kind: string) => (kind === '2d' ? canvas.context : null) }
  canvas.context = fakeContext(canvas)
  return canvas
}

export function fakeAtlas(tokens: Record<string, Record<string, unknown>>, options: FakeAtlasOptions = {}) {
  const {
    cell = 140,
    renderer = true,
    measures: keepsMeasures = true,
    canvas: hasCanvas = true,
    conditionDefinitions,
    clips = false,
  } = options
  const modernRemoval = options.modernRemoval ?? clips
  const version = options.version ?? (clips ? '0.22.2' : '0.21.4')
  /** Every token a clip added, in order, as Atlas stored it. */
  const added: Record<string, unknown>[] = []
  let tokensMade = 0
  const moves: [string, number, number][] = []
  const updates: { resources: Record<string, unknown> }[] = []
  const conditionWrites: { tokenIds: string[]; conditionId: string; active: boolean }[] = []
  const measures: Record<string, FakeMeasure> = {}
  const drawn: FakeMeasure[] = []
  const snapped: number[] = []
  /** Whether each bolt write went through the history's `untracked`, in order. */
  const tracking: ('untracked' | 'tracked')[] = []
  const listeners = new Set<(state: Record<string, unknown>) => void>()
  const keyListeners = new Set<(event: { key: string; target: unknown; preventDefault(): void; stopPropagation(): void }) => void>()
  const pointerMoveListeners = new Set<(event: PointerEvent) => void>()
  const pointerDownListeners = new Set<(event: PointerEvent) => void>()
  /** Clicks that reached the canvas, where Pixi hears them: Atlas acted on each. */
  let atlasClicks = 0

  /**
   * The canvas's document and window. Its timer is the global one looked up at
   * each call, so a suite's fake timers drive it.
   */
  const canvases: ReturnType<typeof fakeCanvas>[] = []
  const ownerDocument = {
    defaultView: {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    },
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`no <${tag}> here`)
      const made = fakeCanvas()
      canvases.push(made)
      return made
    },
    addEventListener: (type: string, listener: ((event: { key: string }) => void) & ((event: PointerEvent) => void)) => {
      if (type === 'keydown') keyListeners.add(listener)
      if (type === 'pointerdown') pointerDownListeners.add(listener)
    },
    removeEventListener: (type: string, listener: ((event: { key: string }) => void) & ((event: PointerEvent) => void)) => {
      if (type === 'keydown') keyListeners.delete(listener)
      if (type === 'pointerdown') pointerDownListeners.delete(listener)
    },
  }
  const canvas = hasCanvas
    ? {
        ownerDocument,
        offsetParent: {},
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
        // A `pointerdown` here would run after Pixi's, as in Atlas: see `click`.
        addEventListener: (type: string, listener: (event: PointerEvent) => void) => {
          if (type === 'pointermove') pointerMoveListeners.add(listener)
        },
        removeEventListener: (type: string, listener: (event: PointerEvent) => void) => {
          if (type === 'pointermove') pointerMoveListeners.delete(listener)
        },
      }
    : null
  let untracked = false
  let selectedIds: string[] = []
  let made = 0

  const write = (): void => {
    for (const listener of [...listeners]) listener(state())
  }
  const actions: Record<string, unknown> = {
    moveToken(id: string, x: number, y: number) {
      moves.push([id, x, y])
      tokens[id] = { ...tokens[id], x, y }
      write()
    },
    updateToken(id: string, change: { resources: Record<string, unknown> }) {
      updates.push(change)
      tokens[id] = { ...tokens[id], ...change }
      write()
    },
    setTokensCondition(tokenIds: string[], conditionId: string, active: boolean) {
      tracking.push(untracked ? 'untracked' : 'tracked')
      conditionWrites.push({ tokenIds: [...tokenIds], conditionId, active })
      for (const id of tokenIds) {
        const token = tokens[id]
        if (!token) continue
        const current = Array.isArray(token.conditions) ? (token.conditions as string[]) : []
        const has = current.includes(conditionId)
        if (active && !has) tokens[id] = { ...token, conditions: [...current, conditionId] }
        else if (!active && has) tokens[id] = { ...token, conditions: current.filter(c => c !== conditionId) }
      }
      write()
    },
    clearSelection() {
      selectedIds = []
      write()
    },
    ...(keepsMeasures && {
      addMeasure(data: Record<string, unknown>) {
        tracking.push(untracked ? 'untracked' : 'tracked')
        made += 1
        const measure = { id: `measure_${made}`, kind: 'measure', ...data } as FakeMeasure
        measures[measure.id] = measure
        drawn.push(measure)
        write()
        return measure.id
      },
      ...(modernRemoval
        ? {
            removeObjects(ids: readonly string[]) {
              tracking.push(untracked ? 'untracked' : 'tracked')
              for (const id of ids) {
                delete measures[id]
                delete tokens[id]
              }
              write()
            },
          }
        : {
            deleteMeasure(id: string) {
              tracking.push(untracked ? 'untracked' : 'tracked')
              delete measures[id]
              write()
            },
          }),
      patchObject(kind: string, id: string, changes: Record<string, unknown>) {
        if (kind !== 'measures' || !measures[id]) return
        tracking.push(untracked ? 'untracked' : 'tracked')
        measures[id] = { ...measures[id], ...changes }
        write()
      },
    }),
  }
  if (clips) {
    actions.addTokens = (entries: readonly Record<string, unknown>[]) => {
      tracking.push(untracked ? 'untracked' : 'tracked')
      const ids: string[] = []
      for (const data of entries) {
        tokensMade += 1
        const id = `tok_${tokensMade}`
        const token = { ...data, id, kind: 'token' }
        tokens[id] = token
        added.push(token)
        ids.push(id)
      }
      write()
      return ids
    }
  }
  const state = (): Record<string, unknown> => ({
    objects: { tokens, measures },
    selectedIds,
    ...actions,
    ...options.state,
  })

  const store = {
    getState: state,
    subscribe(listener: (state: Record<string, unknown>) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    temporal: {
      getState: () => ({
        untracked<T>(run: () => T): T {
          untracked = true
          try {
            return run()
          } finally {
            untracked = false
          }
        },
      }),
    },
  }

  const gridRenderer = {
    getGridOptions: () => ({ size: cell }),
    getGridSystem: () => ({
      snapTokenCenter(x: number, y: number, size: number) {
        snapped.push(size)
        return { x: Math.round(x / cell) * cell, y: Math.round(y / cell) * cell }
      },
    }),
    getTokenRenderer: () => ({
      dragRuler: { settingsProvider: () => ({ unitType: 'feet', unitDistance: 5 }) },
      ...(conditionDefinitions !== undefined
        ? { collectionRules: () => (conditionDefinitions ? { conditions: () => conditionDefinitions } : null) }
        : {}),
    }),
    getAppInstance: () => (pixi ? { canvas, stage: pixi.stage, ticker: pixi.ticker } : { canvas }),
  }

  const pixi = options.pixi ? fakePixi(canvases) : null
  const viewport = pixi ? Object.assign(pixi.viewport, { toWorld: (x: number, y: number) => ({ x, y }) }) : { toWorld: (x: number, y: number) => ({ x, y }) }
  const view = {
    atlasStore: store,
    serviceManager: renderer
      ? { getRendererService: () => ({ getRenderer: () => gridRenderer, getViewport: () => viewport }) }
      : null,
  }
  const leaf = { view }

  return {
    pixi,
    tokens,
    moves,
    updates,
    conditionWrites,
    measures,
    drawn,
    added,
    snapped,
    tracking,
    store,
    leaf,
    /** How many picks are listening to the store. */
    listening: () => listeners.size,
    /** How many keydown listeners are on the canvas's document. */
    listeningForKeys: () => keyListeners.size,
    /** A key pressed in the map's window. */
    press(key: string, target: unknown = null) {
      for (const listener of [...keyListeners]) listener({ key, target, preventDefault: () => {}, stopPropagation: () => {} })
    },
    /** Pointer moved on the Atlas canvas, in world pixels (1:1 with screen in the fake viewport). */
    move(x: number, y: number) {
      const event = { clientX: x, clientY: y } as PointerEvent
      for (const listener of [...pointerMoveListeners]) listener(event)
    },
    /**
     * Pointer pressed on the Atlas canvas: the document's capture listeners hear
     * it first, then, unless one stopped it, the canvas, where Pixi acts on it.
     */
    click(x: number, y: number, button = 0) {
      let stopped = false
      const event = {
        clientX: x,
        clientY: y,
        button,
        target: canvas,
        preventDefault: () => {},
        stopPropagation: () => {
          stopped = true
        },
      } as unknown as PointerEvent
      for (const listener of [...pointerDownListeners]) listener(event)
      if (!stopped) atlasClicks += 1
    },
    /** How many clicks Atlas itself acted on. */
    atlasClicks: () => atlasClicks,
    /** How many canvas pointer listeners are currently attached. */
    listeningForPointers: () => pointerMoveListeners.size + pointerDownListeners.size,
    /** A click on a token, as Atlas answers it: that token selected alone. */
    select(...ids: string[]) {
      selectedIds = ids
      write()
    },
    /** An `App` with Atlas installed and this map open, plus whatever else the test needs. */
    app(extra: Record<string, unknown> = {}) {
      return {
        plugins: { plugins: { 'atlas-vtt': { manifest: { version } } } },
        workspace: { getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [leaf] : []) },
        ...extra,
      }
    },
  }
}

/** A Pixi app's stage, viewport and ticker (MYDND-339), and the canvases its document made. */
function fakePixi(canvases: ReturnType<typeof fakeCanvas>[]) {
  const stage = new FakeContainer()
  const viewport = new FakeContainer()
  stage.addChild(viewport)
  viewport.addChild(new AtlasToken({ id: 'token-1' }))
  viewport.addChild(new AtlasShape({ id: 'shape-1' }))
  const listeners = new Set<(ticker: { deltaMS: number }) => void>()
  const ticker = {
    add: (fn: (ticker: { deltaMS: number }) => void) => listeners.add(fn),
    remove: (fn: (ticker: { deltaMS: number }) => void) => listeners.delete(fn),
  }
  const walkFx = <T>(root: unknown, pred: (n: unknown) => n is T): T[] => {
    const out: T[] = []
    const q: unknown[] = [root]
    for (let i = 0; i < q.length; i++) {
      const n = q[i]
      if (pred(n)) out.push(n)
      const kids = (n as FakeContainer | null)?.children
      if (Array.isArray(kids)) for (const k of kids) q.push(k)
    }
    return out
  }
  const layers = () => viewport.children.filter((c): c is FakeContainer => c instanceof FakeContainer && c.label === 'my-dnd-vault-fx')
  return {
    stage,
    viewport,
    ticker,
    canvases,
    /** How many effects are running. */
    running: () => listeners.size,
    /** Runs the ticker `frames` times, `ms` apart. */
    tick(frames: number, ms = 16) {
      for (let i = 0; i < frames; i++) for (const fn of [...listeners]) fn({ deltaMS: ms })
    },
    /** Every FX Graphics batch throws from now on. */
    breakDrawing() {
      for (const layer of layers()) {
        for (const g of walkFx(layer, (n): n is FakeGraphics => n instanceof FakeGraphics)) g.broken = true
      }
      for (const c of canvases) if (c.context) c.context.broken = true
    },
    layers,
    /** Every pooled `FakeSprite` inside our active FX layers. */
    fxSprites: () => layers().flatMap(l => walkFx(l, (n): n is FakeSprite => n instanceof FakeSprite)),
    /** Every `FakeGraphics` batch inside our active FX layers. */
    fxGraphics: () => layers().flatMap(l => walkFx(l, (n): n is FakeGraphics => n instanceof FakeGraphics)),
  }
}
