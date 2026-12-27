// @ts-check
// Vault character combat and check derivations: AC, armour state and penalties,
// initiative, speeds, saving throws, skills, ability checks, attack rolls,
// critical hit range, and passive scores. Re-exported by name from
// `../vaultDerive.js`.

import { ARMOR_PENALTY_ABILITIES, resolveAmount, sumAmounts } from '../effects.js'
import {
  VAULT_ABILITY_FULL,
  VAULT_ABILITY_KEYS,
  VAULT_SKILLS,
  advantageState,
  amountContext,
  data,
  effectsOfType,
  groupSources,
  modMap,
  vaultAbilityScores,
  vaultClassLevel,
  vaultPb,
} from './core.js'

/** @typedef {import('./core.js').Effect} Effect */
/** @typedef {import('./core.js').InventoryRow} InventoryRow */
/** @typedef {import('./core.js').VaultChar} VaultChar */

const ARMOR_TYPES = new Set(['Light Armor', 'Medium Armor', 'Heavy Armor'])

/**
 * The base AC with no armour on — the best of every Unarmored Defense the
 * character has (MYDND-265).
 *
 * Each formula is 10 + Dex + one more modifier, and **a character with two takes
 * the better one, never both**: the Barbarian's and the Monk's each say "you
 * can't" combine it with another way of calculating AC. Before this the first
 * class in the list won, so a Monk with a Barbarian level used Con even when Wis
 * was higher.
 *
 * The Monk's is "while you aren't wearing armor **or wielding a Shield**", and
 * was granted with one in hand; the Barbarian's allows a Shield. A subclass's
 * comes from an `unarmored_defense` effect — Draconic Resilience's
 * `{ ability: 'cha' }` — whose `shield: false` says a Shield turns it off.
 *
 * @param {VaultChar} char
 * @param {readonly { key: string, mod: number }[]} scores
 * @param {readonly Effect[]} effects
 * @param {boolean} hasShield
 * @returns {number}
 */
function unarmoredBase(char, scores, effects, hasShield) {
  /** @param {string} key */
  const mod = key => scores.find(a => a.key === key)?.mod ?? 0
  const dexMod = mod('dex')
  const classes = (data(char).classes ?? []).map(c => c.name)
  const extras = [0]
  if (classes.includes('Barbarian')) extras.push(mod('con'))
  if (classes.includes('Monk') && !hasShield) extras.push(mod('wis'))
  for (const e of effectsOfType(effects, 'unarmored_defense')) {
    if (typeof e.ability !== 'string' || !VAULT_ABILITY_KEYS.includes(e.ability)) continue
    if (hasShield && /** @type {{ shield?: unknown }} */ (e).shield === false) continue
    extras.push(mod(e.ability))
  }
  return 10 + dexMod + Math.max(...extras)
}

/**
 * The armour class an item's `data` states, if it states one.
 *
 * @param {InventoryRow | null | undefined} row
 * @returns {number | null | undefined}
 */
const statedAc = row => /** @type {{ ac?: number | null } | null | undefined} */ (row?.content_item?.data)?.ac

/**
 * Whether an `ac_bonus`'s `requires` holds for this loadout.
 *
 * @param {unknown} requires `'armor'`, `'unarmored'`, or nothing
 * @param {boolean} armor wearing Light, Medium or Heavy armour
 * @param {boolean} shield holding a Shield
 * @returns {boolean}
 */
export function acBonusApplies(requires, armor, shield) {
  if (!requires) return true
  if (requires === 'armor') return armor
  if (requires === 'unarmored') return !armor && !shield
  return false
}

/**
 * The most Dexterity adds to AC in Medium armour (MYDND-345): 2, or the highest
 * an `armor_dex_cap` effect states. Never below 2, so a mistyped one costs nothing.
 *
 * @param {readonly Effect[]} effects
 * @returns {number}
 */
function mediumDexCap(effects) {
  return effectsOfType(effects, 'armor_dex_cap')
    .map(e => e.amount)
    .filter(/** @returns {n is number} */ n => typeof n === 'number' && Number.isFinite(n))
    .reduce((best, n) => Math.max(best, n), 2)
}

/**
 * `shieldTrained: false` is a Shield held without training, which gives none of
 * its own AC (MYDND-403, 2024). It is still held, so an Unarmored Defense that
 * forbids one stays off, and a magic Shield's `ac_bonus` is the item's, not the
 * Shield's, so it stays on.
 *
 * @param {VaultChar} char
 * @param {readonly InventoryRow[]} [equippedItems]
 * @param {readonly Effect[]} [effects]
 * @param {{ shieldTrained?: boolean }} [training]
 * @returns {number}
 */
