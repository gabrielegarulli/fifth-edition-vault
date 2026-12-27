// Which features a character has and what was picked at each: the one answer
// the Features tab and the Atlas mirror both draw.

import { totalLevelOf } from '@vault/derive/levelUp.js'
import { speciesTraitsAt } from '@vault/derive/speciesChoices.js'

import type { ClassRow, FenceFeature, LineageFence, SubclassRow } from '../../compendium'
import {
  additionalSpellsKey,
  featureId,
  type FeatureSources,
  followedChoices,
  picksAt,
  type Sheet,
  type VaultCharacterJson,
} from '../../characterModel'
import { additionalSpellsPlacement, choiceDetails, choicePicks, featureRows, type PickDetail } from '../../choices'

export type ClassSource = FeatureSources['classes'][number]

/** One feature, trait or feat, before anything draws it. */
export interface FeatureItem {
  name: string
  /** Null for a row that is not one of the note's features (the builder's `<owner> spells`). */
  level: number | null
  picks: string[]
  /** What each pick does, from the option's own row. */
  details: PickDetail[]
  markdown: string
}

/** What a class or subclass note's fence holds, as far as its features go. */
export type FeatureFence = { name?: string; features?: FenceFeature[]; data?: Record<string, unknown> } | null | undefined

/** Every answer one class or subclass note's features hold, followers included. */
function vaultAnswers(ownerId: string, fence: FeatureFence, json: VaultCharacterJson): Record<string, unknown> {
  const rows = (fence?.features ?? []).map(f => ({ ...f, id: featureId(ownerId, f) }))
  return { ...followedChoices(rows, json.featureChoices), ...(json.featureChoices ?? {}) }
}

/**
 * Whether the class keeps a spellbook: a Savant's picks are written into it,
 * so its additional-spells question reads them as spells, never cantrips.
 */
export function keepsSpellbook(
  src: ClassSource,
  classRows: readonly ClassRow[],
  subclassRows: readonly SubclassRow[],
  classFence: (id: string) => unknown,
): boolean {
  const className = subclassRows.find(r => r.id === src.id)?.className
  const classId = src.kind === 'class' ? src.id : classRows.find(r => r.name === className)?.id
  const fence = (classId ? classFence(classId) : null) as { data?: { spellbook?: unknown } } | null | undefined
  return Boolean(fence?.data?.spellbook)
}

/**
 * The features of one class or subclass, by level, up to the character's.
 *
 * @param owner the class D&D Beyond files the picks under: a subclass's own
 *   are its class's (MYDND-53)
 * @param json a Vault character's choices; null for a D&D Beyond one, whose
 *   picks are on its sheet
 */
export function classFeatureItems(
  src: ClassSource,
  fence: FeatureFence,
  { sheet, json, owner, spellbook }: { sheet: Sheet; json: VaultCharacterJson | null; owner: string; spellbook: boolean },
): FeatureItem[] {
  const features = (fence?.features ?? [])
    // An option of another feature (an invocation, a fighting style) is
    // a choice the character made or did not; it is not a feature they have.
    .filter(f => !f.data?.optionOf && f.level <= src.level)
    .sort((a, b) => a.level - b.level)
  // A Vault character's picks are its own answers, keyed as the builder keys
  // them, with the ones that follow another pick resolved as the bake does
  // (MYDND-181).
  const answers = json ? vaultAnswers(src.id, fence, json) : null
  // The rows the bake keys answers by, options included: a pick saved
  // without its text finds it on its option row (MYDND-279).
  const allRows = featureRows(src.id, fence?.features)
  // Spells a pick names, kept under `<owner>:additional-spells` (MYDND-279):
  // shown on the feature the builder asked them under.
  const extra = json
    ? additionalSpellsPlacement(
        src.id,
        fence?.name ?? src.name,
        fence?.data,
        allRows,
        src.level,
        json.featureChoices?.[additionalSpellsKey(src.id)],
        spellbook,
      )
    : null
  const extraOn = extra ? features.find(f => f.name === extra.name) : undefined

  const items = features.map((f): FeatureItem => {
    const answer = answers?.[featureId(src.id, f)]
    const picks = answers ? choicePicks(answer) : picksAt(sheet, owner, f.name, f.level)
    return {
      name: f.name,
      level: f.level,
      picks: f === extraOn && extra ? [...picks, ...extra.picks] : picks,
      details: answers ? choiceDetails(answer, allRows) : [],
      markdown: f.description ?? '',
    }
  })
  // No feature of that name (the builder's `<owner> spells`): a row of its own.
  if (extra && !extraOn) items.push({ name: extra.name, level: null, picks: extra.picks, details: [], markdown: '' })
  return items
}

/**
 * A species note's traits as a Vault character has them at its level: rewritten
 * by its version (a Red Dragonborn's Breath Weapon deals Fire damage,
 * MYDND-242), with its homebrew lineage's and its level choices' added, less
 * any it has not reached (MYDND-246) — no Celestial Revelation before 3.
 * A D&D Beyond character has no `json` here and shows the note's own.
 */
export function speciesTraitItems(fence: LineageFence | null | undefined, json: VaultCharacterJson | null): FeatureItem[] {
  const traits = json ? speciesTraitsAt({ data: fence ?? null }, json.race ?? null, totalLevelOf(json)) : (fence?.traits ?? [])
  return traits.map(t => ({ name: t.name ?? 'Trait', level: null, picks: [], details: [], markdown: t.text ?? '' }))
}
