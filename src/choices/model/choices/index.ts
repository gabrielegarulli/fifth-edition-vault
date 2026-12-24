/**
 * The Character Builder's choices (MYDND-29) — the pure half.
 *
 * MYDND-24 built the stepper; this module is what decides which questions each
 * class, subclass, level and feat asks, and whether they have been answered.
 * As there, **no rule is re-derived**: the counts, eligibility and resolution
 * all come from `@vault/derive` — the web builder's own modules, moved into the
 * shared library by VAULT-241. What lives here is only:
 *
 * - **Fence features as `content_*_feature` rows.** The web builder keys
 *   `featureChoices` by a row's uuid; a fence feature has none, so it is keyed
 *   by `featureId` — the *same* id the bake stamps on the feature's effects
 *   (`characterModel/model/vaultCharacter/bake.ts`). One id on both sides is the whole contract: a
 *   choice saved here is the choice the bake finds.
 * - **The web components' inline logic, collected.** `LevelProgressionAccordions`
 *   decides which picker a feature gets and whether it is complete inside JSX;
 *   both answers are here as functions, so they are testable without a DOM.
 * - **Note-to-row adapters** for items, the shape `startingEquipment.js` reads.
 *
 * Nothing here imports `obsidian` or React, so it runs in the `logic` project.
 *
 * Since MYDND-197 it is a folder, one module per choice, with `completeness.ts`
 * as the controller that combines them. This file is the surface: the names
 * other files import, exactly as when it was one file.
 */

export {
  type ChoiceKind,
  type ClassContext,
  type FeatData,
  type FeatureRow,
  type LevelItem,
  type OpenChoice,
} from './types'
export {
  ALL_SKILLS,
  classSkillChoices,
  multiclassSkillChoices,
  multiclassSkillKey,
  SKILL_NAME,
  type SkillChoices,
} from './skills'
export {
  featContext,
  fightingStyleFeats,
  invocationOwner,
  isAsiFeat,
  ORIGIN_FEAT_OWNER,
  originFeatComplete,
  speciesFeatProblems,
  spellListsTaken,
} from './feats'
export {
  draftFacts,
  EPIC_BOON_LEVEL,
  type FactSources,
  type FeatOffer,
  type FeatOffers,
  featOffers,
  featureNames,
  type HeldFeat,
  heldFeats,
  type PrerequisiteFacts,
  unmetFeatPicks,
  unmetPrerequisite,
  unmetText,
} from './prerequisites'
export {
  invocationCountAt,
  invocationOffered,
  type InvocationOption,
  type InvocationPick,
  invocationsComplete,
  type InvocationTarget,
  invocationTargetKind,
  type InvocationTargetKind,
  invocationTargets,
  isPactInvocation,
  keepingPrerequisites,
} from './invocations'
export {
  additionalSpellsFeature,
  additionalSpellsPlacement,
  choiceDetails,
  choicePicks,
  featureRows,
  type PickDetail,
  featureTitle,
  itemLabel,
} from './features'
export {
  canMaster,
  masteryCountAt,
  masteryCountFor,
  masteryOf,
  type MasteryWeapon,
  masteryWeaponOf,
  WEAPON_ITEM_TYPES,
} from './masteries'
export {
  choiceFeatureTypes,
  type FightingStyleChoiceOption,
  keepingOptionalFeaturePrerequisites,
  matchesFeatureTypes,
  mergeFightingStyleOptions,
  mergeInvocationOptions,
  mergeMetamagicOptions,
  mergeOptionalFeatureOptions,
  type MetamagicOption,
  neededOptionalFeatureIds,
  OPTIONAL_STYLE_ID_PREFIX,
  optionalFeatureAnswer,
  optionalFeatureCost,
  optionalFeatureCount,
  optionalFeatureDescription,
  type OptionalFeatureEntry,
  optionalFeatureMinLevel,
  optionalFeatureOffered,
  type OptionalFeatureOption,
  optionalFeatureOptions,
  optionalFeaturePicks,
  optionalFeatureRequires,
  PROGRESSION_FEATURE_MARK,
  progressionCountAt,
  progressionCounts,
  progressionFeatures,
  requiredOptionalFeatures,
} from './optionalFeatures'
export {
  LANGUAGE_PICKS,
  languagesComplete,
  type ProficiencyOption,
  RARE_LANGUAGES,
  speciesProficiencyOptions,
  STANDARD_LANGUAGES,
  TOOL_CHOICE_LABEL,
  toolChoiceComplete,
  toolPicksIn,
  toolSlugsOf,
  withLanguagePick,
  withToolPick,
} from './languagesAndTools'
export {
  classLanguageGrants,
  featLanguageGrantsOf,
  languageChoiceText,
  languageGrantComplete,
  languageGrantOptions,
  type LanguageNote,
  type LanguageOption,
  languagePicksAt,
  languagesHeldBesides,
  withLanguageGrantPick,
} from './languageGrants'
export {
  ABILITY_SCORE_CAP,
  adjustedScore,
  effectiveScores,
  judgedScores,
  type MulticlassProblem,
  multiclassProblems,
  type ScoreOverCap,
  scoreOverCapText,
  scoresOverCap,
  uncappedScores,
} from './abilityScores'
export {
  affinityPicks,
  bonusCantrips,
  type Caster,
  type CasterCaps,
  casters,
  maxSpellRank,
  offeredByAffinity,
  spellListAccess,
  type PickLists,
  pickLists,
  spellsComplete,
  spellsOfCaster,
  withSpellOwners,
} from './spells'
export {
  classPickedTools,
  classToolChoiceLabel,
  classToolChoicesOf,
  classToolOpenChoices,
  classToolOptions,
  classToolSlotsOf,
  doubledClassTools,
  doubledToolText,
  toolsHeldBesides,
  withClassToolPick,
} from './classTools'
export {
  classTools,
  doubledClassSkills,
  doubledSkillText,
  doubledTools,
  keptReplacements,
  replacementToolOptions,
  withToolReplacement,
} from './overlap'
export {
  backgroundEquipmentOptions,
  combinedEquipmentGrants,
  defaultEquipmentChoices,
  type EquipmentCatalogRow,
  type EquipmentDraft,
  type EquipmentEntry,
  equipmentGrants,
  type EquipmentOption,
  equipmentOptions,
  itemRowForEquipment,
} from './equipment'
export {
  itemComplete,
  levelItems,
  openChoicesOf,
} from './completeness'
