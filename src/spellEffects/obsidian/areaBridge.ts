// Area spell bridge (MYDND-322): reads a spell note for its area & save,
// previews and places an Atlas kept area on the map, finds covered tokens,
// reads target save modifiers, and applies damage & pushes.

import type { App } from 'obsidian'

import type { Hurt } from '../model/attack'
import {
  areaGeometry,
  parseSpellArea,
  tokensInPlacedArea,
  type AreaLook,
  type AreaMeasure,
  type PlacedArea,
  type SaveAbility,
  type SpellArea,
} from '../model/area'
import { casterId, rangeFeet, type Point, type SceneTarget } from '../model/beam'
import { parseSpellConditions, type ConditionOutcome, type SpellConditionSpec } from '../model/condition'
import { clipOnArea } from '../model/clip'
import type { FxLook } from '../model/sceneEffect'
import type { Pushed } from '../model/push'
import { playClip, sweepClips } from './clips'
import { fxReady, playSpellFx, type MapCast } from './pixiFx'
import {
  atlasTab,
  clearActiveInteraction,
  hurtToken,
  inflictTokenConditions,
  pushToken,
  removeMeasure,
  saveModOfToken,
  scaleOf,
  setActiveInteraction,
  tokenOf,
  untracked,
  type AtlasTab,
  type SyncVitalsCondition,
} from './scene'

export interface AreaPlacementResult {
  placed: PlacedArea
  /** Removes the temporary template when the spell finishes (no-op if kept). */
  clear: () => void
}

export interface ReadyAreaAim {
  kind: 'ready'
  range: number | null
  /** Every token currently covered by `placed`, on the caster's floor. */
  targetsAt(placed: PlacedArea): SceneTarget[]
  /** Reads the token's saving throw modifier from its linked note, or null. */
  saveModOf(targetId: string, ability: SaveAbility): Promise<number | null>
  /** Takes damage off the token's HP after defences. Null if it has no HP. */
  hurt(targetId: string, amount: number, damageType: string | null | undefined): Promise<Hurt | null>
  /** Pushes the token straight away from the caster (Thunderwave). */
  push(targetId: string, feet: number, ignoreSize?: boolean): Pushed | null
  /** Applies condition(s) to the token (checking immunities and syncing PC vitals, MYDND-323). */
  inflict(targetId: string, conditions: readonly string[]): Promise<ConditionOutcome[]>
  /**
   * Plays the spell's clip filling the placed area, and settles once it is gone
   * (MYDND-325); at once where there is no clip or it cannot play. Before any
   * save is rolled or hit point written, for the reason a bolt is gone first.
   */
  playClip(placed: PlacedArea): Promise<void>
  /** Places an emanation directly around the caster without waiting for a map click. */
  placeAtCaster(keep: boolean): AreaPlacementResult | null
  /**
   * Lets the GM preview and place the template on the Atlas canvas.
   * Pointer moves update an untracked preview; left-click confirms; Escape cancels.
   */
  placeOnMap(options: {
    keep: boolean
    onConfirm: (result: AreaPlacementResult) => void
    onCancel: () => void
  }): void
}

export type AreaAim = { kind: 'none' } | { kind: 'no-caster' } | ReadyAreaAim

export interface SpellCastInfo {
  area: SpellArea | null
  condition: SpellConditionSpec | null
  /** The note's text, for its animation spec (MYDND-339); null where it could not be read. */
  note: string | null
}

/**
 * Reads a spell note once on demand and parses both its area template (if any)
 * and any condition imposition spec (MYDND-322, MYDND-323).
 */
export async function readSpellCastInfo(
  app: App,
  spellPath: string | null | undefined,
  spellName: string,
  range?: string | null,
): Promise<SpellCastInfo> {
  if (!spellPath || typeof app.vault?.getFileByPath !== 'function' || typeof app.vault?.cachedRead !== 'function') {
    return { area: null, condition: null, note: null }
  }
  const file = app.vault.getFileByPath(spellPath)
  if (!file) return { area: null, condition: null, note: null }
  try {
    const text = await app.vault.cachedRead(file)
    return {
      area: parseSpellArea(text, spellName, range),
      condition: parseSpellConditions(text),
      note: text,
    }
  } catch {
    return { area: null, condition: null, note: null }
  }
}

/**
 * Reads a spell note on demand and parses its area & saving throw.
 * Returns null if the note is absent, unreadable, or not an area spell.
 */
export async function readSpellArea(
  app: App,
  spellPath: string | null | undefined,
  spellName: string,
  range?: string | null,
): Promise<SpellArea | null> {
  return (await readSpellCastInfo(app, spellPath, spellName, range)).area
}

