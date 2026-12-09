// @ts-check
/**
 * D&D Beyond character v5 payload helpers (best-effort; schema is unofficial).
 *
 * Entry barrel re-exporting every public helper by name from
 * `./ddbDerive/{modifiers,combat,profile}.js` so `@vault/derive/ddbDerive.js`
 * stays the single import path.
 */

/**
 * @typedef {import('./ddbDerive/modifiers.js').DdbModifier} DdbModifier
 * @typedef {import('./ddbDerive/modifiers.js').DdbStat} DdbStat
 * @typedef {import('./ddbDerive/modifiers.js').DdbItem} DdbItem
 * @typedef {import('./ddbDerive/modifiers.js').DdbClass} DdbClass
 * @typedef {import('./ddbDerive/modifiers.js').DdbPayload} DdbPayload
 * @typedef {import('./ddbDerive/modifiers.js').PayloadArg} PayloadArg
 * @typedef {import('./ddbDerive/modifiers.js').DdbRow} DdbRow
 * @typedef {import('./ddbDerive/modifiers.js').StatLabel} StatLabel
 */

export {
  STAT_IDS,
  STAT_ORDER,
  ABILITY_SLUGS,
  flattenModifiers,
  ddbSpellBonusEffects,
  getSpellcastingClassName,
} from './ddbDerive/modifiers.js'

export {
  proficiencyBonus,
  totalCharacterLevel,
  getAbilityScore,
  getAbilityModifier,
  getSaves,
  getSkills,
  getPassives,
  getSpeed,
  getTempHitPoints,
  getInitiative,
  getSenses,
  deriveHp,
  deriveAc,
  abilityBlock,
} from './ddbDerive/combat.js'

export {
  getPayload,
  getName,
  getAvatarUrl,
  getBackdropUrl,
  getRace,
  getClasses,
  formatClasses,
  hasClass,
  getSpellcastingMod,
  getSpellcastingAbility,
  getInventory,
  getDamageDefenses,
  getHitDice,
  getSpeeds,
  getProficiencies,
  getFeats,
  getCurrency,
} from './ddbDerive/profile.js'
