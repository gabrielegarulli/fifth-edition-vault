// Area spell bridge (MYDND-322): reads a spell note for its area & save,
// previews and places an Atlas kept area on the map, finds covered tokens,
// reads target save modifiers, and applies damage & pushes.

import type { App } from 'obsidian'

import type { Strike, Wounds } from '../model/attack'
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
import { casterId, rangeFeet, type Point, type RawToken, type SceneTarget } from '../model/beam'
import type { CoverKind } from '../model/cover'
import { spellCastSpec, type ConditionOutcome, type SpellConditionSpec } from '../model/condition'
import { clipOnArea } from '../model/clip'
import type { FxLook } from '../model/sceneEffect'
import type { Pushed } from '../model/push'
import type { TargetSave } from '../model/targetSave'
import { playClip, sweepClips } from './clips'
import { clearActiveInteraction, setActiveInteraction, trackOnMap } from './onTheMap'
import { fxReady, playSpellFx, type MapCast } from './pixiFx'
import {
  atlasTab,
  coverOfToken,
  hurtToken,
  inflictTokenConditions,
  pushToken,
  removeMeasure,
  saveOfToken,
  scaleOf,
  tokenOf,
  untracked,
  type AtlasTab,
  type SyncVitalsCondition,
  type SyncVitalsDamage,
} from './scene'

export interface AreaPlacementResult {
  placed: PlacedArea
  /** Removes the temporary template when the spell finishes (no-op if kept). */
  clear: () => void
  /** Takes the template off whether or not it was kept, for a cast that came to nothing (MYDND-409). */
  remove: () => void
}

export interface ReadyAreaAim {
  kind: 'ready'
  range: number | null
  /**
   * Every token currently covered by `placed`, on the caster's floor. The
   * caster is left out of an area that starts at them unless `includeCaster`.
   */
  targetsAt(placed: PlacedArea, includeCaster?: boolean): SceneTarget[]
  /** The cover the map's features give the token from where the area starts (MYDND-409). */
  coverOf(placed: PlacedArea, targetId: string): CoverKind | null
  /** What the token brings to a save: its modifier, a condition that fails it, its roll's mode. `spell`: a spell asks for it (MYDND-403). */
  saveOf(targetId: string, ability: SaveAbility, spell: boolean): Promise<TargetSave>
  /** Takes damage off the token's HP after defences. Null if it has no HP. */
  /** One strike, never critical; a character's goes to its note and the token follows (MYDND-412). */
  hurt(targetId: string, strikes: readonly Strike[]): Promise<Wounds | null>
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
   * Answers how to cancel it, which does nothing once it is over (MYDND-463).
   */
  placeOnMap(options: {
    keep: boolean
    onConfirm: (result: AreaPlacementResult) => void
    onCancel: () => void
  }): () => void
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
 * and any condition imposition spec (MYDND-322, MYDND-323), or the bare save of
 * a spell that imposes none (MYDND-398).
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
      area: parseSpellArea(text, range),
      condition: spellCastSpec(text, spellName),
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

/**
 * What makes Atlas carry a kept area with its caster (MYDND-409): the token, and
 * where it stood and faced as the area was placed. Atlas moves the area as part
 * of the token's own step, so an undo takes both back. An Atlas that does not
 * know the two keys leaves the area where it is.
 */
function followingOf(token: RawToken | undefined): Pick<AreaMeasure, 'anchor'> {
  const { x, y, rotation } = token ?? {}
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return {}
  return { anchor: { x, y, rotation: typeof rotation === 'number' && Number.isFinite(rotation) ? rotation : 0 } }
}

function measureFor(
  tab: AtlasTab,
  caster: string,
  placed: PlacedArea,
  effect: AreaLook,
  keep: boolean,
  { stageReady, follow = false }: { stageReady?: boolean; follow?: boolean } = {},
): AreaMeasure {
  const casterToken = tab.store.getState()?.objects?.tokens?.[caster]
  const level = typeof casterToken?.level === 'string' && casterToken.level !== '' ? casterToken.level : undefined
  const hidden = casterToken?.isHidden === true ? (true as const) : undefined
  // A procedural fill is the effect (MYDND-339), so a passing template has no
  // shader under it. A kept one keeps Atlas' shader: the fill is gone in two
  // seconds, the template stays for the spell's duration.
  const { anchor } = keep && follow ? followingOf(casterToken) : {}
  const drawn = !!effect.fx && !keep && !hidden && (stageReady ?? fxReady(tab))
  return {
    ...placed,
    color: effect.color,
    // `none` is the template alone: Atlas draws no shader under the clip (MYDND-328).
    ...(effect.look !== 'none' && !drawn && { effect: effect.look }),
    walls: false,
    ...(level && { level }),
    ...(hidden && { hidden }),
    ...(anchor && { follows: caster, anchor }),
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
  syncDamage?: SyncVitalsDamage,
  /** Whether a kept template moves with the caster (`followsCaster`). */
  follow = false,
): AreaAim {
  const tab = atlasTab(app)
  if (!tab) return { kind: 'none' }

  sweepClips(tab)
  const tokens = tab.store.getState()?.objects?.tokens
  if (!tokens) return { kind: 'none' }

  const caster = casterId(tokens, character)
  const from = caster ? tokenOf(tab, caster) : null
  if (!caster || !from) return { kind: 'no-caster' }

  /** Puts a kept template on the map, tracked, and answers how to take it off again. */
  const keepOnMap = (placed: PlacedArea, data: AreaMeasure): AreaPlacementResult => {
    const id = tab.store.getState()?.addMeasure?.(data)
    return {
      placed,
      clear: () => {},
      remove: () => {
        if (typeof id === 'string') untracked(tab.store, () => removeMeasure(tab.store, id))
      },
    }
  }

  /** One that is taken off by itself; `clear` and `remove` are then the same. */
  const passing = (placed: PlacedArea, id: unknown): AreaPlacementResult => {
    if (typeof id !== 'string') return { placed, clear: () => {}, remove: () => {} }
    const clear = (): void => {
      forget()
      untracked(tab.store, () => removeMeasure(tab.store, id))
    }
    const forget = trackOnMap(clear)
    return { placed, clear, remove: clear }
  }

  return {
    kind: 'ready',
    range: rangeFeet(range),

    targetsAt(placed, includeCaster = false) {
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
        excludeCaster: area.origin !== 'point' && !includeCaster,
        floor,
      })
    },

    coverOf(placed, targetId) {
      const [a, b] = placed.points
      // A square's first point is the middle of a side: one put down at a point starts from its centre.
      const centred = area.shape === 'square' && area.origin === 'point'
      return coverOfToken(tab, centred ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a, targetId)
    },

    saveOf: (targetId, ability, spell) => saveOfToken(app, tab, targetId, ability, spell),

    hurt: (targetId, strikes) => hurtToken(app, tab, targetId, strikes, syncDamage),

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
      const data = measureFor(tab, caster, placed, effect, keep, { follow })
      const add = tab.store.getState()?.addMeasure
      if (typeof add !== 'function') return passing(placed, null)
      if (keep) return keepOnMap(placed, data)
      return passing(placed, untracked(tab.store, () => add(data)))
    },

