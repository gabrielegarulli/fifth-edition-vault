// Re-opening a saved `vault-character` into a `BuilderDraft` and serialising a
// draft back into `VaultCharacterJson` (including edit-mode merge).

import { draftFromCharacter, finalVaultJson } from '@vault/derive/builderDraft.js'

import type { BackgroundRow, SubclassFence } from '../../../compendium'
import {
  readAdjustments,
  readHpMaxOverride,
  readOverrides,
  type CharacterDetails,
  type VaultCharacterJson,
} from '../../../characterModel'
import { adjustmentKeys } from '../abilityAdjustments'
import { doubledTools, keptReplacements, type EquipmentCatalogRow } from '../choices'
import { classData, raceData, type BuilderDraft, type ClassSource } from './types'

/** `languagePicks` as the json keeps it: no blank slot, no empty grant, no key at all when there are none. */
export function languagePicksToJson(picks: BuilderDraft['languagePicks']): { languagePicks?: Record<string, string[]> } {
  const kept = Object.entries(picks ?? {})
    .map(([key, list]) => [key, (Array.isArray(list) ? list : []).filter(l => typeof l === 'string' && l.trim() !== '')] as const)
    .filter(([, list]) => list.length > 0)
  return kept.length > 0 ? { languagePicks: Object.fromEntries(kept) } : {}
}

/** A saved character re-opened for editing. */
export function draftFromJson(json: VaultCharacterJson): BuilderDraft {
  // `draftFromCharacter` is the web app's and knows none of these keys.
  const draft = draftFromCharacter({ json, name: json.name }) as unknown as BuilderDraft
  const rawEquip = json.equipment as Record<string, unknown> | undefined
  const backgroundOption = typeof rawEquip?.backgroundOption === 'string' ? rawEquip.backgroundOption : null
  const rawChoices = rawEquip?.backgroundChoices
  const backgroundChoices =
    rawChoices && typeof rawChoices === 'object' && !Array.isArray(rawChoices)
      ? ({ ...(rawChoices as Record<string, EquipmentCatalogRow>) })
      : {}
  return {
    ...draft,
    languages: json.languages ?? [],
    languagePicks: { ...(json.languagePicks ?? {}) },
    // The replacements are saved inside `backgroundTools` too, so the sheet
    // reads them; they come back out here, or a replacement in a category the
    // background asks about would read as that question's answer.
    backgroundTools: (json.backgroundTools ?? []).filter(t => !(json.toolReplacements ?? []).includes(t)),
    toolReplacements: json.toolReplacements ?? [],
    portrait: typeof json.portrait === 'string' && json.portrait ? json.portrait : null,
    abilityAdjustments: readAdjustments(json.ability_adjustments),
    abilityOverrides: readOverrides(json.ability_overrides),
    hpMaxOverride: readHpMaxOverride(json.hp_max_override),
    ...(json.characterDetails && typeof json.characterDetails === 'object'
      ? { details: { ...(json.characterDetails as CharacterDetails) } }
      : {}),
    ...(backgroundOption
      ? {
          equipment: {
            ...draft.equipment,
            backgroundOption,
            backgroundChoices,
          },
        }
      : {}),
  }
}

/**
 * The feats an invocation grants (MYDND-175): Lessons of the First Ones names an
 * Origin feat, which is held like any other, so it joins `feats` for the bake.
 */
export function invocationFeats(draft: Pick<BuilderDraft, 'featureChoices'>) {
  return Object.values(draft.featureChoices).flatMap(answer => {
    const choice = answer as { type?: string; invocations?: unknown } | null
    if (choice?.type !== 'invocations' || !Array.isArray(choice.invocations)) return []
    return (choice.invocations as Array<{ target?: { kind?: string; id: string; name: string; source?: string | null } | null }>).flatMap(p =>
      p?.target?.kind === 'origin_feat' ? [{ id: p.target.id, name: p.target.name, source: p.target.source ?? null }] : [],
    )
  })
}

/** The first class's skill pick count (`data.skillChoices.count`), or null when it has none. */
function classPickCount(source: ClassSource | null | undefined): number | null {
  const choices = source?.fence?.data?.skillChoices as { count?: unknown } | undefined
  const count = Number(choices?.count)
  return Number.isFinite(count) && count > 0 ? count : null
}

/**
 * The json to save.
 *
 * `finalVaultJson` builds the character from the draft alone, so any key the
 * draft does not model would vanish on an edit — anything a later ticket adds,
 * or a hand-edit to the fence. In edit mode the original is therefore laid **under** the result: every key
 * the builder decides is the builder's, and every key it does not know about
 * survives the round trip untouched.
 */
