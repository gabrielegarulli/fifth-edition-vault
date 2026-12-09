// Shared Atlas VTT runtime seam for `bridge.ts` and `areaBridge.ts`.
// Every hop on Atlas' view/store/renderer is undeclared (AGPL boundary) and
// checked before use so an absent or renamed member degrades safely.

import type { App } from 'obsidian'

import { afterDefences, defencesFrom, type Defences, type Hurt } from '../model/attack'
import type { AreaMeasure, SaveAbility } from '../model/area'
import { tokenRadius, type EffectArea, type Point, type RawToken, type SceneScale } from '../model/beam'
import {
  conditionImmunitiesFrom,
  isCharacterNote,
  isImmuneToCondition,
  resolveAtlasConditionId,
  type AtlasConditionDef,
  type ConditionOutcome,
} from '../model/condition'
import { normaliseGridKind, type DiagonalRule, type GridKind, type RawMapFeature } from '../model/movement'
import { planPush, tooBigToPush, type Pushed, type RawWall } from '../model/push'
import { acReactionsFrom, type AcReaction } from '../model/reaction'
import { saveModFromNote } from '../model/save'

export const ATLAS_VIEW_TYPE = 'atlas-vtt'
export const ATLAS_PLUGIN_ID = 'atlas-vtt'

/** A square's pixels where neither the renderer nor the scene says. */
const DEFAULT_CELL = 70

export type MeasureInput = EffectArea | AreaMeasure

export interface SceneState {
  objects?: {
    tokens?: Record<string, RawToken>
    walls?: Record<string, RawWall>
    mapFeatures?: Record<string, RawMapFeature>
  }
  /** The scene's floors, bottom first. */
  levels?: readonly { id?: unknown }[]
  grid?: { snapToGrid?: boolean; type?: string; size?: unknown; offsetX?: unknown; offsetY?: unknown }
  /** What the GM has selected on the map: a click on a token selects it alone. */
  selectedIds?: unknown
  updateToken?: (id: string, updates: { resources: Record<string, unknown> }) => void
  moveToken?: (id: string, x: number, y: number) => void
  /** Atlas token condition action: sets or clears one condition ID on the given tokens (undo-tracked). */
  setTokensCondition?: (tokenIds: string[], conditionId: string, active: boolean) => void
  /** Since 0.15.0 a kept area can carry an `effect`. Null where its floor is full. */
  addMeasure?: (data: MeasureInput) => string | null
  /** Atlas 0.15–0.20 measure removal. */
  deleteMeasure?: (id: string) => void
  /** Atlas 0.21+ generic object patch (used to move a live area preview). */
  patchObject?: (kind: string, id: string, changes: Record<string, unknown>) => void
  /** Atlas 0.21+ generic object removal. */
  removeObjects?: (ids: readonly string[]) => void
  /** Adds tokens in one write; answers their ids. A clip's token (MYDND-325) is one. */
  addTokens?: (data: readonly Record<string, unknown>[]) => unknown
  clearSelection?: () => void
}

export interface SceneStore {
  getState: () => SceneState | null | undefined
  /** Zustand's: the listener hears every write, and the call answers its unsubscribe. */
  subscribe?: (listener: (state: SceneState | null | undefined) => void) => unknown
  /** Atlas' undo history. */
  temporal?: { getState?: () => { untracked?: <T>(write: () => T) => T } | null | undefined }
}

/**
 * As much of Atlas' Pixi viewport as we read, without importing Pixi: `toWorld`
 * for an area's pointer (MYDND-322), the rest for the movement overlay (MYDND-320).
 */
export interface ViewportLike {
  toWorld?: (x: number, y: number) => Point
  toScreen?: (x: number, y: number) => Point | null | undefined
  on?: (event: string, listener: () => void) => unknown
  off?: (event: string, listener: () => void) => unknown
}

export interface Renderer {
  getGridOptions?: () => { size?: unknown; type?: unknown; offsetX?: unknown; offsetY?: unknown } | null | undefined
  getGridSystem?: () => { snapTokenCenter?: (x: number, y: number, size: number) => Point } | null | undefined
  getTokenRenderer?: () =>
    | {
        dragRuler?: { settingsProvider?: () => unknown } | null
        /** Atlas per-system condition definitions for the open map's collection/campaign. */
        collectionRules?: () => { conditions?: () => readonly AtlasConditionDef[] } | null | undefined
      }
    | null
    | undefined
  getAppInstance?: () => { canvas?: unknown } | null | undefined
  getViewportInstance?: () => ViewportLike | null | undefined
}

interface RendererService {
  getRenderer?: () => Renderer | null | undefined
  getViewport?: () => ViewportLike | null | undefined
}

interface AtlasLeafView {
  atlasStore?: unknown
  serviceManager?: { getRendererService?: () => RendererService | null } | null
}