export function vaultAc(char, equippedItems = [], effects = [], { shieldTrained = true } = {}) {
  const scores = vaultAbilityScores(char, effects)
  const dexMod = scores.find(a => a.key === 'dex')?.mod ?? 0

  const equippedArmor = equippedItems.find(r => ARMOR_TYPES.has(r.content_item?.item_type ?? ''))
  const equippedShield = equippedItems.find(r => r.content_item?.item_type === 'Shield')
  const shieldBonus = equippedShield && shieldTrained ? (statedAc(equippedShield) ?? 2) : 0

  let base
  if (equippedArmor) {
    const itemType = equippedArmor.content_item?.item_type
    const armorAc = statedAc(equippedArmor) ?? 10
    if (itemType === 'Light Armor') base = armorAc + dexMod
    else if (itemType === 'Medium Armor') base = armorAc + Math.min(dexMod, mediumDexCap(effects))
    else base = armorAc // Heavy Armor
  } else {
    base = unarmoredBase(char, scores, effects, !!equippedShield)
  }

  // `requires: 'armor'` gates a bonus on actually wearing Light, Medium or Heavy
  // armor — the Fighting Style Defense. A Shield alone does not satisfy it.
  // `requires: 'unarmored'` is the opposite, no armour and no Shield: Bracers of
  // Defense (MYDND-278).
  const acBonus = effectsOfType(effects, 'ac_bonus')
    .filter(e => acBonusApplies(e.requires, !!equippedArmor, !!equippedShield))
    .reduce((sum, e) => sum + /** @type {number} */ (e.amount ?? 0), 0)
  return base + shieldBonus + acBonus
}

/**
 * @param {readonly InventoryRow[]} [equippedItems]
 */
export function vaultArmorState(equippedItems = []) {
  const equippedArmor = equippedItems.find(r => ARMOR_TYPES.has(r.content_item?.item_type ?? ''))
  const equippedShield = equippedItems.find(r => r.content_item?.item_type === 'Shield')
  return {
    isWearingArmor: !!equippedArmor,
    // Barbarian Fast Movement and Rage both key on Heavy armor specifically,
    // where the Monk's conditions key on armor of any kind.
    isWearingHeavyArmor: equippedArmor?.content_item?.item_type === 'Heavy Armor',
    // An Aarakocra flies in Light armor and no heavier (MYDND-500).
    isWearingMediumArmor: equippedArmor?.content_item?.item_type === 'Medium Armor',
    // A Shield with no `ac` still disqualifies the Monk stance and Unarmed
    // Fighting's d8, so ask about the shield itself, not about its bonus.
    hasShield: !!equippedShield,
    shieldBonus: equippedShield ? (statedAc(equippedShield) ?? 2) : 0,
    // The armour's Strength requirement (MYDND-278): Plate's 15. `vaultSpeeds`
    // takes 10 feet off a wearer who falls short of it.
    armorStrength: equippedArmor
      ? (/** @type {{ strength?: number | null } | null | undefined} */ (equippedArmor.content_item?.data)?.strength ?? null)
      : null,
  }
}

/**
 * The armour penalty as **synthesised effects** — VAULT-154.
 *
 * Nothing on a `content_item` row can say this: the penalty is a fact about the
 * character wearing the piece, not about the piece. So it is built here, the way
 * `vaultRageDamageEffects` builds Rage's damage bonus for the same reason, and
 * then joins `allEffects` and travels the ordinary road.
 *
 * **That is the entire trick.** `vaultSaves` and `vaultAbilityChecks` have read
 * `saving_throw_disadvantage` and `ability_check_disadvantage` since VAULT-82
 * and nothing has ever authored one; `AdvantageMarker` has rendered the red `D`
 * with named sources since VAULT-101. Feeding the penalty in as effects means
 * neither function learns a new concept, both surfaces light up, and the
 * tooltip names the offending armour without a line of display code.
 *
 * Attack rolls are **not** here. `vaultAttackRolls` is sheet-wide and would
 * disadvantage a spell attack, which the rule does not touch; it also has no UI
 * consumer at all. Attacks are answered per-row in `weaponActions.js` and
 * `unarmedStrike.js`, which already know whether the swing used Strength or
 * Dexterity.
 *
 * @param {readonly { name?: string | null, category?: string | null }[] | null} [unproficient] from `unproficientArmor`
 * @returns {Effect[]}
 */
