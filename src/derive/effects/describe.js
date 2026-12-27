// @ts-check
// Plain-language effect rendering — VAULT-86.
//
// Turns any effect in the vocabulary into a human-readable phrase for the
// catalog, builder, and sheet (`weaponQualifier`, `describeEffect`).
// Re-exported by `../effects.js`.

import { ABILITY_FULL_NAMES, capitalize } from '../dnd5e.js'
import { toolName } from '../tools.js'
import {
  ACTION_KINDS,
  ARMOR_TRAINING_CATEGORIES,
  WEAPON_PROFICIENCY_CATEGORIES,
} from './vocabulary.js'
import { BACK_REFERENCE_NAMES, describeAmount } from './envelope.js'

/**
 * @typedef {import('./vocabulary.js').AmountObject} AmountObject
 * @typedef {import('./vocabulary.js').AmountContext} AmountContext
 * @typedef {import('./vocabulary.js').WeaponPredicate} WeaponPredicate
 * @typedef {import('./vocabulary.js').Effect} Effect
 */

// An amount when there may be no character to resolve it against.
//
// `describeAmount` returns null for `{ kind: 'proficiency_bonus' }` without a
// `ctx.pb`, which is every read on `/feats` — the catalog has no character.
// Rendering nothing there would hide the effect entirely, so an unresolved
// amount falls back to naming itself. On a sheet the live number wins.
/**
 * @param {unknown} raw
 * @param {AmountContext} ctx
 * @returns {string | null}
 */
function amountText(raw, ctx) {
  const resolved = describeAmount(raw, ctx)
  if (resolved !== null) return resolved
  if (!raw || typeof raw !== 'object') return null
  const amount = /** @type {AmountObject} */ (raw)
  switch (amount.kind) {
    case 'proficiency_bonus':
      return amount.times && amount.times !== 1
        ? `${String(amount.times)} × your Proficiency Bonus`
        : 'your Proficiency Bonus'
    case 'ability_modifier': {
      // A back-reference has no ability to name until there is a character (or,
      // for `attack`, a swing), so it names the *reference* instead. Without
      // this the whole effect falls through to its type name on `/feats`, where
      // nothing can ever resolve.
      const ability = BACK_REFERENCE_NAMES[amount.ability ?? '']
        ?? ABILITY_FULL_NAMES[amount.ability ?? '']
      if (!ability) return null
      const limits = [
        ...(typeof amount.min === 'number' ? [`minimum ${amount.min >= 0 ? '+' : ''}${amount.min}`] : []),
        ...(typeof amount.max === 'number' ? [`maximum ${amount.max >= 0 ? '+' : ''}${amount.max}`] : []),
      ]
      return `your ${ability} modifier${limits.length > 0 ? ` (${limits.join(', ')})` : ''}`
    }
    case 'class_level':
      return amount.class ? `your ${amount.class} level` : 'your level'
    case 'sum': {
      const parts = (amount.of ?? []).map(p => amountText(p, ctx)).filter(/** @returns {p is string} */ p => Boolean(p))
      return parts.length > 0 ? parts.join(' + ') : null
    }
    default:
      return null
  }
}

// `+3`, `-1`, `your Proficiency Bonus` — signed only when it is a bare number.
/**
 * @param {unknown} amount
 * @param {AmountContext} ctx
 * @returns {string | null}
 */
function signedAmountText(amount, ctx) {
  const text = amountText(amount, ctx)
  if (text === null) return null
  return /^\d/.test(text) ? `+${text}` : text
}

/**
 * @param {unknown} slug
 * @returns {string}
 */
function words(slug) {
  return typeof slug === 'string' ? slug.replace(/_/g, ' ') : ''
}

/**
 * @param {unknown} slug
 * @returns {string}
 */
function titled(slug) {
  return capitalize(words(slug))
}

/**
 * A skill's slug as its name: `sleight_of_hand` → "Sleight of Hand" (MYDND-438).
 *
 * @param {unknown} slug
 * @returns {string}
 */
function skillName(slug) {
  return words(slug).trim().split(/[\s-]+/).map(w => (w === 'of' ? w : capitalize(w))).join(' ')
}

