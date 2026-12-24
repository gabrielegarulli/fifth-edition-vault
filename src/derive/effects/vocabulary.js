// @ts-check
// The effect vocabulary and proficiency normalisers — VAULT-82 / VAULT-92.
//
// Defines the closed `EFFECT_TYPES` enum, sub-vocabularies (`RESET_KINDS`,
// `ACTION_KINDS`, `SPELL_GRANT_MODES`, `DICE_INTERVENTION_MODES`, `SPEED_MODES`,
// `WEAPON_PROFICIENCY_CATEGORIES`, `ARMOR_TRAINING_CATEGORIES`,
// `ARMOR_PENALTY_ABILITIES`), core JSDoc typedefs, and catalog-string
// proficiency normalisers. Re-exported by `../effects.js`.

/**
 * The `amount` grammar (Ruling 7): a literal number, or one of a closed set of
 * tagged objects. Authored, so anything else may arrive and is refused.
 *
 * @typedef {{ kind?: string, times?: unknown, ability?: string, min?: number, max?: number, class?: string, notation?: string, of?: readonly unknown[] }} AmountObject
 * @typedef {number | AmountObject | null | undefined} Amount
 */
/**
 * What an amount resolves against. Every key is optional: with no character,
 * an amount names itself instead.
 *
 * @typedef {{
 *   pb?: number,
 *   abilityMods?: Readonly<Record<string, number | null | undefined>>,
 *   classLevels?: Readonly<Record<string, number | null | undefined>>,
 *   featChoiceAbility?: string | null,
 *   attackAbility?: string | null,
 * }} AmountContext
 */
/**
 * The envelope's `weapon` predicate: the keys `weaponMatches` walks.
 *
 * `name` is one weapon by name, for a grant of a single weapon of any tier — a
 * species' "proficiency with one weapon of your choice" (MYDND-243).
 *
 * @typedef {{ category?: string, property?: string, grip?: string, sole?: boolean, ability?: string, offHand?: boolean, name?: string }} WeaponPredicate
 */
/**
 * One effect: a `type`, its payload, and the envelope. One shape for the whole
 * vocabulary rather than a union per type, because the consumers read it by
 * field. Every field is optional, typed as the describers below and the
 * consumers read it, and a field no type here names is still allowed through.
 *
 * @typedef {{
 *   type?: string,
 *   amount?: Amount,
 *   ability?: string | null,
 *   options?: readonly string[] | null,
 *   max?: number | null,
 *   score?: unknown,
 *   skill?: string | null,
 *   tool?: string | null,
 *   category?: string | null,
 *   value?: string | null,
 *   mode?: string | null,
 *   add?: boolean | null,
 *   sense?: string | null,
 *   range?: number | string | null,
 *   extends?: number | string | null,
 *   die?: number | null,
 *   dieIfEmptyHanded?: number | null,
 *   classes?: readonly (string | null | undefined)[] | null,
 *   spell?: string | null,
 *   spellId?: string | null,
 *   name?: string | null,
 *   action?: string | null,
 *   uses?: Amount,
 *   resets?: string | null,
 *   damageType?: string | null,
 *   damageTypes?: readonly string[] | null,
 *   from?: string | null,
 *   on?: readonly (number | string)[] | null,
 *   to?: number | null,
 *   condition?: string | null,
 *   weapon?: WeaponPredicate | null,
 *   requires?: string | null,
 *   activation?: string | null,
 *   active_only?: boolean | null,
 *   duration?: string | null,
 *   trigger?: string | null,
 *   source?: string | null,
 *   sourceFeatureId?: string | null,
 *   sourceKind?: string | null,
 *   benefitKey?: string | null,
 *   copyKey?: string | null,
 *   [field: string]: unknown,
 * }} Effect
 */
/**
 * An effect's envelope, as `readEnvelope` reads it.
 *
 * @typedef {{
 *   activation: string,
 *   duration: string | null,
 *   trigger: string | null,
 *   weapon: WeaponPredicate | null,
 *   requires: string | null,
 *   source: string | null,
 *   sourceFeatureId: string | null,
 *   sourceKind: string | null,
 *   benefitKey: string | null,
 * }} Envelope
 */
/** @typedef {{ category: string, weapon?: WeaponPredicate }} ProficiencyGrant */

// ---------------------------------------------------------------------------
// The closed type enum
// ---------------------------------------------------------------------------