export function vaultArmorPenaltyEffects(unproficient = []) {
  if ((unproficient ?? []).length === 0) return []
  // One source string for however many offending pieces there are. Two effects
  // of the same type on the same ability would render as two identical red
  // markers, and "Plate, Leather Armor" in one tooltip is the sentence a player needs.
  const source = `Unproficient armour (${(unproficient ?? []).map(a => a.name).join(', ')})`
  return ARMOR_PENALTY_ABILITIES.flatMap(ability => [
    { type: 'ability_check_disadvantage', ability, source },
    { type: 'saving_throw_disadvantage', ability, source },
  ])
}

/**
 * Whether an effect on a check reaches this one outright: it names no other
 * ability or skill, and no prose `trigger` the sheet cannot see. `rollModes`'
 * own rule: switching an activated effect on is the player saying it holds.
 *
 * @param {Effect} effect
 * @param {string} ability `dex`, `wis`…
 * @param {string | null} [skill] a skill's slug, or null for a bare check
 * @returns {boolean}
 */
function reachesCheck(effect, ability, skill = null) {
  if (effect.ability && effect.ability.trim().slice(0, 3).toLowerCase() !== ability) return false
  if (effect.skill && effect.skill.trim().toLowerCase() !== skill) return false
  return !effect.trigger || effect.activation === 'activated'
}

/**
 * Initiative is a Dexterity check (2024), so a bonus to those, or to every
 * check (a Stone of Good Luck's), is on it as well (MYDND-403).
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {number}
 */
export function vaultInitiative(char, effects = []) {
  const scores = vaultAbilityScores(char, effects)
  const dexMod = scores.find(a => a.key === 'dex')?.mod ?? 0
  // Alert is the archetype: "add your Proficiency Bonus to Initiative", which is
  // the amount grammar's whole reason for existing — the number changes twice a
  // level and a player who copies it down gets it wrong.
  const ctx = amountContext(char, modMap(scores))
  const onDexChecks = effects.filter(e => e.type === 'ability_check_bonus' && reachesCheck(e, 'dex'))
  return dexMod + sumAmounts(effects, 'initiative_bonus', ctx) + sumAmounts(onDexChecks, 'ability_check_bonus', ctx)
}

// PHB 5.5e Unarmored Movement (Monk L2+): the Unarmored Movement column of the
// Monk Features table — +10 ft at L2, +15 at L6, +20 at L10, +25 at L14, +30 at
// L18. 0 for anyone below Monk 2.
/**
 * @param {number} [monkLevel]
 * @returns {number}
 */
export function unarmoredMovementBonus(monkLevel = 0) {
  if (monkLevel >= 18) return 30
  if (monkLevel >= 14) return 25
  if (monkLevel >= 10) return 20
  if (monkLevel >= 6) return 15
  if (monkLevel >= 2) return 10
  return 0
}

// PHB 5.5e Fast Movement (Barbarian L5+): +10 ft "while you aren't wearing
// Heavy armor". Level-gated and loadout-conditional, and the `speed` Effect can
// express neither — the same call Unarmored Movement made above.
/**
 * @param {number} [barbarianLevel]
 * @param {boolean} [isWearingHeavyArmor]
 * @returns {number}
 */
export function fastMovementBonus(barbarianLevel = 0, isWearingHeavyArmor = false) {
  return barbarianLevel >= 5 && !isWearingHeavyArmor ? 10 : 0
}

// PHB 5.5e Roving (Ranger L6+): +10 ft "while you aren't wearing Heavy armor".
// The same shape as Barbarian Fast Movement — level-gated and loadout-
// conditional — and kept as its own named helper rather than sharing one,
// because they are independent features that merely agree on the number today.
// Roving's Climb and Swim speeds are not modelled: `vaultSpeed` returns walking
// speed alone.
/**
 * @param {number} [rangerLevel]
 * @param {boolean} [isWearingHeavyArmor]
 * @returns {number}
 */
export function rovingBonus(rangerLevel = 0, isWearingHeavyArmor = false) {
  return rangerLevel >= 6 && !isWearingHeavyArmor ? 10 : 0
}

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @param {{ isWearingArmor?: boolean, hasShield?: boolean, isWearingHeavyArmor?: boolean, isWearingMediumArmor?: boolean, armorStrength?: number | null }} [loadout]
 * @returns {number}
 */
export function vaultSpeed(char, effects = [], loadout = {}) {
  return vaultSpeeds(char, effects, loadout).walk
}