/**
 * What an advantage on checks reaches: the one skill it names, or its ability.
 *
 * @param {Effect} e
 * @returns {string}
 */
function checksOf(e) {
  return `${e.skill ? skillName(e.skill) : (abilityName(e.ability) ?? 'ability')} checks`
}

/**
 * "Bludgeoning, Piercing and Slashing", from any list of names.
 *
 * @param {readonly string[]} names
 * @returns {string}
 */
function andList(names) {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * The classes an effect is narrowed to, as "Warlock " before a noun, or ''.
 *
 * @param {Effect} e
 * @returns {string}
 */
function classScope(e) {
  // `isArray` widens a readonly list to `any[]`, so the type is said again.
  const classes = Array.isArray(e.classes)
    ? /** @type {readonly unknown[]} */ (e.classes).filter(/** @returns {c is string} */ c => typeof c === 'string' && c !== '')
    : []
  return classes.length > 0 ? `${andList(classes)} ` : ''
}

/**
 * @param {unknown} slug
 * @returns {string | null}
 */
function abilityName(slug) {
  return typeof slug === 'string' ? (ABILITY_FULL_NAMES[slug] ?? null) : null
}

// "Strength", "Strength or Dexterity", "one ability score of your choice".
/**
 * @param {readonly unknown[] | null | undefined} options
 * @returns {string | null}
 */
function abilityList(options) {
  const names = (options ?? []).map(abilityName).filter(/** @returns {n is string} */ n => Boolean(n))
  if (names.length === 0) return null
  if (names.length === Object.keys(ABILITY_FULL_NAMES).length) {
    return 'one ability score of your choice'
  }
  if (names.length === 1) return names[0]
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`
}

// A `weapon` predicate as a trailing qualifier: "with Heavy weapons".
//
// It speaks only keys in `WEAPON_PREDICATE_KEYS` — VAULT-184. It used to read a
// `type` key, a bare-string predicate and a `hasProperty` alias, and
// `weaponMatches` checks none of the three, so each one described a narrowing
// and then applied to every weapon. Describing a key is a claim the walker
// honours it; a test holds the two to that.
//
// It still says nothing of `grip`, `sole` or `ability`, which under-describes
// Dueling ("with melee weapons") but never claims a narrowing that is not there.
/**
 * @param {unknown} raw the `weapon` predicate
 * @returns {string}
 */
export function weaponQualifier(raw) {
  if (!raw || typeof raw !== 'object') return ''
  const weapon = /** @type {WeaponPredicate} */ (raw)
  // `offHand` narrows to an *attack*, not to a class of weapons, so it reads
  // first and reads differently — "with Light weapons" would be true of the
  // main-hand swing too, and that is the one line this must not claim.
  if (weapon.offHand) return ' on the extra attack of the Light property'
  if (weapon.name) return ` with a ${weapon.name}`
  if (weapon.property) return ` with ${capitalize(words(weapon.property))} weapons`
  if (weapon.category) return ` with ${words(weapon.category)} weapons`
  return ' with some weapons'
}

// One phrasing per effect type. Anything returning null falls through to the
// type name — see `describeEffect`.
/** @type {Readonly<Record<string, (e: Effect, ctx: AmountContext) => string | null>>} */
const DESCRIBERS = {
  ability_score_choice(e, ctx) {
    const list = abilityList(e.options)
    if (!list) return null
    const amount = signedAmountText(e.amount ?? 1, ctx) ?? '+1'
    // "+1 Strength or Dexterity" names its abilities and needs no preposition;
    // "+1 to one ability score of your choice" does. Without the "to" the
    // all-six case reads "+1 one ability score".
    const joiner = list.startsWith('one ') ? ' to ' : ' '
    // The cap is the payoff an Epic Boon has and an ordinary feat does not, and
    // the display string it replaced could never say so. Stated only when it is
    // not the ordinary 20, so the common row stays clean.
    const cap = e.max && e.max !== 20 ? ` (to a maximum of ${e.max})` : ''
    return `${amount}${joiner}${list}${cap}`
  },
  ability_score_bonus(e, ctx) {
    const ability = abilityName(e.ability)
    if (!ability) return null
    // Said only when it is not 20, as `ability_score_choice` says it: Primal
    // Champion's "to a maximum of 25" (VAULT-262), a baked Epic Boon's 30.
    const cap = e.max && e.max !== 20 ? ` (to a maximum of ${e.max})` : ''
    return `${signedAmountText(e.amount ?? 1, ctx) ?? '+1'} ${ability}${cap}`
  },
  // "Intelligence becomes 19" alone would read as an override, and the floor
  // is the half a player asks about.
  ability_score_set(e) {
    const ability = abilityName(e.ability)
    const score = Number(e.score)
    if (!ability || !Number.isInteger(score) || score <= 0) return null
    return `${ability} ${score}, unless it is already higher`
  },
  ac_bonus(e, ctx) {
    const amount = signedAmountText(e.amount ?? 0, ctx)
    const requires = e.requires === 'armor' ? ' while wearing armor' : e.requires === 'unarmored' ? ' with no armor or shield' : ''
    return amount ? `${amount} AC${requires}` : null
  },
  attack_roll_bonus: (e, ctx) => bonusTo(e, ctx, 'attack rolls'),
  damage_roll_bonus: (e, ctx) => bonusTo(e, ctx, 'damage rolls'),
  saving_throw_bonus: (e, ctx) => bonusTo(e, ctx, `${abilityName(e.ability) ?? ''} saves`.trim()),
  initiative_bonus: (e, ctx) => bonusTo(e, ctx, 'Initiative'),
  ability_check_bonus: (e, ctx) => bonusTo(e, ctx, `${abilityName(e.ability) ?? 'ability'} checks`),
  skill_bonus: (e, ctx) => bonusTo(e, ctx, e.skill ? titled(e.skill) : 'skill checks'),
  passive_bonus: (e, ctx) => bonusTo(e, ctx, e.skill ? `passive ${titled(e.skill)}` : 'passive scores'),
  hp_bonus: (e, ctx) => bonusTo(e, ctx, 'hit points'),
  hp_bonus_per_level: (e, ctx) => bonusTo(e, ctx, 'hit points per level'),

  // VAULT-195. `bonusTo` would append a `weaponQualifier` to both of these, and
  // a spell attack bonus "with Finesse weapons" is a sentence that cannot be
  // true — so they phrase themselves rather than borrowing it.
  spell_attack_bonus: (e, ctx) => {
    const amount = signedAmountText(e.amount ?? 0, ctx)
    return amount ? `${amount} to spell attack rolls` : null
  },
  spell_save_dc_bonus: (e, ctx) => {
    const amount = signedAmountText(e.amount ?? 0, ctx)
    if (!amount) return null
    // "+1 to your Warlock spell save DCs" — the Rod of the Pact Keeper. Named in
    // the possessive the books use, and the unscoped case says "spell save DCs"
    // rather than "all spell save DCs": the qualifier is the exception.
    return `${amount} to ${classScope(e)}spell save DCs`
  },
  spell_attack_advantage: e => `Advantage on ${classScope(e)}spell attack rolls`,

  // "Use your Charisma modifier for attack and damage rolls with melee weapons".
  // Both halves are named because every feature granting one grants the other —
  // Pact of the Blade, Hex Warrior and Battle Ready all say "for the attack and
  // damage rolls" — and a player reading only "attack rolls" would reasonably
  // conclude the damage line was a bug.
  weapon_attack_ability_override(e) {
    const ability = abilityName(e.ability)
    if (!ability) return null
    return `Use your ${ability} modifier for attack and damage rolls${weaponQualifier(e.weapon)}`
  },

  attack_roll_advantage: e => `Advantage on attack rolls${weaponQualifier(e.weapon)}`,
  attack_roll_disadvantage: e => `Disadvantage on attack rolls${weaponQualifier(e.weapon)}`,
  saving_throw_advantage: e => advantageOn(e, 'Advantage'),
  saving_throw_disadvantage: e => advantageOn(e, 'Disadvantage'),
  ability_check_advantage: e => `Advantage on ${checksOf(e)}`,
  initiative_advantage: () => 'Advantage on Initiative rolls',
  // "your base Armor Class equals 10 plus your Dexterity and Charisma modifiers".
  unarmored_defense(e) {
    const ability = abilityName(e.ability)
    if (!ability) return null
    const shield = /** @type {{ shield?: unknown }} */ (e).shield === false ? ' or Shield' : ''
    return `AC 10 + Dexterity + ${ability} with no armor${shield}`
  },
  ability_check_disadvantage: e => `Disadvantage on ${checksOf(e)}`,
  // MYDND-345. What armour asks of its wearer, eased.
  armor_dex_cap: e => (typeof e.amount === 'number' ? `Up to +${e.amount} Dexterity to AC in Medium armor` : null),
  ignore_armor_stealth: () => 'No Disadvantage on Stealth checks from armor',
  ignore_armor_strength: () => 'No Speed penalty from the Strength armor requires',

  saving_throw_proficiency: e => {
    // Resilient in the catalog, before anyone has picked (MYDND-397).
    if (e.ability === 'feat_choice') return 'Proficiency with saves of the chosen ability'
    const ability = abilityName(e.ability)
    return ability ? `Proficiency with ${ability} saves` : null
  },
  skill_proficiency: e => (e.skill ? `Proficiency in ${titled(e.skill)}` : null),
  expertise: e => (e.skill ? `Expertise in ${titled(e.skill)}` : null),
  tool_proficiency: e => (e.tool ? `Proficiency with ${toolName(e.tool)}` : null),
  // MYDND-332: "Knows Druidic".
  language_proficiency: e => {
    const language = /** @type {{ language?: unknown }} */ (e).language
    return typeof language === 'string' && language.trim() ? `Knows ${language.trim()}` : null
  },
  half_proficiency_skills: () => 'Half your Proficiency Bonus on ability checks you are not proficient in',

  // "Proficiency with Martial weapons", "Proficiency with Ranged Martial
  // weapons" — the envelope's `weapon` predicate narrows the grant rather than
  // the vocabulary growing a compound entry for every combination.
  weapon_proficiency(e) {
    // One weapon of any tier, by name (MYDND-243): "Proficiency with Longsword".
    if (!e.category && e.weapon?.name) return `Proficiency with ${e.weapon.name}`
    if (!WEAPON_PROFICIENCY_CATEGORIES.includes(e.category ?? '')) return null
    // Improvised weapons are not a tier the way the other three are, so they
    // read as a noun and take no "weapons" suffix of their own.
    if (e.category === 'improvised') return 'Proficiency with improvised weapons'
    const narrowed = e.weapon?.category === 'ranged'
      ? 'Ranged '
      : e.weapon?.category === 'melee' ? 'Melee ' : ''
    // A property predicate has to be spoken too (VAULT-102). The Shinobi is
    // granted Thrown and Finesse weapons and the Disciple of Alacrity Martial
    // Thrown ones; without this the strip printed a flat "Proficiency with
    // Martial weapons", which is a wider claim than the feature makes.
    const scoped = e.weapon?.property
      ? ` that have the ${capitalize(e.weapon.property)} property`
      : ''
    return `Proficiency with ${narrowed}${capitalize(e.category)} weapons${scoped}`
  },
  // "Training with Light armor", "Training with Shields". Shields are counted
  // objects and the books pluralise them; the other three are mass nouns.
  armor_training(e) {
    if (!ARMOR_TRAINING_CATEGORIES.includes(e.category ?? '')) return null
    if (e.category === 'shield') return 'Training with Shields'
    return `Training with ${capitalize(e.category)} armor`
  },

  // "Bludgeoning, Piercing and Slashing damage from attacks reduced by 4 in Heavy armor".
  damage_reduction(e, ctx) {
    const amount = e.amount == null ? null : amountText(e.amount, ctx)
    if (amount === null) return null
    const types = andList((e.damageTypes ?? []).map(titled))
    const damage = types ? `${types} damage` : 'Damage'
    const worn = e.requires === 'heavy_armor' ? ' in Heavy armor' : ''
    return `${damage}${e.from === 'attack' ? ' from attacks' : ''} reduced by ${amount}${worn}`
  },
  resistance: e => (e.value ? `Resistance to ${words(e.value)} damage` : null),
  immunity: e => (e.value ? `Immunity to ${words(e.value)} damage` : null),
  vulnerability: e => (e.value ? `Vulnerability to ${words(e.value)} damage` : null),
  condition_immunity: e => (e.value ? `Immunity to the ${titled(e.value)} condition` : null),

  speed(e, ctx) {
    const worn = e.requires === 'no_medium_or_heavy_armor' ? ' out of Medium or Heavy armor' : ''
    // "a Climb Speed equal to your Speed" — Roving, Second-Story Work (MYDND-265).
    if (/** @type {{ equalsWalk?: unknown }} */ (e).equalsWalk && e.mode && e.mode !== 'walk') {
      return `${titled(e.mode)} Speed equal to your Speed${worn}`
    }
    const amount = amountText(e.amount ?? 0, ctx)
    if (amount === null) return null
    const mode = e.mode && e.mode !== 'walk' ? `${titled(e.mode)} Speed` : 'Speed'
    // `add` is the whole meaning of "your Speed increases by 10 feet"; without
    // it the effect sets a floor instead.
    return e.add ? `${mode} +${amount} feet${worn}` : `${mode} ${amount} feet${worn}`
  },
  // `extends` (MYDND-286) is the second clause of "You gain Darkvision with a
  // range of 60 feet. If you already have Darkvision, its range increases by 60
  // feet": `range` is what a character without the sense gets, `extends` what
  // is added to a range they already have. Only `sense` reads it, and
  // `vaultSenses` is where it is applied.
  sense(e) {
    if (!e.sense) return null
    const base = e.range ? `${titled(e.sense)} ${String(e.range)} feet` : titled(e.sense)
    const more = Number(e.extends)
    return Number.isFinite(more) && more > 0 ? `${base} (+${more} feet if you already have it)` : base
  },
  crit_range(e) {
    const range = Number(e.range ?? e.amount)
    return Number.isFinite(range) ? `Critical hit on ${range}–20` : null
  },
  unarmed_strike_die(e) {
    if (!e.die) return null
    const empty = e.dieIfEmptyHanded ? ` (1d${e.dieIfEmptyHanded} empty-handed)` : ''
    return `Unarmed Strike deals 1d${e.die}${empty}`
  },
  bonus_cantrips(e, ctx) {
    const amount = amountText(e.amount ?? 1, ctx) ?? '1'
    return `${amount} extra cantrip${amount === '1' ? '' : 's'}`
  },
  spell_list_access(e) {
    const classes = (e.classes ?? []).filter(Boolean)
    return classes.length > 0 ? `Access to the ${classes.join(', ')} spell list` : null
  },
  spell_grant(e) {
    if (!e.spell) return null
    if (e.mode === 'cantrip') return `${e.spell} as a cantrip`
    if (e.mode === 'free_cast') return `${e.spell}, once without a spell slot`
    if (e.mode === 'spellbook') return `${e.spell}, in the spellbook`
    return `${e.spell}, always prepared`
  },
  granted_action(e) {
    if (!e.name) return null
    const kind = ACTION_KINDS.includes(e.action ?? '') ? titled(e.action) : 'Action'
    return `${kind}: ${e.name}`
  },
  feature_resource(e, ctx) {
    const uses = amountText(e.uses ?? e.amount ?? 0, ctx)
    if (uses === null) return null
    const name = e.name ? `${e.name}: ` : ''
    // `resets`, the spelling every pool and `shortRestPlan` read — VAULT-177.
    const reset = e.resets === 'short_rest'
      ? ' per short rest'
      : e.resets === 'long_rest' ? ' per long rest' : ''
    return `${name}${uses} use${uses === '1' ? '' : 's'}${reset}`
  },
  feat_save_dc(e, ctx) {
    const ability = abilityName(e.ability)
    const dc = amountText(e.amount, ctx)
    if (dc !== null && /^\d+$/.test(dc)) return `Save DC ${dc}`
    return ability
      ? `Save DC 8 + your Proficiency Bonus + your ${ability} modifier`
      : 'Save DC 8 + your Proficiency Bonus + your ability modifier'
  },
  attunement_limit: e => (typeof e.amount === 'number' ? `Attune to up to ${e.amount} magic items` : null),
  rest_recovery(e) {
    const rest = e.rest === 'short_rest' ? 'Short Rest' : e.rest === 'long_rest' ? 'Long Rest' : null
    if (!rest) return null
    if (e.recovers === 'heroic_inspiration') return `Heroic Inspiration after a ${rest}`
    if (e.recovers !== 'exhaustion') return null
    return `Exhaustion down by ${typeof e.amount === 'number' ? e.amount : 1} after a ${rest}`
  },
  dice_intervention(e) {
    // A d20 feature names its die, not a damage type (MYDND-405).
    if (e.sides === 20) {
      if (e.mode === 'floor' && typeof e.to === 'number') return `Treat a d20 of ${e.to - 1} or lower as ${e.to}`
      if (e.mode === 'reroll') return e.on?.length ? `Reroll a ${e.on.join(' or ')} on the d20` : 'Reroll the d20'
    }
    // A `damageType` reads as an adjective on the dice rather than a trailing
    // "with …" clause, because that is what it narrows: Piercer's "an attack
    // that deals Piercing damage" is about the die, not about the weapon.
    const dt = e.damageType ? `${words(e.damageType)} ` : ''
    if (e.mode === 'floor') {
      const on = (e.on ?? []).join(' or ')
      // The floor's phrasing names faces, not dice, so its qualifier trails.
      const only = dt ? ` on ${dt}damage` : ''
      return e.to && on ? `Treat a ${on} as ${e.to}${only}` : 'Treat a low die as higher'
    }
    if (e.mode === 'reroll') return `Reroll a ${dt}damage die`
    if (e.mode === 'twice') return `Roll the ${dt}damage twice and keep either`
    return null
  },
}

/**
 * @param {Effect} e
 * @param {AmountContext} ctx
 * @param {string} what
 * @returns {string | null}
 */
function bonusTo(e, ctx, what) {
  const amount = signedAmountText(e.amount ?? 0, ctx)
  if (amount === null || !what) return null
  return `${amount} to ${what}${weaponQualifier(e.weapon)}`
}

/**
 * @param {Effect} e
 * @param {string} word
 * @returns {string}
 */
function advantageOn(e, word) {
  // A `condition` qualifier narrows the save rather than making a new type —
  // "Advantage on saves against being Frightened".
  if (e.condition) return `${word} on saves against being ${titled(e.condition)}`
  const ability = abilityName(e.ability)
  return ability ? `${word} on ${ability} saves` : `${word} on saving throws`
}

/**
 * An effect in plain language — `+1 Strength or Dexterity`, `Advantage on
 * Strength saves`. VAULT-86's drawer and catalog are the first readers.
 *
 * **It never returns null for a real effect.** A modelled benefit that rendered
 * nothing would be indistinguishable from an unmodelled one, which is the exact
 * distinction the whole surface exists to draw — so a type this function has no
 * phrasing for, or one whose payload is incomplete, falls back to its type name
 * spelled out (`Feat save dc`). Ugly is recoverable; invisible is not.
 *
 * `ctx` is `resolveAmount`'s, and is optional: with no character an amount names
 * itself ("your Proficiency Bonus") rather than vanishing.
 *
 * @param {unknown} raw the effect
 * @param {AmountContext} [ctx] see `resolveAmount`
 * @returns {string|null} null only when `effect` is not an effect at all
 */
export function describeEffect(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return null
  const effect = /** @type {Effect} */ (raw)
  if (!effect.type) return null
  const describe = DESCRIBERS[effect.type]
  const text = describe ? describe(effect, ctx) : null
  return text ?? capitalize(words(effect.type))
}