// VAULT-82's original eighteen — the vocabulary this module opened with, before
// the twelve rulings added to it. Named for where they came from rather than for
// being consumed: they were called `CONSUMED_TYPES` until VAULT-99, which implied
// the groups below it were not, and by then that was false in two of the three.
const FOUNDATION_TYPES = [
  'ability_score_bonus',
  'ac_bonus',
  'attack_roll_bonus',
  'bonus_cantrips',
  'condition_immunity',
  'damage_roll_bonus',
  'half_proficiency_skills',
  'hp_bonus_per_level',
  'immunity',
  'resistance',
  'saving_throw_advantage',
  'saving_throw_proficiency',
  'sense',
  'skill_proficiency',
  'speed',
  'spell_list_access',
  'unarmed_strike_die',
  'vulnerability',
]

// The roll- and score-modifier types VAULT-66 names. VAULT-82 added them to the
// enum and wired their consumers in the same ticket, so they never sat in here
// with nothing reading them — the state `sense` sat in for months.
const BONUS_TYPES = [
  'ability_check_advantage',
  'ability_check_bonus',
  'ability_check_disadvantage',
  'attack_roll_advantage',
  'attack_roll_disadvantage',
  'expertise',
  'hp_bonus',
  // MYDND-265: Feral Instinct and Remarkable Athlete. Not `ability_check_advantage`
  // on Dexterity, which would hand Advantage to every Dex check and save-free
  // Stealth roll as well; Initiative is the one roll these name.
  'initiative_advantage',
  'initiative_bonus',
  'passive_bonus',
  'saving_throw_bonus',
  'saving_throw_disadvantage',
  'skill_bonus',
]

// The eight new types from the twelve rulings (docs/design/feat-mechanics.md).
// Six shipped with no consumer at all — deliberately, because the enum is what
// unblocks authoring — and VAULT-84 and VAULT-85 have since landed the UI that
// reads them. The audit script has the current count.
const RULED_TYPES = [
  'ability_score_choice', // Ruling 9  — replaces free-text `data.ability`
  'crit_range',           // Ruling 8  — sheet-level, minimum across sources
  'dice_intervention',    // Ruling 12 — mode: floor | reroll | twice
  'feat_save_dc',         // Ruling 3  — a displayed number; the rest is prose
  'feature_resource',     // Ruling 1  — spread into classResourcePools
  'granted_action',       // Ruling 4  — labelling only
  'spell_grant',          // Ruling 2  — mode: prepared | cantrip | free_cast; `spellbook` is baked, never authored (VAULT-264)
  'tool_proficiency',     // Ruling 5  — `tool` is a slug of `TOOLS` (tools.js, VAULT-176)
]

// Ruling 5's amendment — VAULT-92. Ruled prose on 2026-08-21 on the grounds that
// nothing would read them, and reversed on 2026-08-25 because `weaponActions.js`
// does not read the answer, it *assumes* one: `abilityMod + pb + …` treats every
// character as proficient with every weapon they hold.
//
// **Possession only.** These say what a character is trained in; nothing yet
// changes because of it. That is not the `sense`-shaped wait for a consumer —
// the consumer exists and is wrong, and it stays wrong on purpose until the class
// baseline can carry it. Eleven of 28 classes have an *empty*
// `startingProficiencies`, which is unimported rather than unproficient, so
// gating `+PB` today would take it off characters for a data-entry reason.
const PROFICIENCY_TYPES = [
  'armor_training',      // light | medium | heavy | shield
  // MYDND-332: `language` is a name, "Druidic". Possession only, as the two
  // beside it: the bake moves each into the sheet's languages (languages.js).
  'language_proficiency',
  'weapon_proficiency',  // simple | martial | advanced | improvised
]

// VAULT-161. The last of CONTEXT.md's three documented-but-absent `weapon_*`
// types, and the only one that belongs in *this* enum rather than beside the
// other two in `ITEM_EFFECT_TYPES`.
//
// The line VAULT-7 drew is what decides it. An item effect is scoped by the item
// it is written on, so it takes no predicate; every member of this enum is
// granted to a **character** and may carry a `weapon` predicate narrowing which
// weapons it reaches. Pact of the Blade is granted to the warlock, not written on
// the sword — a different sword next week is still covered, and the bonded one is
// picked out by the predicate. So it is one of these.
//
// `weapon_attack_bonus` and `weapon_damage_bonus` stay out, and a feat authoring
// either is still an error `audit_feat_benefits.mjs` exits 1 on. That is not an
// oversight this ticket forgot to tidy; it is the same distinction, holding.
const OVERRIDE_TYPES = [
  'weapon_attack_ability_override', // Ruling-free: the books all say "you can use"
]

