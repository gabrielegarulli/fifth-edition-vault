// @ts-check
// Builder draft class selection, multiclassing, multiclass skill keys, and
// ability prerequisites. Re-exported by name from `../builderDraft.js`.

import { ABILITY_FULL_NAMES } from '../dnd5e.js'

/**
 * @typedef {import('./scores.js').Draft} Draft
 */

// PHB 2024 multiclass ability score prerequisites. Each entry is a list of
// requirement groups; each group is a list of {ability, score} pairs that must
// ALL be met — the class qualifies if ANY group is met. Classes absent from
// this table (homebrew) skip prereq validation. The Artificer's is in its own
// 2024 printing.
/** @type {Readonly<Record<string, readonly (readonly { ability: string, score: number }[])[]>>} */
const MULTICLASS_PREREQS = {
  Artificer: [[{ ability: 'int', score: 13 }]],
  Barbarian: [[{ ability: 'str', score: 13 }]],
  Bard: [[{ ability: 'cha', score: 13 }]],
  Cleric: [[{ ability: 'wis', score: 13 }]],
  Druid: [[{ ability: 'wis', score: 13 }]],
  Fighter: [[{ ability: 'str', score: 13 }], [{ ability: 'dex', score: 13 }]],
  Monk: [[{ ability: 'dex', score: 13 }, { ability: 'wis', score: 13 }]],
  Paladin: [[{ ability: 'str', score: 13 }, { ability: 'cha', score: 13 }]],
  Ranger: [[{ ability: 'dex', score: 13 }, { ability: 'wis', score: 13 }]],
  Rogue: [[{ ability: 'dex', score: 13 }]],
  Sorcerer: [[{ ability: 'cha', score: 13 }]],
  Warlock: [[{ ability: 'cha', score: 13 }]],
  Wizard: [[{ ability: 'int', score: 13 }]],
}

function blankClass() {
  return { id: null, name: null, source: null, level: 1, subclass: null, spellcastingAbility: null }
}

/**
 * @param {{ id?: string | null, name?: string | null, source?: string | null } | null | undefined} cls
 */
function classRow(cls) {
  return {
    id: cls?.id ?? null,
    name: cls?.name ?? null,
    source: cls?.source ?? null,
    level: 1,
    subclass: null,
    spellcastingAbility: null,
  }
}

// Selecting a class at index 0 also resets shared draft fields (save/skill
// proficiencies, weapon masteries, feature choices) because the primary class
// determines them. At index > 0, only the class row is replaced — per 5.5e
// multiclass rules, saves and starting skill picks come from the first class
// only.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {{ id?: string | null, name?: string | null, source?: string | null, data?: { saveProficiencies?: readonly string[] | null } | null } | null | undefined} cls a `content_class` row
 * @param {number} [index]
 * @returns {D}
 */
export function withClassSelected(draft, cls, index = 0) {
  const nextClasses = draft.classes.map((c, i) => (i === index ? classRow(cls) : c))
  if (index === 0) {
    return {
      ...draft,
      classes: nextClasses,
      saveProficiencies: cls?.data?.saveProficiencies ?? [],
      skillProficiencies: [],
      masteredWeapons: [],
      featureChoices: {},
      spells: { cantrips: [], known: [] },
    }
  }
  return withoutMulticlassSkills({ ...draft, classes: nextClasses }, draft.classes[index]?.id)
}

// Subclasses unlock at level 3, so dropping below 3 clears the pick.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {number} level
 * @param {number} [index]
 * @returns {D}
 */
export function withClassLevel(draft, level, index = 0) {
  const lvl = Math.min(20, Math.max(1, level))
  return {
    ...draft,
    classes: draft.classes.map((c, i) => (
      i === index ? { ...c, level: lvl, ...(lvl < 3 ? { subclass: null } : {}) } : c
    )),
  }
}

// Append a blank class row. Callers set it via withClassSelected(draft, cls, newIndex).
/**
 * @template {Draft} D
 * @param {D} draft
 * @returns {D}
 */
