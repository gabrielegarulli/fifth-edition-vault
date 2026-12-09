// The spell bridge: aiming a spell or a push at an Atlas token through the
// host's `App`.

import type { App } from 'obsidian'

import { acFrom, acFromStatblock, type Hurt } from '../model/attack'
import type { SaveAbility } from '../model/area'
import {
  boltShownMs,
  casterId,
  effectArea,
  isClipToken,
  missPoint,
  rangeFeet,
  targetsFrom,
  type Bolt,
  type EffectArea,
  type RawToken,
  type SceneTarget,
} from '../model/beam'
import type { ConditionOutcome } from '../model/condition'
import type { Pushed } from '../model/push'
import { reactionArea, type AcReaction } from '../model/reaction'
import { clipBetween, clipOnTarget, rangedClipOf, rangedVariant } from '../model/clip'
import { atlasLook, type FxLook, type SceneEffect } from '../model/sceneEffect'
import { clipSiblings, playClip, sweepClips } from './clips'
import { playSpellFx } from './pixiFx'
import {
  ATLAS_PLUGIN_ID,
  atlasTab,
  clearActiveInteraction,
  hurtToken,
  inflictTokenConditions,
  linkedNote,
  pushToken,
  reactionsOfToken,
  removeMeasure,
  saveModOfToken,
  scaleOf,
  setActiveInteraction,
  tokenOf,
  untracked,
  windowOf,
  type AtlasTab,
  type SyncVitalsCondition,
} from './scene'

/**
 * The bridge to an Atlas VTT scene, for a cast or a push from the sheet
 * (MYDND-172, MYDND-179, MYDND-211).
 *
 * Until MYDND-211 this went through the Atlas Spell Effects plugin, which played
 * JB2A art and lent us its way into Atlas. Atlas 0.15.0 draws spell effects of
 * its own, as a look on a kept area, so a bolt is now one of Atlas' own lines
 * (`boltLine`) and the plugin is not needed. Without Atlas, or without a map
 * open, or for a spell that is not aimed at a creature, `aimSpell` answers
 * `none` and Cast does what it always did. That covers the web build, whose `App`
 * has no Atlas leaves.
 *
 * **The AGPL boundary in `dice/obsidian/atlas.ts` applies here unchanged:**
 * nothing of Atlas is ever `require`d. Every runtime hop lives in `scene.ts`.
 *
 * `aimPush` is the same scene with no bolt asked of it, for the Push mastery on
 * a weapon's row (MYDND-179).
 */

/**
 * Draws a bolt as a kept area, and takes it away again once it has struck.
 *
 * **Both writes are untracked**, so neither is an undo step: an undo after a cast
 * takes back the hit points or the push, not half a bolt. The bolt is gone before
 * either is written, so no step remembers it either. It settles at once, drawing
 * nothing, where this Atlas cannot draw one (before 0.15.0, or a floor with no
 * room left) or where there is no canvas to time it by.
 */
function drawBolt(tab: AtlasTab, line: EffectArea): Promise<void> {
  const state = tab.store.getState()
  const view = windowOf(tab)
  if (typeof state?.addMeasure !== 'function' || !view) return Promise.resolve()
  const add = state.addMeasure
  const id = untracked(tab.store, () => add(line))
  if (typeof id !== 'string') return Promise.resolve()
  return new Promise(gone =>
    view.setTimeout(() => {
      untracked(tab.store, () => removeMeasure(tab.store, id))
      gone()
    }, boltShownMs()),
  )
}

/** The scene read and ready: who is there, and what can be done to them with no bolt. */
export interface ReadyPush {
  kind: 'ready'
  targets: SceneTarget[]
  /** Pushes the token straight away from the caster. Null if it cannot be moved. */
  push(targetId: string, feet: number): Pushed | null
  /** Pulls it straight toward the caster, to beside it at most (MYDND-319). */
  pull(targetId: string, feet: number): Pushed | null
  /**
   * Waits for the GM to click a token on the map, then answers it. `stopped` is
   * called instead when Escape is pressed or a later pick replaces this one.
   */
  pickOnMap(done: (targetId: string) => void, stopped?: () => void): void
}