// VAULT-195. The two spell-bonus types VAULT-150 specified for the Wands of the
// War Mage and could not write, because neither existed in either enum.
//
// They are in `ITEM_EFFECT_TYPES` as well, and `ac_bonus`'s reasoning is what
// puts them in both. The items that grant them say "**While holding** this
// wand", which is `loadout_slot: main_hand` plus attunement — exactly the
// question `itemBenefitsApply` already answers — so they reach the sheet down
// the ordinary `allEffects` road and need no third home. What the second list
// buys is the *authoring* half: `itemEffectProblems` validates against it, so
// without the entry there the builder would refuse the payload the sheet reads.
//
// `spell_save_dc_bonus` may carry a `classes: []` predicate and
// `spell_attack_bonus` may not, which is not an oversight. It is the shape of
// the Rod of the Pact Keeper: "a +N bonus to spell attack rolls **and to the
// saving throw DCs of your Warlock spells**" — one item, two differently-scoped
// halves. An unscoped attack bonus is every printed case of it.
//
// Both were wired into `spellcasting.js` in this ticket rather than landed
// bare, for the reason `BONUS_TYPES` above records.
const SPELLCASTING_TYPES = [
  'spell_attack_bonus',
  'spell_save_dc_bonus',
]

// VAULT-258. Ruling 14 in `docs/design/feat-mechanics.md`. "Your Intelligence
// score is 19 while you wear this headband" cannot be said with
// `ability_score_bonus`, because no fixed bonus lands every character on 19,
// and it is a **floor**, not an override: "it has no effect on you if your
// Intelligence is 19 or higher without it". So it is a type of its own, carrying
// `score` rather than `amount`. An amount is a bonus the grammar may resolve,
// and a score is a number the sheet compares against.
//
// It is in `ITEM_EFFECT_TYPES` too, on `ac_bonus`'s reasoning: the item's rule is
// already a statement about the character. Every printed case is an item (the
// Headband of Intellect, the Amulet of Health, the Gauntlets of Ogre Power, the
// giant-strength belts), and nothing stops a feature from authoring one.
const SCORE_TYPES = [
  'ability_score_set',
]

// MYDND-265. Draconic Resilience: "While you aren't wearing armor, your base
// Armor Class equals 10 plus your Dexterity and Charisma modifiers." Not an
// `ac_bonus`, because it is a *base*, chosen against the Barbarian's and the
// Monk's rather than added to them — `vaultAc` takes the best one. `ability` is
// the modifier beside Dexterity; `shield: false` says a Shield switches it off,
// as the Monk's does. The two class ones stay in code, read off the class level.
const AC_BASE_TYPES = [
  'unarmored_defense',
]

// MYDND-345. What armour asks of its wearer, eased: three rules the books state
// about armour in general and no type could say.
//
// `armor_dex_cap` is the most Dexterity adds to AC in **Medium** armour, the only
// category with a cap ("you can add 3, rather than 2"). `vaultAc` takes the
// highest, so it never lowers the ordinary 2. The other two switch off the two
// penalties armour brings: Disadvantage on Stealth, and 10 feet of Speed for
// falling short of its Strength requirement.
const ARMOR_RULE_TYPES = [
  'armor_dex_cap',
  'ignore_armor_stealth',
  'ignore_armor_strength',
]

// MYDND-405. What finishing a rest gives beyond what every rest gives: Human's
// Resourceful (Heroic Inspiration on a Long Rest) and Ranger's Tireless (one
// Exhaustion level on a Short Rest). `rest` is a `RESET_KINDS`, `recovers` is
// `heroic_inspiration` or `exhaustion`, and `amount` counts levels of Exhaustion,
// 1 when it names none. A counted pool coming back is still `feature_resource`'s `resets`.
const REST_TYPES = [
  'rest_recovery',
]

// MYDND-407. "You can now attune to up to four magic items at once": the
// Artificer's three features and the Thief's Use Magic Device. `amount` is the
// whole limit rather than an addition, as the features word it, so the highest
// wins and a second one never stacks. `attunementLimit` reads it.
const ATTUNEMENT_TYPES = [
  'attunement_limit',
]

// MYDND-438. Damage of the named types, less an amount: "any Bludgeoning,
// Piercing, and Slashing damage dealt to you by that attack is reduced by your
// Proficiency Bonus". Not a `resistance`, which halves and is met after it.
//
// `damageTypes` are the types it counts, together, and none named is every type;
// `from: 'attack'` keeps it to an attack's hit, so an area spell passes it by;
// `requires: 'heavy_armor'` asks what is worn. An unknown `from` or `requires`
// never applies. It is standing and the character's own: a Reaction that spares
// somebody else rolls a die at the table, and is prose. `damageReductions` reads it.
const DAMAGE_TAKEN_TYPES = [
  'damage_reduction',
]

