// The compendium domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export {
  baseClassName,
  type ClassCatalog,
  type ClassFence,
  type ClassRow,
  type FenceFeature,
  type SubclassCatalog,
  subclassesOf,
  type SubclassFence,
  type SubclassRow,
} from './model/classes'
export {
  type FeatureCell,
  featuresByLevel,
  groupClasses,
  groupSubclasses,
  highestSlot,
  levelIn,
  type Progression,
  readProgression,
  type SubclassGroupId,
} from './model/classShelves'
export {
  booksInPlay,
  booksOf,
  isLegacyEdition,
  searchShelfRows,
  type Shelf,
  type ShelfKind,
  type ShelfRow,
  shelvesBySource,
} from './model/shelves'
export { sourceLabel, sourceMatches } from './model/sourceNames'
export {
  CATALOG_KEYS,
  catalogCounts,
  type CatalogKey,
  type Compendium,
  createCompendium,
} from './model/compendium'
export {
  describeEffectCoverage,
  type FeatEffects,
  type ResolvedEffect,
  resolveFeatEffects,
} from './model/featEffects'
export {
  abilitiesFromFence,
  byFeatName,
  countsFromFence,
  type FeatBenefit,
  type FeatCatalog,
  type FeatKind,
  type FeatRow,
} from './model/feats'
export {
  damageCell,
  type ItemKind,
  itemLine,
  kindOf,
  type KindShelf,
  kindShelf,
  poundsLabel,
  type Proficiency,
  proficiencyFor,
  propertiesCell,
  shelveByKind,
} from './model/itemKinds'
export {
  type ItemCatalog,
  type ItemFence,
  type ItemRow,
  type MagicItemCatalog,
  type MagicItemRow,
  packContentsFrom,
} from './model/items'
export {
  bonusLine,
  type Category,
  categoryLabel,
  categoryOf,
  chargeCount,
  chargeLadder,
  chargesChip,
  type ChargeStep,
  effectLine,
  iconOf,
  itemFlagsOf,
  type ItemIcon,
  itemShelfWhen,
  itemValueCp,
  valuedItemOf,
  kindLabel,
  parseCast,
  type RarityShelf,
  rechargeLine,
  rechargeTile,
  restrictionText,
  rowCorner,
  rowFlags,
  saveDcOf,
  shelfOf,
  shelveItems,
  weightLabel,
} from './model/itemShelves'
export {
  ABILITY_LABELS,
  copperLabel,
  crLabel,
  featKindLabel,
  humanise,
  rarityColorVar,
  schoolLabel,
} from './model/labels'
export {
  type ConditionRow,
  conditionsByName,
  type DiseaseRow,
  isStandardCondition,
  STANDARD_CONDITIONS,
} from './model/conditions'
export { type LanguageCatalog, type LanguageRow, languagesByName } from './model/languages'
export { ruleSection, type RuleSection, ruleTypeLabel, type VariantRuleCatalog, type VariantRuleRow } from './model/variantRules'
export { MASTERY_CUE, PROPERTY_CUE } from './model/weaponRules'
export {
  optionalFeatureFamily,
  type OptionalFeatureCatalog,
  type OptionalFeatureFence,
  type OptionalFeatureRow,
} from './model/optionalFeatures'
export {
  type BackgroundRow,
  backgroundToolsOf,
  type LineageFence,
  type SpeciesCatalog,
  type SpeciesRow,
  type ToolChoice,
} from './model/lineage'
export { initiativeMod, initiativePassiveShift, type MonsterInitiative, monsterInitiative } from './model/monsterInitiative'
export {
  abilitiesOf,
  flattenSaves,
  type MonsterCatalog,
  type MonsterRow,
  MOVE_MODES,
  type MoveMode,
  parseCr,
  statblockAc,
  type StatblockFence,
  statblockHp,
} from './model/monsters'
export {
  CR_DPR_RANGES,
  CR_HP_RANGES,
  CR_STEPS,
  crToIdealAc,
  crToIdealAtk,
  crToIdealDc,
  crToPb,
  crToString,
  crToXp,
  isScalableCr,
  scaledMonsterName,
  SKILL_TO_ABILITY,
} from './model/scaleMonsterTables'
export { scaleStatblock } from './model/scaleMonster'
export { statblockArt, statblockImage, withStatblockImage } from './model/statblockArt'
export { cantripTier, diceAtRank } from './model/spellRanks'
export { spellResolution } from './model/spellResolution'
export type { SpellCatalog, SpellRow } from './model/spells'
export {
  cardLine,
  CAST_AS,
  castAsOf,
  componentPips,
  diceLabel,
  kindLine,
  type LevelShelf,
  shelveSpells,
  shortDuration,
  shortRange,
  shortTime,
  spellFlagsOf,
  spellShelfWhen,
} from './model/spellShelves'
export { SRD_PAYLOAD } from './store/srd/payload'
export {
  bodyHash,
  describeSeedReport,
  inflateSrdArchive,
  noteFields,
  type SeedReport,
  seedSrdNotes,
  stampedWrite,
} from './store/srd/seed'
export { DEFAULT_TEMPLATES_FOLDER, templateFolderProblem } from './model/homebrewTemplates'
export { type NoteKind } from './model/noteTemplates'
export { describeTemplatesReport, writeHomebrewTemplates } from './store/templates'