export function toVaultJson(
  draft: BuilderDraft,
  { classSources, subclassFences = [], race, background = null, original }: {
    /** One per `draft.classes` entry, in order; null where none is picked or loaded. */
    classSources: ReadonlyArray<ClassSource | null>
    /**
     * Each class's chosen subclass fence, in the same order (MYDND-182). A class
     * that does not cast takes its subclass's ability from it — the Eldritch
     * Knight's Intelligence — and every reader of "is this a caster" reads that.
     */
    subclassFences?: ReadonlyArray<SubclassFence | null>
    race: ReturnType<typeof raceData> | null
    /** The chosen background's row; its skills are baked in (VAULT-244). */
    background?: BackgroundRow | null
    original?: VaultCharacterJson | null
  },
): VaultCharacterJson {
  const rows = classSources.map(s => (s ? classData(s) : null))
  // `finalVaultJson` writes `skillProficiencies` as the first class's picks,
  // then every feature's skill pick, then the background's. Re-opened, that
  // whole array comes back as the draft's class picks, so a background or a
  // feature pick changed since would leave the old skills on the character.
  // The Class step shows and edits only the first `count` of them, so only
  // those are the class's; the rest are rebuilt from the current answers.
  const count = classPickCount(classSources[0])
  const replacements = keptReplacements(draft, doubledTools(draft, classSources.map(s => s?.fence ?? null), background))
  // A class row with nothing picked saves no class entry at all, rather than a
  // nameless one at level 1 that every reader would have to step around — the
  // first class's, or an "Add class" row left blank.
  const shaped = {
    ...draft,
    classes: draft.classes.filter(c => c.id),
    ...(count === null ? {} : { skillProficiencies: draft.skillProficiencies.slice(0, count) }),
  }
  const catalogClasses = rows.filter((r): r is NonNullable<typeof r> => r !== null)
  const built = finalVaultJson(shaped, {
    classData: draft.classes[0]?.id ? rows[0] : null,
    catalogClasses,
    // `{ id, data }` is all `resolveClasses` reads of a subclass row.
    catalogSubclasses: draft.classes.flatMap((c, i) => {
      const fence = subclassFences[i]
      return c.subclass && fence ? [{ id: c.subclass.id, data: fence.data }] : []
    }),
    raceData: race,
    // `backgroundSkills` reads only `data.skillProficiencies`, as `skillSourceMap` does.
    backgroundData: background ? { data: { skillProficiencies: background.skillProficiencies } } : null,
  }) as VaultCharacterJson
  // `finalVaultJson` leaves masteries out because the web app keeps them in a
  // `weapon_masteries` table. The plugin has no table; the json is the store.
  const json = {
    ...built,
    feats: [...(built.feats ?? []), ...invocationFeats(draft)],
    masteredWeapons: draft.masteredWeapons ?? [],
    // The same again for what `finalVaultJson` has no key for (MYDND-171).
    languages: (draft.languages ?? []).filter(Boolean),
    // MYDND-332: kept whole, the empty slots out. A pick whose grant has gone
    // (a class removed) stays and is read by nothing: the bake counts only a
    // grant the notes still make.
    ...languagePicksToJson(draft.languagePicks),
    backgroundTools: [...new Set([...(background?.tools ?? []), ...(draft.backgroundTools ?? []), ...replacements])],
    toolReplacements: replacements,
  }
  const merged: VaultCharacterJson = original ? { ...original, ...json } : json
  // The portrait is the builder's (MYDND-216): set, it is written; cleared, it
  // goes, rather than the original's surviving under it. `finalVaultJson`
  // copies the draft's keys it does not know, so it is taken out first.
  delete merged.portrait
  delete merged.details
  // Builder-owned too: an override or a modifier line removed here goes.
  delete merged.ability_adjustments
  delete merged.ability_overrides
  delete merged.abilityAdjustments
  delete merged.abilityOverrides
  // Builder-owned too (MYDND-389): cleared here, the maximum is derived again.
  delete merged.hp_max_override
  delete merged.hpMaxOverride
  // Builder-owned (MYDND-332): every pick cleared leaves no key, not the original's.
  if (!json.languagePicks) delete merged.languagePicks
  return {
    ...merged,
    ...adjustmentKeys(draft),
    ...(draft.portrait ? { portrait: draft.portrait } : {}),
    ...(draft.details ? { characterDetails: draft.details } : {}),
  }
}
