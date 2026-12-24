// What a D&D Beyond Re-convert keeps of a Vault character's own choices.

import { SCENE_EFFECTS_KEY } from '../../spellEffects'
import { KNOWN_FORMS_KEY, readVaultCharacterOrThrow, VAULT_CHARACTER_FENCE, type VaultCharacterJson } from '../../characterModel'
import { extractFence } from '../../platform'

/**
 * A Re-convert rebuilds the ` ```vault-character ` block from D&D Beyond alone
 * (ADR 0010 §3), so a choice D&D Beyond cannot know was deleted without a word
 * (MYDND-347).
 *
 * **The keys are named, never the whole old block laid under the new one**: a
 * key the conversion chose to leave out would come back from before.
 */
const KEPT_KEYS: readonly string[] = [SCENE_EFFECTS_KEY, KNOWN_FORMS_KEY]

/**
 * The choices a Re-convert is about to replace, or `null` where the note has no
 * ` ```vault-character ` block, and so nothing to lose.
 *
 * **Refuses a block that will not read** (ADR 0003: a writer refuses). Writing
 * over it would delete whatever the player could still have repaired by hand.
 */
export function choicesBeforeReconvert(markdown: string | null | undefined): VaultCharacterJson | null {
  if (extractFence(markdown ?? '', VAULT_CHARACTER_FENCE) === null) return null
  return readVaultCharacterOrThrow(markdown)
}

/**
 * `json`, with the choices of `before` that D&D Beyond cannot know. Pure.
 *
 * - `scene_effects`, `known_forms` (MYDND-408), and each of `extraKeys` (the private domains' own, which
 *   this module cannot name), are the vault's whenever `before` has them.
 * - `masteredWeapons` and `portrait` are the conversion's when it brought one,
 *   else the ones `before` had: a conversion writes no masteries, and no
 *   portrait where the download is off, failed, or not this edition's.
 * - `hp_max_override` likewise (MYDND-389): D&D Beyond's own override when it
 *   has one, else the maximum set by hand in the vault.
 */
export function withPreservedReconvertChoices(
  json: VaultCharacterJson,
  before: VaultCharacterJson | null,
  extraKeys: readonly string[] = [],
): VaultCharacterJson {
  if (!before) return json
  const out: VaultCharacterJson = { ...json }
  for (const key of [...KEPT_KEYS, ...extraKeys]) {
    if (before[key] !== undefined) out[key] = before[key]
  }
  if (!json.masteredWeapons?.length && before.masteredWeapons?.length) out.masteredWeapons = before.masteredWeapons
  if (!json.portrait && before.portrait) out.portrait = before.portrait
  if (json.hp_max_override === undefined && before.hp_max_override !== undefined) out.hp_max_override = before.hp_max_override
  return out
}