/** Converts a pointer event on Atlas' canvas into world pixels. */
function worldPoint(tab: AtlasTab, event: PointerEvent): Point {
  const canvas = tab.canvas
  const rect = typeof canvas?.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : { left: 0, top: 0 }
  const lx = event.clientX - rect.left
  const ly = event.clientY - rect.top
  if (typeof tab.viewport?.toWorld === 'function') {
    const world = tab.viewport.toWorld(lx, ly)
    if (Number.isFinite(world?.x) && Number.isFinite(world?.y)) return world
  }
  return { x: lx, y: ly }
}

/**
 * A placed template as the effect engine's cast (MYDND-339). Atlas' geometry
 * is the truth: a circle runs centre to edge, a cone apex to the middle of its
 * far end, a line start to end, a square the middle of its near face to its
 * far one (`areaGeometry`). A Sphere at a point keeps the caster's token as
 * where its bead is thrown from; every other shape starts where Atlas put it.
 */
export function areaCast(area: SpellArea, placed: PlacedArea, fx: FxLook, from: Point | null): MapCast {
  const [a, b] = placed.points
  const base = { type: fx.type, types: fx.types, sizeFeet: area.sizeFeet, hits: [] }
  switch (area.kind) {
    case 'Sphere':
    case 'Cylinder':
      return area.origin === 'point'
        ? { ...base, shape: area.kind === 'Sphere' ? 'sphere' : 'cylinder', origin: 'point', caster: from ?? a, aim: a }
        : { ...base, shape: area.kind === 'Sphere' ? 'sphere' : 'cylinder', origin: 'caster', caster: a, aim: a }
    case 'Emanation':
      return { ...base, shape: 'emanation', origin: 'caster', caster: a, aim: a }
    case 'Cone':
      return { ...base, shape: 'cone', origin: 'caster', caster: a, aim: b }
    case 'Line':
      return { ...base, shape: 'line', origin: 'caster', widthFeet: area.widthFeet, caster: a, aim: b }
    case 'Cube':
    case 'Square':
      return { ...base, shape: 'cube', origin: 'caster', caster: a, aim: b }
  }
}

function measureFor(tab: AtlasTab, caster: string, placed: PlacedArea, effect: AreaLook, keep: boolean, stageReady?: boolean): AreaMeasure {
  const casterToken = tab.store.getState()?.objects?.tokens?.[caster]
  const level = typeof casterToken?.level === 'string' && casterToken.level !== '' ? casterToken.level : undefined
  const hidden = casterToken?.isHidden === true ? (true as const) : undefined
  // A procedural fill is the effect (MYDND-339), so a passing template has no
  // shader under it. A kept one keeps Atlas' shader: the fill is gone in two
  // seconds, the template stays for the spell's duration.
  const drawn = !!effect.fx && !keep && !hidden && (stageReady ?? fxReady(tab))
  return {
    ...placed,
    color: effect.color,
    // `none` is the template alone: Atlas draws no shader under the clip (MYDND-328).
    ...(effect.look !== 'none' && !drawn && { effect: effect.look }),
    walls: false,
    ...(level && { level }),
    ...(hidden && { hidden }),
  }
}

/** Updates an existing untracked preview measure, or creates one if absent. */
function upsertPreview(tab: AtlasTab, previewId: string | null, data: AreaMeasure): string | null {
  const state = tab.store.getState()
  const patch = state?.patchObject
  if (previewId && typeof patch === 'function') {
    untracked(tab.store, () =>
      patch('measures', previewId, {
        points: data.points,
        ...(data.width !== undefined && { width: data.width }),
      }),
    )
    return previewId
  }
  if (previewId) untracked(tab.store, () => removeMeasure(tab.store, previewId))
  const add = state?.addMeasure
  if (typeof add !== 'function') return null
  const id = untracked(tab.store, () => add(data))
  return typeof id === 'string' ? id : null
}

/**
 * Prepares an area spell to be placed on the open Atlas scene.
 * Unlike `aimSpell`, this does not require other tokens to already be present —
 * the GM may still want to drop a template on an empty room or check placement.
 */
