// @ts-check
// Builder draft feature choices, familiars, expertise, and skill provenance.
// Re-exported by name from `../builderDraft.js`.

import { speciesProficiencies } from '../speciesChoices.js'
import { pickEntries, picksOf } from './scores.js'
import { multiclassSkillKey } from './classes.js'

/**
 * @typedef {import('./scores.js').Draft} Draft
 * @typedef {import('./scores.js').DraftFamiliar} DraftFamiliar
 */

// --- Feature choices & familiars --------------------------------------------

/**
 * @template {Draft} D
 * @param {D} draft
 * @param {string} featureId
 * @param {unknown} choice
 * @returns {D}
 */
export function withFeatureChoice(draft, featureId, choice) {
  return { ...draft, featureChoices: { ...draft.featureChoices, [featureId]: choice } }
}

/**
 * @template {Draft} D
 * @param {D} draft
 * @param {string} featureId
 * @returns {D}
 */
export function withFamiliarChoiceCleared(draft, featureId) {
  return {
    ...draft,
    featureChoices: { ...draft.featureChoices, [featureId]: null },
    familiars: draft.familiars.filter(f => f.featureId !== featureId),
  }
}

/**
 * @template {Draft} D
 * @param {D} draft
 * @param {string} featureId
 * @param {{ improvements?: unknown }} choice
 * @returns {D}
 */
export function withFamiliarImprovements(draft, featureId, choice) {
  return {
    ...draft,
    featureChoices: { ...draft.featureChoices, [featureId]: choice },
    familiars: draft.familiars.map(f =>
      f.featureId === featureId ? { ...f, improvements: choice.improvements ?? [] } : f
    ),
  }
}

/**
 * @param {string} featureId
 * @param {{ monsterId?: string | null, monsterName?: string | null, improvements?: unknown }} choice
 * @param {{ cr?: unknown, size?: unknown, creature_type?: unknown, token_url?: string | null, image_url?: string | null, data?: unknown }} monster a monster row
 */
export function familiarFromMonster(featureId, choice, monster) {
  return {
    featureId,
    monsterId: choice.monsterId,
    monsterName: choice.monsterName,
    cr: monster.cr,
    size: monster.size,
    creatureType: monster.creature_type,
    tokenUrl: monster.token_url ?? null,
    imageUrl: monster.image_url ?? null,
    nickname: null,
    data: monster.data,
    currentHp: /** @type {{ hp?: { average?: number | null } | null } | null | undefined} */ (monster.data)?.hp?.average ?? 0,
    improvements: choice.improvements ?? [],
  }
}

/**
 * @template {Draft} D
 * @param {D} draft
 * @param {DraftFamiliar} entry
 * @returns {D}
 */
export function withFamiliarUpserted(draft, entry) {
  const idx = draft.familiars.findIndex(f => f.featureId === entry.featureId)
  const familiars = idx >= 0
    ? draft.familiars.map((f, i) => (i === idx ? entry : f))
    : [...draft.familiars, entry]
  return { ...draft, familiars }
}

// --- Expertise ---------------------------------------------------------------

// Expertise picks live in featureChoices under a tagged object so they stay
// distinguishable from plain skill-choice features (which are bare arrays and
// get flattened into skillProficiencies).
/**
 * @param {Draft} draft
 * @returns {string[]}
 */
export function expertiseSkills(draft) {
  return [...new Set(
    picksOf(draft.featureChoices)
      .filter(c => c?.type === 'expertise')
      .flatMap(c => c?.skills ?? [])
  )]
}

// Slugs already given Expertise by a feature *other* than featureId — used to
// stop a second Expertise grant (e.g. Rogue level 6) re-picking the same skill.
/**
 * @param {Draft} draft
 * @param {string} featureId
 * @returns {Set<string>}
 */
export function expertiseTakenElsewhere(draft, featureId) {
  return new Set(
    pickEntries(draft.featureChoices)
      .filter(([id, c]) => id !== featureId && c?.type === 'expertise')
      .flatMap(([, c]) => c?.skills ?? [])
  )
}

// --- Skill provenance --------------------------------------------------------

// The two skills a background grants, as character skill slugs. The catalog
// spells two of them with a space (`animal handling`, `sleight of hand`) where
// every character slug uses an underscore — the same split
// 20260728000001_normalize_skill_choice_slugs.sql fixed for class skill options.
/**
 * @param {{ data?: { skillProficiencies?: readonly unknown[] | null } | null } | null | undefined} backgroundData
 * @returns {string[]}
 */
export function backgroundSkills(backgroundData) {
  return (backgroundData?.data?.skillProficiencies ?? [])
    .filter(s => typeof s === 'string')
    .map(s => s.trim().toLowerCase().replace(/\s+/g, '_'))
}

// `subclassFeatures` is separate from `classFeatures` only because the catalog
// keeps them in two tables; a skill granted by College of Lore's Bonus
// Proficiencies has to name itself the same way a class feature's does, so both
// pools are searched.
/**
 * @param {Draft} draft
 * @param {{
 *   classData?: { name?: string | null } | null,
 *   backgroundData?: Parameters<typeof backgroundSkills>[0],
 *   raceData?: import('../speciesChoices.js').RaceData | null,
 *   classFeatures?: readonly { id?: string | null, name?: string | null }[] | null,
 *   subclassFeatures?: readonly { id?: string | null, name?: string | null }[] | null,
 * }} rows the catalog rows a skill can come from
 * @returns {Record<string, string>}
 */
export function skillSourceMap(draft, { classData, backgroundData, raceData, classFeatures, subclassFeatures }) {
  /** @type {Record<string, string>} */
  const map = {}
  for (const slug of draft.skillProficiencies) {
    map[slug] = `Core ${classData?.name ?? 'Class'} Traits`
  }
  for (const slug of backgroundSkills(backgroundData)) {
    if (!map[slug]) map[slug] = 'Background'
  }
  // Fixed and picked (MYDND-243): the Bugbear's Stealth, an Elf's Keen Senses.
  for (const slug of speciesProficiencies(raceData, draft.race, 'skill')) {
    if (!map[slug]) map[slug] = 'Species'
  }
  const namedFeatures = [...(classFeatures ?? []), ...(subclassFeatures ?? [])]
  const multiclassNames = new Map(
    (draft.classes ?? []).slice(1).map(c => [multiclassSkillKey(c.id), `Multiclass ${c.name ?? 'Class'} Traits`])
  )
  for (const [featureId, choice] of Object.entries(draft.featureChoices ?? {})) {
    // A bare array is a skill pick; `Array.isArray` answers `any[]`.
    const slugs = Array.isArray(choice) ? /** @type {string[]} */ (choice) : null
    if (!slugs) continue
    const feature = namedFeatures.find(f => f.id === featureId)
    const featureName = feature?.name ?? multiclassNames.get(featureId) ?? 'Feature'
    for (const slug of slugs) {
      if (!map[slug]) map[slug] = featureName
    }
  }
  return map
}
