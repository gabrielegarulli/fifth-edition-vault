import { boltOf, type Bolt, type BoltLook } from './beam'
import type { AnimationType } from './animation'
import { clipName, isClipPath, vaultPath } from './clip'

/**
 * What a character's spell or attack looks like on the Atlas scene, chosen per
 * row (MYDND-319).
 *
 * Pure, so the reading, the editing and the defaults run in plain Node. The
 * store writes it, in the character's ` ```vault-character ` fence.
 *
 * ## It is the player's choice, so it is in the choices fence
 *
 * Two players can want a different Fire Bolt, so an effect is per character and
 * per row: `scene_effects`, keyed `spell:<name>` or `attack:<name>`. The
 * choices fence because it is what the player picked, it survives a rebuild and
 * a re-sync (only the charsheet is rewritten), the builder lays the original
 * under its edits, and it travels with Sync. **Keyed by name**, because a
 * spell or attack row has no other identity: a renamed weapon falls back to the
 * default.
 *
 * ## The default is the bolt table
 *
 * With nothing assigned, a spell in `boltOf`'s nine keeps the bolt it always
 * had. Anything else has no effect until one is assigned, and an attack or a
 * spell with no effect still aims, rolls and hurts: it simply draws nothing.
 */

export const SCENE_EFFECTS_KEY = 'scene_effects'

/** How an effect travels: a line from the caster, a strike across the target, or a burst on it. */
export type Delivery = 'beam' | 'melee' | 'on-target'

/**
 * A row's look: one of Atlas' own, or `none`, for a clip with nothing of Atlas'
 * drawn under it (MYDND-328). Atlas never sees `none`: `atlasLook` answers null.
 */
export type SceneLook = BoltLook | 'none'

export interface SceneEffect {
  delivery: Delivery
  look: SceneLook
  /** `#rrggbb`: the look's colour, and an area template's outline under `none`. */
  color: string
  /**
   * A clip to play at the target as well (MYDND-325): the vault path of a WebM,
   * JB2A's as a rule. A beam draws its line and then the clip; a strike or a
   * burst plays the clip in place of its look. The look stays the fallback,
   * drawn where this Atlas cannot play a clip or the file is gone; with `none`
   * nothing is.
   */
  clip?: string
  /**
   * The procedural effect to draw (MYDND-339), set when a cast starts from the
   * spell's animation spec and never stored: `parseSceneEffect` does not read
   * it and `withSceneEffect` does not write it. `look` stays the fallback,
   * drawn where the map cannot take it.
   */
  fx?: FxLook
}

/** The types a procedural effect draws in (MYDND-339): the spell's first, and every one it deals. */
export interface FxLook {
  type: AnimationType
  types: readonly AnimationType[]
}

export const DELIVERIES: readonly { value: Delivery; label: string }[] = [
  { value: 'beam', label: 'Projectile or beam' },
  { value: 'melee', label: 'Melee strike' },
  { value: 'on-target', label: 'Burst on the target' },
]

/** Atlas' looks, with its own colour for each (0.15.0's `MeasureEffect`). */
export const LOOKS: readonly { value: SceneLook; label: string; color: string }[] = [
  { value: 'fire', label: 'Fire', color: '#ec7500' },
  { value: 'frost', label: 'Frost', color: '#8ad1f8' },
  { value: 'lightning', label: 'Lightning', color: '#086ddd' },
  { value: 'mist', label: 'Mist', color: '#9ca3af' },
  { value: 'radiance', label: 'Radiance', color: '#e0ac00' },
  { value: 'shadow', label: 'Shadow', color: '#6b21a8' },
  { value: 'none', label: 'None (clip only)', color: '#9ca3af' },
]

/** The Atlas look an effect draws, or null for `none` (MYDND-328). */
export const atlasLook = (effect: { look: SceneLook; color: string }): Bolt | null =>
  effect.look === 'none' ? null : { look: effect.look, color: effect.color }

export type EffectKind = 'spell' | 'attack'

/** The fence key for a row. Trimmed, case kept: it is a name a player reads in the YAML. */
export const effectKey = (kind: EffectKind, name: string): string => `${kind}:${name.trim()}`

const COLOUR = /^#[0-9a-f]{6}$/i
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** One stored effect, or null for anything a hand-edit has left unusable. */
export function parseSceneEffect(value: unknown): SceneEffect | null {
  if (!isRecord(value)) return null
  const delivery = DELIVERIES.find(d => d.value === value.delivery)?.value
  const look = LOOKS.find(l => l.value === value.look)
  if (!delivery || !look) return null
  const color = typeof value.color === 'string' && COLOUR.test(value.color) ? value.color.toLowerCase() : look.color
  // A clip that is no video is dropped, not the effect: the look still plays.
  const clip = typeof value.clip === 'string' && isClipPath(value.clip) ? vaultPath(value.clip) : ''
  return { delivery, look: look.value, color, ...(clip !== '' && { clip }) }
}

/**
 * The character's assignments. **A reader degrades**: a key that is not a
 * mapping, or an entry a hand-edit broke, is left out rather than failing the sheet.
 */
export function sceneEffectsOf(json: Record<string, unknown> | null | undefined): Record<string, SceneEffect> {
  const stored = json?.[SCENE_EFFECTS_KEY]
  if (!isRecord(stored)) return {}
  const out: Record<string, SceneEffect> = {}
  for (const [key, value] of Object.entries(stored)) {
    const effect = parseSceneEffect(value)
    if (effect) out[key] = effect
  }
  return out
}

/**
 * The json with one row's effect set, or removed with `null`. Every other key,
 * and every other entry under `scene_effects` (broken ones too, which are the
 * player's to fix), is kept as it was. An empty map is removed whole.
 */
export function withSceneEffect<T extends Record<string, unknown>>(json: T, key: string, effect: SceneEffect | null): T {
  const raw = json[SCENE_EFFECTS_KEY]
  const stored: Record<string, unknown> = isRecord(raw) ? { ...raw } : {}
  if (effect) {
    stored[key] = {
      delivery: effect.delivery,
      look: effect.look,
      color: effect.color,
      ...(effect.clip && { clip: effect.clip }),
    }
  } else delete stored[key]
  const next: Record<string, unknown> = { ...json }
  if (Object.keys(stored).length > 0) next[SCENE_EFFECTS_KEY] = stored
  else delete next[SCENE_EFFECTS_KEY]
  return next as T
}

/** The default for a spell: its bolt, where `boltOf` has one. Attacks have none. */
export function defaultEffect(kind: EffectKind, name: string): SceneEffect | null {
  const bolt = kind === 'spell' ? boltOf(name) : null
  return bolt ? { delivery: 'beam', ...bolt } : null
}

/** What a row plays: its assignment, else its default, else nothing. */
export function effectFor(assigned: Readonly<Record<string, SceneEffect>>, kind: EffectKind, name: string): SceneEffect | null {
  return assigned[effectKey(kind, name)] ?? defaultEffect(kind, name)
}

/** `Fire, projectile or beam`, and its clip where it has one, for a button's title. */
export function describeEffect(effect: SceneEffect | null): string {
  if (!effect) return 'No effect'
  const look = LOOKS.find(l => l.value === effect.look)?.label ?? effect.look
  const delivery = DELIVERIES.find(d => d.value === effect.delivery)?.label.toLowerCase() ?? effect.delivery
  return effect.clip ? `${look}, ${delivery}, clip ${clipName(effect.clip)}` : `${look}, ${delivery}`
}