export function withClassAdded(draft) {
  return { ...draft, classes: [...draft.classes, blankClass()] }
}

// Remove the class at index; the first class is protected — at least one
// class row must remain. Removing a class that's a source of an ASI feat
// choice may leave orphaned entries in featureChoices; those are cleaned by
// finalization if the feature id no longer resolves.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {number} index
 * @returns {D}
 */
export function withClassRemoved(draft, index) {
  if (index === 0 || index >= draft.classes.length) return draft
  return withoutMulticlassSkills(
    { ...draft, classes: draft.classes.filter((_, i) => i !== index) },
    draft.classes[index]?.id,
  )
}

// A Bard, Ranger or Rogue taken beyond the first class grants one skill pick.
// It cannot share `skillProficiencies` with the first class's level-1 picks —
// writing it there replaced them (VAULT-243) — so it is a bare array in
// featureChoices under its own key, which baseJson already flattens into the
// character's skills. The key is the Obsidian plugin's spelling (MYDND-29).
/**
 * @param {unknown} classId
 * @returns {string}
 */
export function multiclassSkillKey(classId) {
  return `${classId}:multiclass:skills`
}

/**
 * @param {Draft} draft
 * @param {unknown} classId
 * @returns {string[]}
 */
export function multiclassSkills(draft, classId) {
  const picks = draft.featureChoices?.[multiclassSkillKey(classId)]
  return Array.isArray(picks) ? /** @type {string[]} */ (picks) : []
}

/**
 * @template {Draft} D
 * @param {D} draft
 * @param {unknown} classId
 * @param {readonly string[]} skills
 * @returns {D}
 */
export function withMulticlassSkills(draft, classId, skills) {
  return { ...draft, featureChoices: { ...draft.featureChoices, [multiclassSkillKey(classId)]: skills } }
}

// A bare array in featureChoices is flattened into skills whether or not the
// class that granted it is still on the draft, so a replaced or removed
// class's pick has to go with it.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {unknown} classId
 * @returns {D}
 */
function withoutMulticlassSkills(draft, classId) {
  const key = multiclassSkillKey(classId)
  if (classId == null || !(key in (draft.featureChoices ?? {}))) return draft
  const rest = { ...draft.featureChoices }
  delete rest[key]
  return { ...draft, featureChoices: rest }
}

// PHB 2024 multiclass prerequisite check. Returns true for classes without
// prereqs in the hardcoded table (homebrew) — enforcement is intentionally
// permissive for content the app doesn't recognize.
/**
 * @param {Readonly<Record<string, number | null | undefined>> | null | undefined} effectiveScores
 * @param {string} className
 * @returns {boolean}
 */
export function multiclassPrereqsMet(effectiveScores, className) {
  return multiclassPrereqsUnmet(effectiveScores, className) === null
}

/**
 * What the scores lack for a class's prerequisite, in words (MYDND-402): "Strength
 * 13 (you have 8) or Dexterity 13 (you have 12)". Only the scores that fall
 * short: a Monk with Dexterity 16 is told of Wisdom alone. Null when met, and
 * for a class this table does not know.
 *
 * @param {Readonly<Record<string, number | null | undefined>> | null | undefined} effectiveScores
 * @param {string} className
 * @returns {string | null}
 */
export function multiclassPrereqsUnmet(effectiveScores, className) {
  const groups = MULTICLASS_PREREQS[className] ?? []
  const short = groups.map(group => group.filter(({ ability, score }) => (effectiveScores?.[ability] ?? 0) < score))
  if (short.length === 0 || short.some(group => group.length === 0)) return null
  return short
    .map(group =>
      group
        .map(({ ability, score }) => `${ABILITY_FULL_NAMES[ability] ?? ability} ${score} (you have ${effectiveScores?.[ability] ?? 0})`)
        .join(' and '),
    )
    .join(' or ')
}
