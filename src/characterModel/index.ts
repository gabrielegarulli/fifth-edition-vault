// The characterModel domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export {
  addInputFor,
  baseOptions,
  genericBaseKind,
  type GenericBaseKind,
  type BagTab,
  isEssence,
  pickerMatches,
  type PickerOption,
  pouchGp,
  rowLabel,
  rowName,
  sortDdbItems,
  splitBag,
} from './model/bag'
export {
  createCharacters,
  filterRoster,
  formatRelativeTime,
  initiativeOrder,
  isCharacterNote,
  type Roster,
  type RosterEntry,
} from './model/characters'
export { CHARSHEET_FENCE, readSheetFromNote } from './model/ddb/charsheet'
export { buildSheet } from './model/ddb/derive'
export { fmtMod } from './model/sheet/abilityMod'
export type { DdbItemDefinition, DdbPayload } from './model/ddb/payload'
export { type DdbSettings, DEFAULT_DDB_SETTINGS } from './model/ddb/settings'
export {
  type Sheet,
  SHEET_VERSION,
  type AttackSwing,
  type SheetAttack,
  type SheetFeatureDie,
  type SheetFreeCast,
  type SheetItemCast,
  type SheetGrantedSpell,
  type SheetSpellcasting,
  type SheetSpellRider,
  type SheetItem,
  type SheetResource,
} from './model/sheet/sheet'
export {
  type AddItemInput,
  type CharacterInventory,
  type EquipInput,
  extractInventoryForWrite,
  extractInventoryFromNote,
  type FitInput,
  type FittedModification,
  generateItemId,
  type HydratedRow,
  hydrateRow,
  type InventoryCatalogs,
  type InventoryChange,
  type InventoryCommand,
  type InventoryCurrency,
  type InventoryItem,
  type InventoryRequirement,
  type Quirk,
  type ToggleInput,
  type TransferInput,
  type UnequipInput,
  writeInventoryToNote,
} from './model/inventory'
export {
  addCoins,
  breakIntoCoins,
  emptyCurrency,
  receiveCp,
  spendCp,
  type SpendResult,
} from './model/coins'
export { isLocalId, mintLocalId } from './model/localId'
export { companionView, parseSpeed, tamerLevelOf } from './model/sheet/companion'
export { armourTypeOf, type EquippedRow, type ItemBenefitOpts, itemDataSource, preloadCatalogs } from './model/sheet/equipment'
export type {
  SheetRules,
  WornFeatureNumbers,
  WornFeatureResolver,
  WornFeatures,
  WornFeatureSource,
} from './model/sheet/wornFeatures'
export { featureSources, picksAt } from './model/sheet/features'
export { beastForms, druidLevel, formFromStatblock, wildShapeRules, type WildShapeRules } from './model/sheet/wildShape'
export {
  subclassCompanions,
  subclassCompanionView,
  summonerOf,
  type CompanionAttack,
  type SubclassCompanion,
  type SubclassCompanionView,
} from './model/sheet/subclassCompanion'
export { overlayNote, projectSheetWithInventory } from './model/sheetProjection'
export {
  addSpell,
  bookCapacity,
  addPickerLists,
  casterCaps,
  castingClasses,
  type CharacterSpells,
  characterSpells,
  removeSpell,
  setSpellPrepared,
} from './model/spells/characterSpells'
export { afterFreeCasting, freeCastingRank, SPELL_RECALL } from './model/spells/freeCasting'
export { grantCasting } from './model/spells/grantCasting'
export { highestRank, MAX_RANK, shortRestPlan, slotMapFor, slotTable } from './model/spells/slots'
export {
  spellDamageBonus,
  spellPushFeet,
  type SpellRiderAmounts,
  spellRiderBonus,
  type SpellRoll,
  spellRoll,
} from './model/spells/spellDice'
export {
  ADDITIONAL_SPELLS,
  type AdditionalSpellPick,
  additionalSpellsAnswer,
  additionalSpellsKey,
  additionalSpellsOf,
} from './model/vaultCharacter/additionalSpells'
export { featureId, followedChoices } from './model/vaultCharacter/bake'
export { type FeatAddition, removableFeats, sheetFeatKey, withFeatAdded, withFeatRemoved } from './model/vaultCharacter/feats'
export {
  persistedVaultCharacter,
  readVaultCharacterFromNote,
  readVaultCharacterOrThrow,
  VAULT_CHARACTER_FENCE,
  type VaultCharacterJson,
  vaultCharacterProblems,
} from './model/vaultCharacter/fence'
export { buildVaultSheet, type BuiltSheet } from './model/vaultCharacter/index'
export {
  type AbilityAdjustment,
  type AbilityOverrides,
  ADJUSTMENT_CAP,
  adjustmentEffects,
  adjustmentProblems,
  type AdjustmentAbility,
  OVERRIDE_MAX,
  OVERRIDE_MIN,
  readAdjustments,
  readOverrides,
  readHpMaxOverride,
  HP_MAX_OVERRIDE_MAX,
} from './model/vaultCharacter/adjustments'
export {
  type CharacterDetails,
  type DetailKey,
  DETAILS_KEY,
  LONG_DETAILS,
  readCharacterDetails,
  SHORT_DETAILS,
  writeCharacterDetails,
} from './model/vaultCharacter/details'
export {
  addXp,
  type CastCost,
  castSpell,
  clearDefense,
  concentrationDc,
  type DefenseType,
  emptyVitals,
  endConcentration,
  exhaustionD20Penalty,
  extractVitalsForWrite,
  extractVitalsFromNote,
  heal,
  MAX_EXHAUSTION,
  hurtFamiliar,
  longRest,
  recordDeathSave,
  refundSlot,
  refundUse,
  restoreUses,
  revertShape,
  seedFromSheet,
  setConcentration,
  setDefense,
  setExhaustion,
  setInspiration,
  setTemp,
  setXp,
  shapeInto,
  shortRest,
  spendHitDie,
  spendPoints,
  spendSlot,
  spendUse,
  type StoredDefense,
  takeDamage,
  toggleCondition,
  toggleEffect,
  type Vitals,
  type WildShapeForm,
  writeVitalsToNote,
} from './model/vitals'
export { type ProjectedVitals, projectVitals } from './model/vitalsProjection'
export { consumableUse, type ConsumableUse, type ConsumableRow } from './model/consumables'
