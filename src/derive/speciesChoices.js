// @ts-check
// The choices a species makes the player make at creation, and what they grant
// (VAULT-170).
//
// Entry barrel re-exporting every species choice helper by name from
// `./speciesChoices/{base,versions,traits,grants}.js` so
// `@vault/derive/speciesChoices.js` stays the single import path.

/**
 * @typedef {import('./speciesChoices/base.js').RaceData} RaceData
 * @typedef {import('./speciesChoices/base.js').DraftRace} DraftRace
 * @typedef {import('./speciesChoices/base.js').SpeciesTrait} SpeciesTrait
 * @typedef {import('./speciesChoices/base.js').SpeciesVersion} SpeciesVersion
 * @typedef {import('./speciesChoices/base.js').VersionCantrip} VersionCantrip
 * @typedef {import('./speciesChoices/base.js').CantripChoice} CantripChoice
 * @typedef {import('./speciesChoices/base.js').SpeciesSpell} SpeciesSpell
 * @typedef {import('./speciesChoices/base.js').SpeciesSpellcasting} SpeciesSpellcasting
 * @typedef {import('./speciesChoices/base.js').Lineage} Lineage
 * @typedef {import('./speciesChoices/versions.js').LevelChoiceOption} LevelChoiceOption
 * @typedef {import('./speciesChoices/versions.js').LevelChoice} LevelChoice
 * @typedef {import('./speciesChoices/traits.js').TraitChoiceOption} TraitChoiceOption
 * @typedef {import('./speciesChoices/traits.js').TraitChoice} TraitChoice
 * @typedef {import('./speciesChoices/grants.js').ProficiencyKind} ProficiencyKind
 * @typedef {import('./speciesChoices/grants.js').ProficiencyChoice} ProficiencyChoice
 * @typedef {import('./speciesChoices/grants.js').SpeciesFeatGrant} SpeciesFeatGrant
 */

export {
  SIZE_FULL,
  ABILITY_FULL,
  sizeOptions,
  needsSizeChoice,
  resolvedSize,
  abilityOptions,
  needsAbilityChoice,
  abilityQuestion,
  lineageOptions,
  selectedLineage,
  cantripChoiceFor,
  speciesSpellcastingAbility,
  speciesSpells,
} from './speciesChoices/base.js'

export {
  versionQuestion,
  versionOptions,
  selectedVersion,
  versionTraits,
  versionProblem,
  versionCantripChoice,
  versionCantripPick,
  versionCantripProblem,
  levelChoices,
  levelChoiceAnswers,
  levelChoiceAnswer,
  levelChoicesDue,
  withLevelChoice,
  ownVersionTraits,
} from './speciesChoices/versions.js'

export {
  traitChoices,
  traitChoiceSlots,
  traitChoicePicks,
  withTraitChoice,
  traitChoiceOffered,
  traitChoiceProblem,
  speciesTraitsAt,
} from './speciesChoices/traits.js'

export {
  speciesChoiceProblems,
  PROFICIENCY_KINDS,
  fixedProficiencies,
  proficiencyChoices,
  proficiencyPicks,
  proficiencyLabel,
  proficiencyProblem,
  speciesProficiencies,
  SPECIES_FEAT_KEY,
  ANY_SPECIES_FEAT_KINDS,
  speciesFeatGrant,
  speciesFeatKeys,
  isSpeciesFeatKey,
  speciesFeatAllowed,
  speciesFeatText,
} from './speciesChoices/grants.js'