/** A spell aimed and ready: who it could hit, and how to draw it. */
export interface ReadyAim extends ReadyPush {
  /** The spell's range in feet, or null where it has no number. */
  range: number | null
  /**
   * Draws the bolt at this token, or past it. Settles once the bolt has struck
   * and gone; null if either token has since left the map.
   */
  play(targetId: string, miss?: boolean): Promise<void> | null
  /** What the token's linked note says its AC is, or null. */
  acOf(targetId: string): Promise<number | null>
  /** Takes damage off the token's HP, after its defences. Null if it has no HP. */
  hurt(targetId: string, amount: number, damageType: string | null | undefined): Promise<Hurt | null>
  /** Reads the token's saving throw modifier from its linked note, or null (MYDND-323). */
  saveModOf(targetId: string, ability: SaveAbility): Promise<number | null>
  /** Applies condition(s) to the token (checking immunities and syncing PC vitals, MYDND-323). */
  inflict(targetId: string, conditions: readonly string[]): Promise<ConditionOutcome[]>
  /** Reads the token's self-targeted AC reactions (Shield, Parry…) from its linked note (MYDND-324). */
  reactionsOf(targetId: string): Promise<AcReaction[]>
  /** Plays a Shield / AC-reaction look around the target token (untracked). Null if token left the map. */
  playReaction(targetId: string, look: Bolt): Promise<void> | null
}

type NotReady =
  /** Nothing to aim with: no Atlas, no map, or a spell that is not aimed at a creature. */
  | { kind: 'none' }
  /** The character has no token on this map. */
  | { kind: 'no-caster' }
  /** The caster is alone on this map. */
  | { kind: 'no-targets' }

export type Aim = NotReady | ReadyAim
export type PushAim = NotReady | ReadyPush

/**
 * A pick on the map, through Atlas' own selection: a click on a token selects it
 * alone, so the pick is the first time a single token other than the caster is
 * selected. Atlas has hit-tested the click, so nothing here reads the canvas or
 * swallows a pointer event. The selection is cleared first, or a click on the
 * token already selected would change nothing and never answer. Selection is not
 * on Atlas' undo history.
 */
function pickToken(tab: AtlasTab, caster: string, done: (targetId: string) => void, stopped?: () => void): void {
  const { store } = tab
  if (typeof store.subscribe !== 'function') {
    setActiveInteraction(null)
    stopped?.()
    return
  }
  // The map's own document, so Escape is heard in a popout. Without a canvas, only a later pick stops it.
  const doc = tab.canvas?.ownerDocument ?? null
  let unsubscribe: (() => void) | null = null
  const finish = (): void => {
    unsubscribe?.()
    doc?.removeEventListener('keydown', onKey, true)
    clearActiveInteraction(stop)
  }
  const stop = (): void => {
    finish()
    stopped?.()
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') stop()
  }

  setActiveInteraction(stop)
  store.getState()?.clearSelection?.()
  const off = store.subscribe(state => {
    const ids = state?.selectedIds
    if (!Array.isArray(ids) || ids.length !== 1) return
    const [id] = ids as unknown[]
    const picked = state?.objects?.tokens?.[id as string]
    // A clip playing on the map is no target, even if the GM clicks it.
    if (typeof id !== 'string' || id === caster || !picked || isClipToken(picked)) return
    finish()
    done(id)
  })
  if (typeof off === 'function') unsubscribe = off as () => void
  doc?.addEventListener('keydown', onKey, true)
}

/**
 * A token's AC, from the note it links to: a statblock for a monster, the
 * character's own note for a player. Its frontmatter first, from the metadata
 * cache; failing that its ` ```statblock ` fence, where Atlas' own SRD
 * statblocks keep it (MYDND-328).
 */
