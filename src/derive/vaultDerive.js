// @ts-check
// Derivation layer for Vault Characters (source = 'vault').
// Mirrors the API surface of ddbDerive.js so MyCharacterPage can branch cleanly.
//
// Entry barrel re-exporting every public Vault derivation helper by name from
// `./vaultDerive/{core,combat,grants,classFeatures,classProfs}.js` so
// `@vault/derive/vaultDerive.js` remains the single import path.

/**
 * @typedef {import('./vaultDerive/core.js').VaultClass} VaultClass
 * @typedef {import('./vaultDerive/core.js').BackgroundBonuses} BackgroundBonuses
 * @typedef {import('./vaultDerive/core.js').OptionPick} OptionPick
 * @typedef {import('./vaultDerive/core.js').FeatureChoice} FeatureChoice
 * @typedef {import('./vaultDerive/core.js').VaultJson} VaultJson
 * @typedef {import('./vaultDerive/core.js').VaultChar} VaultChar
 * @typedef {import('./vaultDerive/core.js').ResourceRoll} ResourceRoll
 * @typedef {import('./vaultDerive/core.js').FeatureResource} FeatureResource
 * @typedef {import('./vaultDerive/core.js').AdvantageSource} AdvantageSource
 * @typedef {import('./vaultDerive/core.js').Sense} Sense
 * @typedef {import('./vaultDerive/classProfs.js').ClassData} ClassData
 * @typedef {import('./vaultDerive/classProfs.js').ToolChoiceCategory} ToolChoiceCategory
 * @typedef {import('./vaultDerive/classProfs.js').ClassToolChoice} ClassToolChoice
 */

export { abilityMod } from './dnd5e.js'

export {
  VAULT_SKILLS,
  VAULT_ABILITY_LABELS,
  VAULT_ABILITY_FULL,
  VAULT_ABILITY_KEYS,
  vaultPb,
  vaultTotalLevel,
  vaultClassLevel,
  vaultName,
  vaultAvatarUrl,
  vaultBackdropUrl,
  vaultRace,
  vaultFormatClasses,
  backgroundAbilityBonus,
  vaultAbilityScores,
  calcVaultMaxHp,
  HP_MAX_OVERRIDE_MAX,
  hpMaxOverrideOf,
  vaultHp,
  calcMaxHp,
  pointsSpent,
} from './vaultDerive/core.js'

export {
  acBonusApplies,
  vaultAc,
  vaultArmorState,
  vaultArmorPenaltyEffects,
  vaultInitiative,
  unarmoredMovementBonus,
  fastMovementBonus,
  rovingBonus,
  vaultSpeed,
  vaultSpeeds,
  vaultSaves,
  vaultSkills,
  vaultAbilityChecks,
  vaultAttackRolls,
  vaultCritRange,
  vaultPassives,
} from './vaultDerive/combat.js'

export {
  vaultToolProficiencies,
  vaultFeatureResources,
  vaultFamiliars,
  vaultMetamagic,
  vaultFeatureOptions,
  vaultSenses,
  vaultBonusCantrips,
  vaultSpellListAccess,
  vaultGrantedSpells,
  vaultFreeCastSpells,
  vaultInvocations,
} from './vaultDerive/grants.js'

export {
  vaultTamerLevel,
  vaultBardicInspiration,
  rageDamageBonus,
  vaultRage,
  vaultRageDamageEffects,
  vaultFavoredEnemy,
  vaultTireless,
  vaultNaturesVeil,
  vaultMonkFocus,
  vaultUncannyMetabolism,
  vaultDeflectAttacks,
  vaultWildShape,
  vaultChannelDivinity,
  vaultDivineIntervention,
  vaultLayOnHands,
  vaultPaladinChannelDivinity,
  vaultPaladinFreeCasts,
  vaultSecondWind,
  vaultActionSurge,
  vaultIndomitable,
  vaultSorceryPoints,
  vaultInnateSorcery,
  vaultSorcerousRestoration,
  vaultSneakAttack,
  vaultArcaneRecovery,
} from './vaultDerive/classFeatures.js'

export {
  CLASS_ACTION_NAMES,
  relentlessRage,
  vaultClassActions,
  vaultFlashOfGenius,
  vaultNatureMagician,
  vaultSpellStoringItem,
  vaultWildResurgence,
} from './vaultDerive/classActions.js'

export {
  classArmorProfs,
  classWeaponProfs,
  classToolProfs,
  classToolGrants,
  classToolChoices,
  classToolSlots,
  classToolPickGrants,
  classProficiencyBaseline,
  classMulticlassProfs,
  classPrimaryAbility,
  classPrimaryAbilityLabel,
} from './vaultDerive/classProfs.js'
