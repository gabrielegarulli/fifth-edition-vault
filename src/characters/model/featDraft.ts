// A saved character as the builder's feat rules read it (MYDND-402).

import { ABILITY_KEYS, blankDraft, draftFromJson, heldFeats, type AbilityKey, type BuilderDraft } from '../../choices'
import { sheetFeatKey, type Sheet, type VaultCharacterJson } from '../../characterModel'

/**
 * The character as a draft holding **every** feat the note lists. One saved by
 * the web app may name a feat in `feats` alone, with no answer beside it
 * (MYDND-58), and it is held all the same.
 */
export function featDraft(json: VaultCharacterJson | null): BuilderDraft {
  if (!json) return blankDraft()
  const draft = draftFromJson(json)
  const held = new Set(heldFeats(draft).map(f => f.id))
  const listed = (Array.isArray(json.feats) ? json.feats : []).flatMap(f => (f?.id && !held.has(f.id) ? [f] : []))
  if (listed.length === 0) return draft
  return {
    ...draft,
    featureChoices: {
      ...draft.featureChoices,
      ...Object.fromEntries(
        listed.map(f => [sheetFeatKey(f.id), { type: 'feat', featId: f.id, featName: f.name ?? f.id }]),
      ),
    },
  }
}

/** The sheet's final scores, by the key the rules use. Null when it states none. */
export function sheetScores(sheet: Pick<Sheet, 'abilities'> | null | undefined): Partial<Record<AbilityKey, number>> | null {
  const scores: Partial<Record<AbilityKey, number>> = {}
  for (const { label, score } of sheet?.abilities ?? []) {
    const key = ABILITY_KEYS.find(k => k === label.toLowerCase())
    if (key) scores[key] = score
  }
  return Object.keys(scores).length > 0 ? scores : null
}