export function aimArea(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  area: SpellArea,
  effect: AreaLook,
  range?: string | null,
  syncVitals?: SyncVitalsCondition,
): AreaAim {
  const tab = atlasTab(app)
  if (!tab) return { kind: 'none' }

  sweepClips(tab)
  const tokens = tab.store.getState()?.objects?.tokens
  if (!tokens) return { kind: 'none' }

  const caster = casterId(tokens, character)
  const from = caster ? tokenOf(tab, caster) : null
  if (!caster || !from) return { kind: 'no-caster' }

  const excludeCaster = area.origin !== 'point'

  return {
    kind: 'ready',
    range: rangeFeet(range),

    targetsAt(placed) {
      const state = tab.store.getState()
      const currentTokens = state?.objects?.tokens
      if (!currentTokens) return []
      const casterToken = currentTokens[caster]
      const floor = typeof casterToken?.level === 'string' ? casterToken.level : null
      return tokensInPlacedArea({
        tokens: currentTokens,
        floors: state?.levels,
        placed,
        scale: scaleOf(tab),
        casterId: caster,
        excludeCaster,
        floor,
      })
    },

    saveModOf: (targetId, ability) => saveModOfToken(app, tab, targetId, ability),

    hurt: (targetId, amount, damageType) => hurtToken(app, tab, targetId, amount, damageType),

    push: (targetId, feet, ignoreSize = false) => pushToken(app, tab, caster, targetId, feet, false, ignoreSize),

    inflict: (targetId, conditions) => inflictTokenConditions(app, tab, targetId, conditions, syncVitals),

    playClip(placed) {
      const hidden = tab.store.getState()?.objects?.tokens?.[caster]?.isHidden === true
      // The procedural effect (MYDND-339): a Sphere at a point is thrown
      // from the caster first, as Fireball's bead is.
      if (effect.fx && !hidden) {
        const drawn = playSpellFx(tab, areaCast(area, placed, effect.fx, tokenOf(tab, caster)))
        if (drawn) return drawn
      }
      if (!effect.clip) return Promise.resolve()
      return playClip(app, tab, effect.clip, clipOnArea(placed, scaleOf(tab)), hidden) ?? Promise.resolve()
    },

    placeAtCaster(keep) {
      const start = tokenOf(tab, caster)
      if (!start) return null
      const placed = areaGeometry({ area, anchor: start, cursor: start, casterRadius: start.r, scale: scaleOf(tab) })
      const data = measureFor(tab, caster, placed, effect, keep)
      const add = tab.store.getState()?.addMeasure
      if (typeof add !== 'function') return { placed, clear: () => {} }
      if (keep) {
        add(data)
        return { placed, clear: () => {} }
      }
      const id = untracked(tab.store, () => add(data))
      return {
        placed,
        clear: () => {
          if (typeof id === 'string') untracked(tab.store, () => removeMeasure(tab.store, id))
        },
      }
    },

    placeOnMap({ keep, onConfirm, onCancel }) {
      const canvas = tab.canvas
      const doc = canvas?.ownerDocument ?? null
      if (!canvas || !doc || typeof canvas.addEventListener !== 'function') {
        setActiveInteraction(null)
        onCancel()
        return
      }

      let previewId: string | null = null
      // Read once at placement start rather than walking Atlas' Pixi stage on every pointermove.
      const stageReady = !!effect.fx && !keep ? fxReady(tab) : false

      const cleanup = (): void => {
        canvas.removeEventListener('pointermove', onMove)
        doc.removeEventListener('pointerdown', onDown, true)
        doc.removeEventListener('keydown', onKey, true)
        clearActiveInteraction(cancel)
      }

      const cancel = (): void => {
        cleanup()
        if (previewId) {
          const id = previewId
          previewId = null
          untracked(tab.store, () => removeMeasure(tab.store, id))
        }
        onCancel()
      }

      const geometryAt = (event: PointerEvent): PlacedArea | null => {
        const start = tokenOf(tab, caster)
        if (!start) return null
        return areaGeometry({
          area,
          anchor: start,
          cursor: worldPoint(tab, event),
          casterRadius: start.r,
          scale: scaleOf(tab),
        })
      }

      const onMove = (event: PointerEvent): void => {
        const placed = geometryAt(event)
        if (!placed) return
        previewId = upsertPreview(tab, previewId, measureFor(tab, caster, placed, effect, keep, stageReady))
      }

      // On the document, capturing: Pixi's own `pointerdown` is a capture listener
      // on the canvas, added before ours, so one there would run after Atlas had
      // already selected or begun dragging the token under the click. The
      // document's capture runs first, and stopping it there keeps Atlas out.
      const onDown = (event: PointerEvent): void => {
        if (event.button !== 0 || event.target !== canvas) return
        event.preventDefault()
        event.stopPropagation()
        const placed = geometryAt(event)
        cleanup()
        if (!placed) {
          const oldId = previewId
          previewId = null
          if (oldId) untracked(tab.store, () => removeMeasure(tab.store, oldId))
          onCancel()
          return
        }
        const data = measureFor(tab, caster, placed, effect, keep, stageReady)
        if (keep) {
          const oldId = previewId
          previewId = null
          if (oldId) untracked(tab.store, () => removeMeasure(tab.store, oldId))
          tab.store.getState()?.addMeasure?.(data)
          onConfirm({ placed, clear: () => {} })
          return
        }
        const finalId = upsertPreview(tab, previewId, data)
        previewId = null
        onConfirm({
          placed,
          clear: () => {
            if (finalId) untracked(tab.store, () => removeMeasure(tab.store, finalId))
          },
        })
      }

      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') cancel()
      }

      setActiveInteraction(cancel)
      canvas.addEventListener('pointermove', onMove)
      doc.addEventListener('pointerdown', onDown, true)
      doc.addEventListener('keydown', onKey, true)
    },
  }
}