/**
 * Every movement mode the character has, not just walking — VAULT-82.
 *
 * A `speed` Effect has always accepted `mode: 'fly' | 'swim' | 'climb'` and this
 * function's predecessor then **silently discarded** everything that was not
 * `walk`, so an authored flying speed simply did not exist. Nothing in the
 * catalog had hit it yet, which is why it survived: the bug was in the shape of
 * the answer, not in any character's numbers.
 *
 * `vaultSpeed` stays the walking number and stays the sheet's `speed` field,
 * because that is what `MyCharacterPage` renders and what a Wild Shape form
 * overrides. The other modes are additive information, absent when nothing
 * grants them — an empty key is different from a speed of 0.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @param {{ isWearingArmor?: boolean, hasShield?: boolean, isWearingHeavyArmor?: boolean, isWearingMediumArmor?: boolean, armorStrength?: number | null }} [loadout]
 * @returns {{walk: number} & Record<string, number>} always has `walk`
 */
export function vaultSpeeds(char, effects = [], { isWearingArmor = false, hasShield = false, isWearingHeavyArmor = false, isWearingMediumArmor = false, armorStrength = null } = {}) {
  const scores = vaultAbilityScores(char, effects)
  const ctx = amountContext(char, modMap(scores))
  /** @type {{walk: number} & Record<string, number>} */
  const speeds = { walk: data(char).speed ?? 30 }

  // `requires: 'no_medium_or_heavy_armor'` is the Aarakocra's Flight (MYDND-500).
  // One this does not know never applies, as `damage_reduction`'s does not.
  const light = !isWearingMediumArmor && !isWearingHeavyArmor
  const speedEffects = effectsOfType(effects, 'speed')
    .filter(e => !e.requires || (e.requires === 'no_medium_or_heavy_armor' && light))
  for (const e of speedEffects) {
    if (/** @type {{ equalsWalk?: unknown }} */ (e).equalsWalk) continue
    const mode = e.mode ?? 'walk'
    const amount = resolveAmount(e.amount ?? 0, ctx)
    if (amount === null) continue
    // `add` raises what is already there; without it the effect *sets* a floor,
    // which is how "your walking speed is 35" and "your speed increases by 10"
    // differ. A mode nobody has yet starts from the amount itself rather than
    // from the walking speed — a fly speed is not a walking speed plus 10.
    if (e.add) speeds[mode] = (speeds[mode] ?? 0) + amount
    else speeds[mode] = Math.max(speeds[mode] ?? 0, amount)
  }

  // Unarmored Movement scales with Monk level and is gated on "while you aren't
  // wearing armor or wielding a Shield", and the `speed` Effect can express
  // neither — so it is read off the class level here, the same call Martial Arts
  // made in `unarmedStrike.js`.
  if (!isWearingArmor && !hasShield) {
    speeds.walk += unarmoredMovementBonus(vaultClassLevel(char, 'Monk'))
  }
  speeds.walk += fastMovementBonus(vaultClassLevel(char, 'Barbarian'), isWearingHeavyArmor)
  // "If you wear armor with a Strength requirement you don't meet, your Speed
  // is reduced by 10 feet" (MYDND-278). The armour's note states the number, and
  // `ignore_armor_strength` waives it (MYDND-345).
  const str = scores.find(a => a.key === 'str')?.score ?? 10
  const waived = effectsOfType(effects, 'ignore_armor_strength').length > 0
  if (!waived && typeof armorStrength === 'number' && armorStrength > 0 && str < armorStrength) {
    speeds.walk = Math.max(0, speeds.walk - 10)
  }
  speeds.walk += rovingBonus(vaultClassLevel(char, 'Ranger'), isWearingHeavyArmor)

  // "You gain a Climb Speed equal to your Speed" (Second-Story Work, Roving's
  // Climb and Swim — MYDND-265). Read last, off the finished walking speed, so
  // Roving's own +10 and Fast Movement are in it; a number authored once would
  // fall behind the first time either changed. Never lowers a better one.
  for (const e of speedEffects) {
    if (!(/** @type {{ equalsWalk?: unknown }} */ (e).equalsWalk)) continue
    const mode = e.mode ?? 'walk'
    if (mode === 'walk') continue
    speeds[mode] = Math.max(speeds[mode] ?? 0, speeds.walk)
  }
  return speeds
}

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultSaves(char, effects = []) {
  const scores = vaultAbilityScores(char, effects)
  const pb = vaultPb(char)
  const profs = new Set([
    ...(data(char).saveProficiencies ?? []),
    ...effectsOfType(effects, 'saving_throw_proficiency').map(e => e.ability).filter(Boolean),
  ])
  // `saving_throw_advantage` was in the Effect table from the start but had no
  // consumer until Barbarian Danger Sense and Rage needed it. Advantage is not
  // arithmetic, so it cannot fold into `total` — it rides as its own flag, with
  // the granting features named so the sheet never shows it unexplained.
  //
  // Ruling 3 keeps "advantage on saves against being Frightened" here rather
  // than giving it a type of its own: it is the same concept with a `condition`
  // qualifier, and splitting it would force the saves display to merge the two
  // back together.
  const advantage = groupSources(effects, 'saving_throw_advantage', 'ability')
  const disadvantage = groupSources(effects, 'saving_throw_disadvantage', 'ability')
  const ctx = amountContext(char, modMap(scores))

  return scores.map(({ key }) => {
    const proficient = profs.has(key)
    const mod = scores.find(a => a.key === key)?.mod ?? 0
    // A `saving_throw_bonus` with no `ability` applies to every save — the
    // commonest shape in the catalog ("+1 to all saving throws").
    const bonus = effectsOfType(effects, 'saving_throw_bonus')
      .filter(e => !e.ability || e.ability === key)
      .reduce((sum, e) => sum + (resolveAmount(e.amount ?? 0, ctx) ?? 0), 0)
    const adv = advantageState(advantage, key)
    const dis = advantageState(disadvantage, key)
    return {
      key,
      label: VAULT_ABILITY_FULL[key],
      proficient,
      expertise: false,
      ...adv,
      disadvantage: dis.advantage,
      disadvantageSources: dis.advantageSources,
      total: mod + (proficient ? pb : 0) + bonus,
    }
  })
}

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultSkills(char, effects = []) {
  const scores = vaultAbilityScores(char, effects)
  const pb = vaultPb(char)
  const profSet = new Set([
    ...(data(char).skillProficiencies ?? []),
    ...effectsOfType(effects, 'skill_proficiency').map(e => e.skill).filter(Boolean),
  ])
  // Ruling 5 files Expertise under proficiency grants rather than as a mechanic
  // of its own — it is a skill-proficiency variant. Skill Expert, Observant,
  // Keen Mind and Boon of Skill all grant it, and none of them could say so
  // before: `skillExpertise` is authored on the character, not on the feat.
  const expertSet = new Set([
    ...(data(char).skillExpertise ?? []),
    ...effectsOfType(effects, 'expertise').map(e => e.skill).filter(Boolean),
  ])
  const scoreMap = modMap(scores)
  const ctx = amountContext(char, scoreMap)

  // Bard Jack of All Trades: half Proficiency, rounded down, on every skill the
  // character is NOT proficient in. The Effect carries no amount — half of this
  // character's PB is not something a content row can know — so it is a flag.
  const untrainedBonus = effectsOfType(effects, 'half_proficiency_skills').length > 0
    ? Math.floor(pb / 2)
    : 0

  return VAULT_SKILLS.map(({ name, slug, ability }) => {
    const proficient = profSet.has(slug)
    const expertise = expertSet.has(slug)
    const base = scoreMap[ability] ?? 0
    const bonus = expertise ? pb * 2 : proficient ? pb : untrainedBonus
    // A `skill_bonus` with no `skill` applies to every skill; one naming a slug
    // applies to that skill alone.
    const flat = effectsOfType(effects, 'skill_bonus')
      .filter(e => !e.skill || e.skill === slug)
      .reduce((sum, e) => sum + (resolveAmount(e.amount ?? 0, ctx) ?? 0), 0)
    return { name, slug, ability, proficient, expertise, total: base + bonus + flat }
  })
}

