// @ts-check
// The effect vocabulary — VAULT-82, phase 1 of VAULT-66.
//
// Entry barrel for the closed effect type enum, envelope/activation gate,
// amount grammar, and plain-language effect describer. Implementations live in
// `./effects/{vocabulary,envelope,describe}.js`; every export stays here by
// name so `@vault/derive/effects.js` remains the one import path.

/**
 * @typedef {import('./effects/vocabulary.js').AmountObject} AmountObject
 * @typedef {import('./effects/vocabulary.js').Amount} Amount
 * @typedef {import('./effects/vocabulary.js').AmountContext} AmountContext
 * @typedef {import('./effects/vocabulary.js').WeaponPredicate} WeaponPredicate
 * @typedef {import('./effects/vocabulary.js').Effect} Effect
 * @typedef {import('./effects/vocabulary.js').Envelope} Envelope
 * @typedef {import('./effects/vocabulary.js').ProficiencyGrant} ProficiencyGrant
 */

export {
  EFFECT_TYPES,
  isKnownEffectType,
  RESET_KINDS,
  ACTION_KINDS,
  SPELL_GRANT_MODES,
  DICE_INTERVENTION_MODES,
  SPEED_MODES,
  WEAPON_PROFICIENCY_CATEGORIES,
  ARMOR_TRAINING_CATEGORIES,
  ARMOR_PENALTY_ABILITIES,
  normaliseWeaponProficiency,
  normaliseArmorTraining,
  normaliseProficiencyList,
} from './effects/vocabulary.js'

export {
  ENVELOPE_FIELDS,
  WEAPON_PREDICATE_KEYS,
  WEAPON_PREDICATE_CATEGORIES,
  WEAPON_PREDICATE_GRIPS,
  ACTIVATIONS,
  SOURCE_KINDS,
  readEnvelope,
  isActivated,
  effectKey,
  effectApplies,
  activeEffectKeys,
  applicableEffects,
  effectsOfType,
  AMOUNT_KINDS,
  resolveAmount,
  describeAmount,
  sumAmounts,
} from './effects/envelope.js'

export {
  weaponQualifier,
  describeEffect,
} from './effects/describe.js'