/** One open Atlas map: its scene, what draws it, and its viewport. */
export interface AtlasTab {
  leaf: unknown
  store: SceneStore
  renderer: Renderer | null
  viewport: ViewportLike | null
  canvas: HTMLElement | null
}

type Workspace = {
  getLeavesOfType?: (type: string) => readonly ({ view?: unknown } | null | undefined)[]
  getMostRecentLeaf?: () => unknown
}

const workspaceOf = (app: App): Workspace | undefined => (app as unknown as { workspace?: Workspace }).workspace

const isElement = (value: unknown): value is HTMLElement =>
  typeof value === 'object' && value !== null && 'ownerDocument' in value

/** Every Atlas map open in the workspace whose store answers. */
function atlasTabs(app: App): AtlasTab[] {
  const workspace = workspaceOf(app)
  if (typeof workspace?.getLeavesOfType !== 'function') return []
  const tabs: AtlasTab[] = []
  for (const leaf of workspace.getLeavesOfType(ATLAS_VIEW_TYPE)) {
    const view = leaf?.view as AtlasLeafView | null | undefined
    const store = view?.atlasStore as SceneStore | null | undefined
    if (!view || typeof store?.getState !== 'function') continue
    const service = view.serviceManager?.getRendererService?.() ?? null
    const renderer = typeof service?.getRenderer === 'function' ? (service.getRenderer() ?? null) : null
    const viewport =
      (typeof service?.getViewport === 'function' ? service.getViewport() : null) ??
      (typeof renderer?.getViewportInstance === 'function' ? renderer.getViewportInstance() : null) ??
      null
    const canvas = renderer?.getAppInstance?.()?.canvas
    tabs.push({ leaf, store, renderer, viewport, canvas: isElement(canvas) ? canvas : null })
  }
  return tabs
}

/** The map the GM is working on: the active one, else the one showing, else the first. */
export function atlasTab(app: App): AtlasTab | null {
  const tabs = atlasTabs(app)
  const active = workspaceOf(app)?.getMostRecentLeaf?.()
  return (
    tabs.find(tab => tab.leaf === active) ??
    tabs.find(tab => tab.canvas !== null && tab.canvas.offsetParent !== null) ??
    tabs[0] ??
    null
  )
}

/** Fast synchronous check for whether an Atlas map is currently open. */
export const hasOpenMap = (app: App): boolean => atlasTab(app) !== null

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

/** Pixels to a square, and feet to a square, read from the map as it is now. */
export function scaleOf(tab: AtlasTab): SceneScale {
  const cell = finite(tab.renderer?.getGridOptions?.()?.size) ?? finite(tab.store.getState()?.grid?.size) ?? DEFAULT_CELL
  const ruler = tab.renderer?.getTokenRenderer?.()?.dragRuler
  const units =
    typeof ruler?.settingsProvider === 'function'
      ? (ruler.settingsProvider() as { unitType?: unknown; unitDistance?: unknown } | null)
      : null
  const distance = finite(units?.unitDistance)
  const feetPerCell =
    distance === null
      ? 5
      : units?.unitType === 'meters'
        ? distance / 0.3
        : units?.unitType === 'yards'
          ? distance * 3
          : distance
  return { cell, feetPerCell }
}

const finiteNum = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const DIAGONAL_RULES: ReadonlySet<string> = new Set(['equidistant', 'alternating', 'manhattan', 'euclidean'])

/** Grid orientation, pixel origin offset, and diagonal rule read from the open Atlas map. */
export function gridMetaOf(tab: AtlasTab): {
  gridType: GridKind
  offsetX: number
  offsetY: number
  diagonalRule: DiagonalRule
} {
  const opts = tab.renderer?.getGridOptions?.()
  const grid = tab.store.getState()?.grid
  const gridType = normaliseGridKind(opts?.type ?? grid?.type)
  const offsetX = finiteNum(opts?.offsetX) ?? finiteNum(grid?.offsetX) ?? 0
  const offsetY = finiteNum(opts?.offsetY) ?? finiteNum(grid?.offsetY) ?? 0
  const ruler = tab.renderer?.getTokenRenderer?.()?.dragRuler
  const settings =
    typeof ruler?.settingsProvider === 'function'
      ? (ruler.settingsProvider() as { diagonalRule?: unknown } | null)
      : null
  const rawDiag = settings?.diagonalRule
  const diagonalRule: DiagonalRule =
    typeof rawDiag === 'string' && DIAGONAL_RULES.has(rawDiag) ? (rawDiag as DiagonalRule) : 'equidistant'
  return { gridType, offsetX, offsetY, diagonalRule }
}