// MYDND-438. "You have Advantage on the attack rolls of Sorcerer spells you
// cast." A type of its own beside `attack_roll_advantage`, as `spell_attack_bonus`
// is beside `attack_roll_bonus`: a qualifier there would be ignored by a version
// that does not know it, and hand Advantage to every weapon swing. `classes`
// narrows it as it narrows `spell_save_dc_bonus`; none named is every spell attack.
const SPELL_ATTACK_MODE_TYPES = [
  'spell_attack_advantage',
]

/**
 * Every effect type the app understands. Closed: an effect whose type is not in
 * here is not a thing the app does, and `isKnownEffectType` says so rather than
 * the effect being silently skipped by every consumer in turn.
 *
 * Pinned by a test, so widening it is a deliberate edit with a ruling behind it.
 */
/** @type {readonly string[]} */
export const EFFECT_TYPES = Object.freeze(
  [
    ...FOUNDATION_TYPES, ...BONUS_TYPES, ...RULED_TYPES,
    ...PROFICIENCY_TYPES, ...OVERRIDE_TYPES, ...SPELLCASTING_TYPES,
    ...SCORE_TYPES, ...AC_BASE_TYPES, ...ARMOR_RULE_TYPES, ...REST_TYPES, ...ATTUNEMENT_TYPES,
    ...DAMAGE_TAKEN_TYPES, ...SPELL_ATTACK_MODE_TYPES,
  ].sort(),
)

const EFFECT_TYPE_SET = new Set(EFFECT_TYPES)

/**
 * @param {unknown} type
 * @returns {type is string}
 */
export function isKnownEffectType(type) {
  return typeof type === 'string' && EFFECT_TYPE_SET.has(type)
}

// ---------------------------------------------------------------------------
// The closed sub-vocabularies
// ---------------------------------------------------------------------------

// Ruling 1: closed at two. Every recharge in the catalog is one of these — no
// `dawn`, no `encounter`.
/** @type {readonly string[]} */
export const RESET_KINDS = Object.freeze(['short_rest', 'long_rest'])

// Ruling 4: the action economy, labelling only. The app prints "Bonus Action";
// it never tracks whether you have spent yours, because that is simulating play.
/** @type {readonly string[]} */
export const ACTION_KINDS = Object.freeze([
  'action', 'bonus_action', 'reaction', 'magic_action', 'free',
])

// Ruling 2. The modes an author may pick. `spellbook` is left out on purpose:
// only `additionalSpellEffects` writes it, for a Savant's free book spells, and
// only a sheet that has a spellbook can show it (VAULT-264).
/** @type {readonly string[]} */
export const SPELL_GRANT_MODES = Object.freeze(['prepared', 'cantrip', 'free_cast'])

// Ruling 12, and closed at three on purpose. An intervention *rewrites a die
// face on the roll being made*. Adding a roll, or changing advantage state, is a
// granted Reaction under Ruling 4 — `applyKeep` already owns advantage, and a
// second path to it would let two mechanisms disagree about one roll.
/** @type {readonly string[]} */
export const DICE_INTERVENTION_MODES = Object.freeze(['floor', 'reroll', 'twice'])

// The movement modes a `speed` effect may name. `vaultDerive.js` accepted these
// and then discarded everything that was not `walk` — see `vaultSpeeds`.
/** @type {readonly string[]} */
export const SPEED_MODES = Object.freeze(['walk', 'fly', 'swim', 'climb', 'burrow'])

// Ruling 5 as amended. Named after the books rather than after each other: the
// 2024 PHB heads these rows "Weapon Proficiency" and "Armor Training", so a
// reader comparing a class table to a feat row sees one word for one idea.
//
// `improvised` is a category in the same sense the others are — Tavern Brawler
// grants it, and it is exactly as flat a grant as Martial.
/** @type {readonly string[]} */
export const WEAPON_PROFICIENCY_CATEGORIES = Object.freeze([
  'simple', 'martial', 'advanced', 'improvised',
])

// `shield` singular, matching `content_item.item_type === 'Shield'`. The class
// catalog spells it both ways and `normaliseArmorTraining` is what settles that.
/** @type {readonly string[]} */
export const ARMOR_TRAINING_CATEGORIES = Object.freeze([
  'light', 'medium', 'heavy', 'shield',
])