async function acOfToken(app: App, token: RawToken | undefined): Promise<number | null> {
  const file = linkedNote(app, token)
  if (!file) return null
  const fromFrontmatter = acFrom(app.metadataCache?.getFileCache?.(file)?.frontmatter?.ac)
  if (fromFrontmatter !== null || typeof app.vault?.cachedRead !== 'function') return fromFrontmatter
  return app.vault.cachedRead(file).then(acFromStatblock, () => null)
}

/** Whether Atlas is installed at all: read in a render, so it touches no scene. */
export const canAim = (app: App): boolean => {
  const host = app as unknown as { plugins?: { plugins?: Record<string, unknown> } }
  return Boolean(host.plugins?.plugins?.[ATLAS_PLUGIN_ID])
}

/** Who is on the map with this character, whatever is about to be done to them. */
function sceneAim(
  app: App,
  tab: AtlasTab,
  character: { name?: string; notePath?: string } | null | undefined,
): NotReady | (ReadyPush & { caster: string }) {
  // A clip a closed Obsidian or an undo left behind goes before anything is read (MYDND-325).
  sweepClips(tab)
  const tokens = tab.store.getState()?.objects?.tokens
  if (!tokens) return { kind: 'none' }

  const caster = casterId(tokens, character)
  const from = caster ? tokenOf(tab, caster) : null
  if (!caster || !from) return { kind: 'no-caster' }

  const targets = targetsFrom(tokens, caster, from, scaleOf(tab))
  if (targets.length === 0) return { kind: 'no-targets' }

  return {
    kind: 'ready',
    caster,
    targets,
    push: (targetId, feet) => pushToken(app, tab, caster, targetId, feet),
    pull: (targetId, feet) => pushToken(app, tab, caster, targetId, feet, true),
    pickOnMap: (done, stopped) => pickToken(tab, caster, done, stopped),
  }
}

/**
 * A self spell's effect round its caster (MYDND-339), settled once it is gone,
 * or null where nothing can be drawn: no map, no token for the caster, a
 * hidden caster, or a map that cannot take it.
 */
export function playAura(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  fx: FxLook,
): Promise<void> | null {
  const tab = atlasTab(app)
  const tokens = tab?.store.getState()?.objects?.tokens
  if (!tab || !tokens) return null
  const caster = casterId(tokens, character)
  const at = caster ? tokenOf(tab, caster) : null
  if (!caster || !at || tokens[caster]?.isHidden === true) return null
  return playSpellFx(tab, { shape: 'self', type: fx.type, types: fx.types, caster: at, aim: at, hits: [] })
}

/** What a push with no spell can aim at right now. Read when pressed, as `aimSpell` is. */
export function aimPush(app: App, character: { name?: string; notePath?: string } | null | undefined): PushAim {
  const tab = atlasTab(app)
  return tab ? sceneAim(app, tab, character) : { kind: 'none' }
}

/**
 * What a cast of `spell` can aim at right now, drawn as `effect`: the row's
 * assignment, or its default bolt (`effectFor`, MYDND-319). A spell with no
 * effect is `none`, and Cast is the one click it always was.
 *
 * Read when Cast is pressed, never in a render: a token moves without this pane
 * hearing about it.
 */
export function aimSpell(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  effect: SceneEffect | null,
  range?: string | null,
  options?: { allowNoEffect?: boolean; syncVitals?: SyncVitalsCondition },
): Aim {
  return effect || options?.allowNoEffect ? aimAt(app, character, effect, range, options?.syncVitals) : { kind: 'none' }
}

/**
 * What a weapon or an unarmed strike can aim at (MYDND-319). It aims whether or
 * not it has an effect: with none it draws nothing, and still rolls at the
 * target's AC and takes its hit points.
 */
export function aimStrike(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  effect: SceneEffect | null,
  range?: string | null,
  syncVitals?: SyncVitalsCondition,
): Aim {
  return aimAt(app, character, effect, range, syncVitals)
}