/** A token's centre, and how far its footprint reaches from it (MYDND-327). */
export function tokenOf(tab: AtlasTab, id: string): (Point & { r: number }) | null {
  const token = tab.store.getState()?.objects?.tokens?.[id]
  if (!token || !Number.isFinite(token.x) || !Number.isFinite(token.y)) return null
  return { x: token.x as number, y: token.y as number, r: tokenRadius(token.size, scaleOf(tab).cell) }
}

/** A write Atlas' undo history does not record as the GM's: temporary effects come and go on their own. */
export function untracked<T>(store: SceneStore, write: () => T): T {
  const history = store.temporal?.getState?.()
  return typeof history?.untracked === 'function' ? history.untracked(write) : write()
}

/** Removes a kept measurement on both older (`deleteMeasure`) and 0.21+ (`removeObjects`) Atlas stores. */
export function removeMeasure(store: SceneStore, id: string): void {
  const state = store.getState()
  if (typeof state?.deleteMeasure === 'function') {
    state.deleteMeasure(id)
  } else if (typeof state?.removeObjects === 'function') {
    state.removeObjects([id])
  }
}

/**
 * The window the map is drawn in, for its timers: the canvas's own, so a map in
 * a popout times its effect there. None without a canvas, as in the logic suite.
 */
export const windowOf = (
  tab: AtlasTab,
): (Pick<Window, 'setTimeout'> & { clearTimeout?: Window['clearTimeout']; devicePixelRatio?: number }) | null =>
  tab.canvas?.ownerDocument.defaultView ?? null

export const linkedNote = (app: App, token: RawToken | undefined) => {
  const path = [token?.statblockPath, token?.notePath].find(p => typeof p === 'string' && p !== '') as string | undefined
  return path ? (app.vault?.getFileByPath?.(path) ?? null) : null
}

/** A token's defences, from its note's statblock. A note that will not read has none. */
export async function defencesOfToken(app: App, token: RawToken | undefined): Promise<Defences | undefined> {
  const file = linkedNote(app, token)
  if (!file || typeof app.vault?.cachedRead !== 'function') return undefined
  return app.vault.cachedRead(file).then(defencesFrom, () => undefined)
}

const isHitPoints = (value: unknown): value is { current: number; max: number } => {
  const hp = value as { current?: unknown; max?: unknown } | null | undefined
  return Number.isFinite(hp?.current) && Number.isFinite(hp?.max)
}

/** Takes damage off a token's HP after defences. Null if it has no HP or the store cannot write. */
export async function hurtToken(
  app: App,
  tab: AtlasTab,
  targetId: string,
  amount: number,
  damageType: string | null | undefined,
): Promise<Hurt | null> {
  const before = tab.store.getState()?.objects?.tokens?.[targetId]
  const { dealt, defence } = afterDefences(amount, damageType, await defencesOfToken(app, before))

  // Read after the wait, and written whole: `updateToken` replaces `resources`.
  const state = tab.store.getState()
  const token = state?.objects?.tokens?.[targetId]
  const hp = token?.resources?.hp
  if (!token || !isHitPoints(hp) || typeof state?.updateToken !== 'function') return null
  // Stops at 0, as Atlas' own `clampValue` does.
  const current = Math.max(0, hp.current - dealt)
  state.updateToken(targetId, { resources: { ...token.resources, hp: { ...hp, current } } })
  return { dealt, defence, current, max: hp.max }
}

/**
 * Pushes (or pulls) one token, writing nothing where it stays put.
 * `moveToken` and not `updateToken`, because it tells Atlas' ambient audio the
 * listener moved, and is one step on Atlas' undo history.
 */
export function pushToken(
  app: App,
  tab: AtlasTab,
  caster: string,
  targetId: string,
  feet: number,
  pull = false,
  ignoreSize = false,
): Pushed | null {
  const state = tab.store.getState()
  const tokens = state?.objects?.tokens
  const token = tokens?.[targetId]
  const from = tokenOf(tab, caster)
  if (!tokens || !token || !from || typeof state?.moveToken !== 'function') return null

  if (!ignoreSize) {
    const file = linkedNote(app, token)
    const noteSize: unknown = file ? app.metadataCache?.getFileCache?.(file)?.frontmatter?.size : null
    if (tooBigToPush(noteSize, token.size)) return { feet: 0, stop: 'too-big' }
  }

  const snaps = state.grid?.snapToGrid ?? true
  const grid = snaps ? tab.renderer?.getGridSystem?.() : null
  const { at, ...pushed } = planPush({
    tokens,
    walls: state.objects?.walls,
    floors: state.levels,
    targetId,
    from,
    feet,
    scale: scaleOf(tab),
    onSquares: snaps && !/hex/i.test(state.grid?.type ?? ''),
    snap: (point, size) => grid?.snapTokenCenter?.(point.x, point.y, size) ?? point,
    pull,
    casterId: caster,
  })
  if (pushed.feet > 0) state.moveToken(targetId, at.x, at.y)
  return pushed
}

