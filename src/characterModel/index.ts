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
  type SheetItem,
  type SheetResource,
} from './model/sheet/sheet'
export {
  type AddItemInput,
  type CharacterInventory,
  creatureTypeKey,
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
export { KNOWN_FORMS_KEY, type KnownForm, knownFormsOf, withKnownForm } from './model/knownForms'
export { bagWeight, catalogEntryOf, type WeighedCatalogs } from './model/itemWeight'
export { isLocalId, mintLocalId } from './model/localId'
export { companionView, parseSpeed, tamerLevelOf } from './model/sheet/companion'
export { withDisadvantage } from './model/sheet/disadvantage'
export { armourTypeOf, type EquippedRow, type ItemBenefitOpts, itemDataFromFence, itemDataSource, preloadCatalogs } from './model/sheet/equipment'
export type { SheetRules, WornFeatureNumbers, WornFeatureResolver, WornFeatureSource } from './model/sheet/wornFeatures'
export { type FeatureSources, featureSources, picksAt } from './model/sheet/features'
export { beastForms, formFromStatblock, statblockFlies, wildShapeRules } from './model/sheet/wildShape'
export {
  subclassCompanions,
  subclassCompanionView,
  summonerOf,
  type SubclassCompanion,
} from './model/sheet/subclassCompanion'
export { overlayNote, prepareOverlay, projectSheetWithInventory, type SheetOverlay } from './model/sheetProjection'
export {
  addSpell,
  bookCapacity,
  addPickerLists,
  type CasterCaps,
  type StoredSpell,
  casterCaps,
  castingClasses,
  type CharacterSpells,
  characterSpells,
  classSpellExtras,
  removeSpell,
  setSpellPrepared,
} from './model/spells/characterSpells'
export { afterFreeCasting, freeCastingRank, SPELL_RECALL } from './model/spells/freeCasting'
export { type SpellOwner, spellOwner, spellsOfClass } from './model/spells/spellOwner'
export { classCasting, grantCasting } from './model/spells/grantCasting'
export {
  classesOfSheet,
  highestRank,
  MAX_RANK,
  shortRestPlan,
  type SlotCount,
  slotCounts,
  slotMapFor,
  slotTable,
} from './model/spells/slots'
export { rollParts, rollText, spellDamageBonus, spellPushFeet, spellRiderBonus, type SpellRoll, spellRoll } from './model/spells/spellDice'
export {
  ADDITIONAL_SPELLS,
  type AdditionalSpellPick,
  additionalSpellsAnswer,
  additionalSpellsKey,
  additionalSpellsOf,
} from './model/vaultCharacter/additionalSpells'
export { featureId, followedChoices } from './model/vaultCharacter/bake'
export { spellDamageBonuses } from './model/vaultCharacter/spellDamage'
export { subclassSpellRiders } from './model/vaultCharacter/subclassFeatures'
export { type FeatAddition, removableFeats, isSheetKeyOf, sheetFeatKey, withFeatAdded, withFeatRemoved } from './model/vaultCharacter/feats'
export {
  persistedVaultCharacter,
  readVaultCharacterFromNote,
  readVaultCharacterOrThrow,
  VAULT_CHARACTER_FENCE,
  type VaultCharacterJson,
  vaultCharacterProblems,
} from './model/vaultCharacter/fence'
export { ChoicesMovedOnError, mergeChoices, sameChoices } from './model/vaultCharacter/merge'
export { buildVaultSheet, type BuiltSheet } from './model/vaultCharacter/index'
export {
  type AbilityAdjustment,
  type AbilityOverrides,
  ADJUSTMENT_CAP,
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
  extractVitalsForWrite,
  extractVitalsFromNote,
  heal,
  MAX_EXHAUSTION,
  exhaustionD20Penalty,
  hurtFamiliar,
  type PactSlots,
  refundPact,
  settlePact,
  spendPact,
  longRest,
  recordDeathSave,
  resolveDeathSave,
  type DamageOptions,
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
  cannotConcentrate,
  castWithoutConcentration,
  endsConcentration,
  toggleCondition,
  toggleEffect,
  type Vitals,
  type WildShapeForm,
  writeVitalsToNote,
} from './model/vitals'
export { type DeathCause, deathCauseLabel, type ProjectedVitals, projectVitals } from './model/vitalsProjection'
export { deathSaveBonus } from './model/deathSave'
export { rollEffects } from './model/rollEffects'
export { risingDc, risingSaveOf, type RisingSave } from './model/risingSave'
export { payFor, spendableRerolls } from './model/rollSpends'
export { attunementLimitOf } from './model/attunement'
export { type RestRecovery, restRecovery } from './model/restRecovery'
export {
  afterDefences,
  characterDefences,
  damageReductions,
  type DamageReduction,
  type DamageRoll,
  type DealtPart,
  declaredEffects,
  type Defence,
  type Defences,
  featNamesOf,
  NO_DEFENCES,
  type Strike,
  strikeVitals,
} from './model/strikes'
export { consumableUse } from './model/consumables'