/**
 * Ability check bonuses and advantage, per ability — VAULT-82.
 *
 * Deliberately **not** folded into `vaultAbilityScores`. That function answers
 * "what is this character's Strength", and its `mod` is arithmetic half the
 * derivation layer depends on: attack rolls, saves, skills, the Unarmed Strike
 * die. A bonus that applies to a raw Strength *check* and to nothing else must
 * not leak into any of them, and the only way to guarantee that is to keep it
 * out of the object they all read.
 *
 * Skills are checks too, but they have their own bonus type and their own
 * consumer above — a `skill_bonus` on Athletics is not an `ability_check_bonus`
 * on Strength, and a feature granting the latter helps a shove but not a
 * Perception roll. **An effect that names a `skill` is left out for the same
 * reason** (MYDND-438): Advantage on Stealth is not Advantage on Dexterity
 * checks. `rollModes` and `vaultPassives` are where a skill's is read.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultAbilityChecks(char, effects = []) {
  const scores = vaultAbilityScores(char, effects)
  const ctx = amountContext(char, modMap(scores))
  const whole = effects.filter(e => !e.skill)
  const advantage = groupSources(whole, 'ability_check_advantage', 'ability')
  const disadvantage = groupSources(whole, 'ability_check_disadvantage', 'ability')

  return VAULT_ABILITY_KEYS.map(key => {
    const bonus = effectsOfType(whole, 'ability_check_bonus')
      .filter(e => !e.ability || e.ability === key)
      .reduce((sum, e) => sum + (resolveAmount(e.amount ?? 0, ctx) ?? 0), 0)
    const adv = advantageState(advantage, key)
    const dis = advantageState(disadvantage, key)
    return {
      key,
      label: VAULT_ABILITY_FULL[key],
      bonus,
      ...adv,
      disadvantage: dis.advantage,
      disadvantageSources: dis.advantageSources,
    }
  })
}

/**
 * Whether the character has blanket advantage or disadvantage on attack rolls.
 *
 * Sheet-level, and unqualified only: an `attack_roll_advantage` carrying a
 * `weapon` predicate is a question about one weapon rather than about the
 * character, and `weaponActions.js` is where weapon predicates are resolved. It
 * is left for that consumer rather than being half-answered here, which would
 * put "Advantage" on a sheet that means it for a longbow and not for a mace.
 *
 * @param {readonly Effect[] | null} [effects]
 */