/**
 * Callback injected by `characters` so PC token conditions also sync to
 * ` ```vault-vitals `: every condition one cast lands, in one write (ADR 0003).
 */
export type SyncVitalsCondition = (characterPath: string, conditions: readonly string[]) => Promise<void>

/** Reads a token's saving throw modifier for `ability` from its linked note, or null. */
export async function saveModOfToken(
  app: App,
  tab: AtlasTab,
  targetId: string,
  ability: SaveAbility,
): Promise<number | null> {
  const token = tab.store.getState()?.objects?.tokens?.[targetId]
  const file = linkedNote(app, token)
  if (!file || typeof app.vault?.cachedRead !== 'function') return null
  try {
    const text = await app.vault.cachedRead(file)
    return saveModFromNote(text, ability)
  } catch {
    return null
  }
}

/** Reads a token's self-targeted AC reactions (Shield, Parry, Defensive Duelist…) from its linked note (MYDND-324). */
export async function reactionsOfToken(
  app: App,
  tab: AtlasTab,
  targetId: string,
): Promise<AcReaction[]> {
  const token = tab.store.getState()?.objects?.tokens?.[targetId]
  const file = linkedNote(app, token)
  if (!file || typeof app.vault?.cachedRead !== 'function') return []
  try {
    const text = await app.vault.cachedRead(file)
    return acReactionsFrom(text)
  } catch {
    return []
  }
}

/**
 * Applies one or more 5e conditions to an Atlas token (MYDND-323):
 * 1. Checks condition immunities from the token's linked note (`statblock`,
 *    `vault-vitals`, `charsheet`), skipping any the target is immune to.
 * 2. Resolves each condition against the open Atlas map's per-system condition
 *    definitions (falling back to `dnd5e-<slug>`) and writes via
 *    `setTokensCondition` (tracked in Atlas' undo history).
 * 3. For a PC token (linked to a character note), also syncs the lowercase
 *    conditions into its ` ```vault-vitals ` fence via `syncVitals`, all in
 *    one call, so one cast is one write to the note.
 */
export async function inflictTokenConditions(
  app: App,
  tab: AtlasTab,
  targetId: string,
  conditions: readonly string[],
  syncVitals?: SyncVitalsCondition,
): Promise<ConditionOutcome[]> {
  if (conditions.length === 0) return []

  const initialToken = tab.store.getState()?.objects?.tokens?.[targetId]
  const file = linkedNote(app, initialToken)
  let noteText: string | null = null
  if (file && typeof app.vault?.cachedRead === 'function') {
    try {
      noteText = await app.vault.cachedRead(file)
    } catch {
      noteText = null
    }
  }
  const frontmatter = file ? app.metadataCache?.getFileCache?.(file)?.frontmatter : null
  const immunities = noteText ? conditionImmunitiesFrom(noteText) : []
  const isPc = Boolean(file && noteText && isCharacterNote(noteText, frontmatter))

  const definitions = tab.renderer?.getTokenRenderer?.()?.collectionRules?.()?.conditions?.() ?? null
  const landing: { condition: string; atlasId: string | null }[] = []
  const outcomes: ConditionOutcome[] = []

  for (const raw of conditions) {
    const condition = raw.trim().toLowerCase()
    if (!condition || landing.some(l => l.condition === condition)) continue

    if (isImmuneToCondition(condition, immunities)) {
      outcomes.push({ condition, status: 'immune' })
      continue
    }

    const atlasId = resolveAtlasConditionId(condition, definitions)
    const state = tab.store.getState()
    const tokenPresent = Boolean(state?.objects?.tokens?.[targetId])
    if (atlasId && tokenPresent && typeof state?.setTokensCondition === 'function') {
      state.setTokensCondition([targetId], atlasId, true)
      landing.push({ condition, atlasId })
    } else {
      landing.push({ condition, atlasId: null })
    }
  }

  let vitalsSynced = false
  if (isPc && file && syncVitals && landing.length > 0) {
    try {
      await syncVitals(file.path, landing.map(l => l.condition))
      vitalsSynced = true
    } catch {
      // Sync failure leaves the Atlas token conditions intact and reports `vitalsSynced: false`.
    }
  }

  for (const { condition, atlasId } of landing) {
    if (atlasId || vitalsSynced) outcomes.push({ condition, status: 'applied', atlasId, vitalsSynced })
    else outcomes.push({ condition, status: 'unsupported' })
  }

  return outcomes
}

/**
 * Stops any map pick or area placement currently under way, so one click on
 * the map can never answer two casts.
 */
let activeInteraction: (() => void) | null = null

export function setActiveInteraction(stop: (() => void) | null): void {
  const prev = activeInteraction
  activeInteraction = stop
  if (prev && prev !== stop) prev()
}

export function clearActiveInteraction(stop: () => void): void {
  if (activeInteraction === stop) activeInteraction = null
}