// The abilities the unproficient-armour penalty touches — VAULT-154. PHB 2014
// p. 144 / XPHB 2024 p. 212: "Disadvantage on any ability check, saving throw,
// or attack roll that involves Strength or Dexterity". A pair rather than a
// blanket, which is exactly what keeps Constitution saves and spell attacks out
// of it. Lives here because `vaultDerive.js` and `weaponActions.js` both answer
// the question and must not hold two copies of the list.
/** @type {readonly string[]} */
export const ARMOR_PENALTY_ABILITIES = Object.freeze(['str', 'dex'])

// ---------------------------------------------------------------------------
// Normalising a catalog string into those vocabularies — VAULT-92
// ---------------------------------------------------------------------------
//
// `content_class.data.startingProficiencies` is 5e.tools prose and is in six
// dialects at once: bare (`'simple'`), suffixed (`'simple weapons'`), a prose
// predicate (`'martial weapons that have the Light property'`), an unrendered ref
// tag (`'{@filter Martial Ranged weapons|…}'`), individual weapon names
// (`'chakrams'`), and empty. Until VAULT-92 the only readers were
// `classArmorProfs` / `classWeaponProfs`, which `capitalize()` it for display —
// so the disagreement was invisible, because prose renders fine either way.
//
// **Anything these cannot place is returned, never dropped.** A grant the app
// silently forgets is worse than one it admits it cannot read: the first shows a
// character as unproficient with a weapon their class gave them, and nothing on
// screen says why.

/**
 * @param {unknown} text
 * @returns {string}
 */
function cleaned(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : ''
}

/**
 * One class-catalog weapon string as a `weapon_proficiency` payload.
 *
 * Resolves a tier, optionally narrowed by the envelope's `weapon` predicate:
 * `'martial ranged weapons'` and `'martial weapons that have the Light property'`
 * are both real catalog entries and both a tier plus a filter, not new tiers.
 *
 * **A disjunction is unresolvable on purpose.** The Rogue's `'martial weapons
 * that have the Finesse or Light property'` is an OR and the predicate is an AND
 * — `weaponMatches` walks its keys and every one must hold. Returning
 * `{ property: 'finesse' }` would quietly halve the Rogue's weapon list, so the
 * string comes back whole and a human reads it.
 *
 * @param {unknown} text
 * @returns {ProficiencyGrant | null} null when unplaceable
 */
export function normaliseWeaponProficiency(text) {
  const s = cleaned(text).replace(/\s+weapons?$/, '')
  if (!s) return null

  // 'martial ranged' / 'ranged martial' — the tier and the reach, either order.
  const tiers = WEAPON_PROFICIENCY_CATEGORIES.join('|')
  const paired = s.match(new RegExp(`^(?:(${tiers}) (ranged|melee)|(ranged|melee) (${tiers}))$`))
  if (paired) {
    const category = paired[1] ?? paired[4]
    const reach = paired[2] ?? paired[3]
    return { category, weapon: { category: reach } }
  }

  if (WEAPON_PROFICIENCY_CATEGORIES.includes(s)) return { category: s }

  // 'martial weapons that have the Light property' — one property only. The
  // suffix strip above cannot have run here: this string ends in 'property', so
  // its 'weapons' is mid-clause and the pattern has to allow for it.
  const scoped = s.match(
    new RegExp(`^(${tiers})(?: weapons?)? that (?:have|has) the ([a-z-]+) property$`),
  )
  if (scoped) return { category: scoped[1], weapon: { property: scoped[2] } }

  return null
}

/**
 * One class-catalog armour string as an `armor_training` payload.
 *
 * `'light armor'`, `'light armour'` and `'light'` are the same grant; `'shields'`
 * and `'shield'` are the same grant. That is the whole dialect problem on this
 * side, and it is why the armour half needs no predicate.
 *
 * @param {unknown} text
 * @returns {{category: string}|null} null when unplaceable
 */
export function normaliseArmorTraining(text) {
  const s = cleaned(text).replace(/\s+armou?r$/, '').replace(/s$/, '')
  if (!s) return null
  return ARMOR_TRAINING_CATEGORIES.includes(s) ? { category: s } : null
}

/**
 * A whole list, split into what was placed and what was not.
 *
 * @template {object} G
 * @param {readonly unknown[] | null | undefined} list
 * @param {(text: string) => G | null} normalise
 * @returns {{granted: G[], unresolved: string[]}}
 */
export function normaliseProficiencyList(list, normalise) {
  /** @type {G[]} */
  const granted = []
  /** @type {string[]} */
  const unresolved = []
  for (const entry of list ?? []) {
    if (typeof entry !== 'string' || !entry.trim()) continue
    const placed = normalise(entry)
    if (placed) granted.push(placed)
    else unresolved.push(entry)
  }
  return { granted, unresolved }
}
