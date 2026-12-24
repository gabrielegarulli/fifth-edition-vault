// @ts-check
// Pure operations on the Character Builder draft. Mirrors the ops-module
// pattern of vaultState.js / characterJson.js: functions take a draft and
// return a new draft (or a derived value) — no IO, no React.
//
// Entry barrel re-exporting every draft helper by name from
// `./builderDraft/{scores,classes,choices,persist}.js` so
// `@vault/derive/builderDraft.js` stays the single import path.

/**
 * @typedef {import('./builderDraft/scores.js').FeatRow} FeatRow
 * @typedef {import('./builderDraft/scores.js').DraftClass} DraftClass
 * @typedef {import('./builderDraft/scores.js').DraftFamiliar} DraftFamiliar
 * @typedef {import('./builderDraft/scores.js').Draft} Draft
 * @typedef {import('./builderDraft/scores.js').DraftPick} DraftPick
 * @typedef {import('./builderDraft/scores.js').ScoreIncrease} ScoreIncrease
 */

export {
  INITIAL_DRAFT,
  normalizeSpells,
  normalizeEquipment,
  draftFromCharacter,
  draftJson,
  resolveClasses,
  finalVaultJson,
} from './builderDraft/persist.js'

export {
  asiScoreBonus,
  featScoreBonus,
  featScoreIncreases,
  scoreIncreases,
  effectiveScore,
  uncappedScore,
  pointsRemaining,
  canIncrementScore,
  totalLevel,
  BACKGROUND_BONUS_MODES,
  backgroundBonusMode,
  withBackgroundBonusMode,
  withBackgroundBonus,
  withBackgroundSelected,
  backgroundBonusOptions,
} from './builderDraft/scores.js'

export {
  withClassSelected,
  withClassLevel,
  withClassAdded,
  withClassRemoved,
  multiclassSkillKey,
  multiclassSkills,
  withMulticlassSkills,
  multiclassPrereqsMet,
  multiclassPrereqsUnmet,
} from './builderDraft/classes.js'

export {
  withFeatureChoice,
  withFamiliarChoiceCleared,
  withFamiliarImprovements,
  familiarFromMonster,
  withFamiliarUpserted,
  expertiseSkills,
  expertiseTakenElsewhere,
  skillSourceMap,
  backgroundSkills,
} from './builderDraft/choices.js'