export function vaultAttackRolls(effects = []) {
  const unqualified = (effects ?? []).filter(e => !e.weapon)
  const adv = advantageState(groupSources(unqualified, 'attack_roll_advantage'))
  const dis = advantageState(groupSources(unqualified, 'attack_roll_disadvantage'))
  return {
    advantage: adv.advantage,
    advantageSources: adv.advantageSources,
    disadvantage: dis.advantage,
    disadvantageSources: dis.advantageSources,
  }
}

/**
 * The lowest d20 result that counts as a critical hit — Ruling 8.
 *
 * A **sheet-level derived number, like AC**, not a per-attack property, and the
 * sources do **not stack**: 5e takes the lowest threshold, so Focused Critical
 * and Marksman's Luck together still produce 19 rather than 18. That is exactly
 * why it is modelled — a player holding two of these has to know which applies,
 * and the answer is not the additive one they would reach for.
 *
 * 20 when nothing grants it, which is every character today.
 *
 * @param {readonly Effect[]} [effects]
 * @returns {number}
 */
export function vaultCritRange(effects = []) {
  return effectsOfType(effects, 'crit_range')
    .map(e => Number(e.range ?? e.amount))
    .filter(n => Number.isFinite(n) && n >= 2 && n <= 20)
    .reduce((lowest, n) => Math.min(lowest, n), 20)
}

/**
 * The three passive scores: 10, the skill, and what raises the passive alone.
 * Advantage on the skill's checks adds 5 and Disadvantage takes 5 off, and a
 * skill with both has neither (2024, MYDND-403). Only what the effects say: a
 * condition the character is under now is not known here.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultPassives(char, effects = []) {
  const skills = vaultSkills(char, effects)
  const ctx = amountContext(char, modMap(vaultAbilityScores(char, effects)))
  // Observant's "+5 to your Passive Perception" raises the passive score alone
  // and leaves the active roll untouched, which is why this is its own type
  // rather than a `skill_bonus` — those already reach the passive through the
  // skill total below. A `passive_bonus` with no `skill` applies to all three.
  /** @param {string} slug */
  const extra = (slug) => effectsOfType(effects, 'passive_bonus')
    .filter(e => !e.skill || e.skill === slug)
    .reduce((sum, e) => sum + (resolveAmount(e.amount ?? 0, ctx) ?? 0), 0)
  /** @param {string} slug */
  const get = (slug) => {
    const skill = skills.find(s => s.slug === slug)
    /** @param {string} type */
    const has = (type) => effectsOfType(effects, type).some(e => reachesCheck(e, skill?.ability ?? '', slug))
    const lean = (has('ability_check_advantage') ? 5 : 0) - (has('ability_check_disadvantage') ? 5 : 0)
    return 10 + (skill?.total ?? 0) + extra(slug) + lean
  }
  return {
    perception: get('perception'),
    insight: get('insight'),
    investigation: get('investigation'),
  }
}