    placeOnMap({ keep, onConfirm, onCancel }) {
      const canvas = tab.canvas
      const doc = canvas?.ownerDocument ?? null
      if (!canvas || !doc || typeof canvas.addEventListener !== 'function') {
        setActiveInteraction(null)
        onCancel()
        return () => undefined
      }

      let previewId: string | null = null
      // Read once at placement start rather than walking Atlas' Pixi stage on every pointermove.
      const stageReady = !!effect.fx && !keep ? fxReady(tab) : false

      let over = false
      const cleanup = (): void => {
        over = true
        canvas.removeEventListener('pointermove', onMove)
        doc.removeEventListener('pointerdown', onDown, true)
        doc.removeEventListener('keydown', onKey, true)
        clearActiveInteraction(cancel)
      }

      const cancel = (): void => {
        if (over) return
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
        previewId = upsertPreview(tab, previewId, measureFor(tab, caster, placed, effect, keep, { stageReady }))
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
        const data = measureFor(tab, caster, placed, effect, keep, { stageReady, follow })
        if (keep) {
          const oldId = previewId
          previewId = null
          if (oldId) untracked(tab.store, () => removeMeasure(tab.store, oldId))
          onConfirm(keepOnMap(placed, data))
          return
        }
        const finalId = upsertPreview(tab, previewId, data)
        previewId = null
        onConfirm(passing(placed, finalId))
      }

      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') cancel()
      }

      setActiveInteraction(cancel, tab.store)
      canvas.addEventListener('pointermove', onMove)
      doc.addEventListener('pointerdown', onDown, true)
      doc.addEventListener('keydown', onKey, true)
      return cancel
    },
  }
}