function aimAt(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
  effect: SceneEffect | null,
  range?: string | null,
  syncVitals?: SyncVitalsCondition,
): Aim {
  const tab = atlasTab(app)
  if (!tab) return { kind: 'none' }

  const scene = sceneAim(app, tab, character)
  if (scene.kind !== 'ready') return scene
  const { caster } = scene

  return {
    ...scene,
    range: rangeFeet(range),
    // Positions are read again here: a pick on the map can take a while.
    play(targetId, miss = false) {
      const start = tokenOf(tab, caster)
      const end = tokenOf(tab, targetId)
      if (!start || !end) return null
      if (!effect) return Promise.resolve()
      const casterToken = tab.store.getState()?.objects?.tokens?.[caster]
      const hidden = casterToken?.isHidden === true
      const to = miss ? missPoint(start, end, end.r, Math.random() < 0.5 ? 1 : -1) : end
      // The procedural effect, from the caster's edge (MYDND-339). Not for a
      // hidden caster: the player window draws the same stage.
      if (effect.fx && !hidden) {
        const { type, types } = effect.fx
        const length = Math.hypot(to.x - start.x, to.y - start.y) || 1
        const edge = { x: start.x + ((to.x - start.x) / length) * start.r, y: start.y + ((to.y - start.y) / length) * start.r }
        const drawn = playSpellFx(tab, { shape: 'single', type, types, caster: edge, aim: to, hits: [to] })
        if (drawn) return drawn
      }
      // `none` draws nothing of Atlas': the clip alone, or nothing (MYDND-328).
      const bolt = atlasLook(effect)
      const area = bolt && effectArea({
        delivery: effect.delivery,
        bolt,
        from: start,
        fromRadius: start.r,
        to,
        toRadius: end.r,
        scale: scaleOf(tab),
        level: casterToken?.level,
        hidden,
      })
      const look = (): Promise<void> => (area ? drawBolt(tab, area) : Promise.resolve())
      // A ranged clip is the whole shot, caster to target, so no line is drawn
      // before it (MYDND-328). Its variant is the one nearest the shot's length.
      if (effect.clip && rangedClipOf(effect.clip)) {
        const scale = scaleOf(tab)
        const feet = (Math.hypot(to.x - start.x, to.y - start.y) / scale.cell) * scale.feetPerCell
        const path = rangedVariant(effect.clip, clipSiblings(app, effect.clip), feet)
        const ranged = rangedClipOf(path)
        const flown = ranged ? playClip(app, tab, path, clipBetween({ from: start, to, clip: ranged, scale }), hidden) : null
        return flown ?? look()
      }
      // The clip lands where the look would (MYDND-325): at the target, or wide of it.
      const clip = (): Promise<void> | null =>
        effect.clip ? playClip(app, tab, effect.clip, clipOnTarget({ from: start, at: to, radius: end.r, scale: scaleOf(tab) }), hidden) : null
      // A beam travels as Atlas' line and lands as the clip; a strike or a
      // burst is the clip alone. Where no clip plays, the look is all there is.
      if (effect.delivery === 'beam') return look().then(() => clip() ?? undefined)
      return clip() ?? look()
    },
    acOf: targetId => acOfToken(app, tab.store.getState()?.objects?.tokens?.[targetId]),
    hurt: (targetId, amount, damageType) => hurtToken(app, tab, targetId, amount, damageType),
    saveModOf: (targetId, ability) => saveModOfToken(app, tab, targetId, ability),
    inflict: (targetId, conditions) => inflictTokenConditions(app, tab, targetId, conditions, syncVitals),
    reactionsOf: targetId => reactionsOfToken(app, tab, targetId),
    playReaction(targetId, look) {
      const end = tokenOf(tab, targetId)
      if (!end) return null
      const targetToken = tab.store.getState()?.objects?.tokens?.[targetId]
      const area = reactionArea({
        bolt: look,
        at: end,
        radius: end.r,
        scale: scaleOf(tab),
        level: targetToken?.level,
        hidden: targetToken?.isHidden === true,
      })
      return drawBolt(tab, area)
    },
  }
}
