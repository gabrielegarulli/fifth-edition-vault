// @ts-check
// Class-specific resource pools and level-scaled feature derivations (Bard,
// Barbarian, Ranger, Monk, Druid, Cleric, Paladin, Fighter, Sorcerer, Rogue,
// Wizard, Tamer). Re-exported by name from `../vaultDerive.js`.

import { martialArtsDie } from '../unarmedStrike.js'
import { isActivated } from '../effects.js'
import { hasCircleForms, wildShapeTempHp } from '../wildShape.js'
import {
  data,
  rollNotation,
  vaultAbilityScores,
  vaultClassLevel,
  vaultPb,
} from './core.js'

/** @typedef {import('./core.js').Effect} Effect */
/** @typedef {import('./core.js').FeatureResource} FeatureResource */
/** @typedef {import('./core.js').VaultChar} VaultChar */

/**
 * @param {VaultChar} char
 * @returns {number}
 */
export function vaultTamerLevel(char) {
  return (data(char).classes ?? []).find(c => c.name === 'Tamer')?.level ?? 0
}

// PHB 5.5e Bardic Inspiration: uses = max(1, CHA mod), die scales at L5/10/15,
// Font of Inspiration at L5 changes reset from long to short/long rest.
// Returns null when the character has no Bard levels.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource | null}
 */
export function vaultBardicInspiration(char, effects = []) {
  const bard = (data(char).classes ?? []).find(c => c?.name === 'Bard')
  if (!bard?.level) return null
  const chaMod = vaultAbilityScores(char, effects).find(a => a.key === 'cha')?.mod ?? 0
  const level = bard.level
  return {
    key: 'bardic_inspiration',
    name: 'Bardic Inspiration',
    uses: Math.max(1, chaMod),
    die: level >= 15 ? 12 : level >= 10 ? 10 : level >= 5 ? 8 : 6,
    resets: level >= 5 ? 'short_rest' : 'long_rest',
  }
}

// The Rage Damage column of the Barbarian Features table: +2 through level 8,
// +3 from 9, +4 from 16. Level-scaled, so it is computed here rather than being
// an Effect on the content row — the same call Sneak Attack and the Bardic die
// made. 0 for anyone with no Barbarian levels.
/**
 * @param {number} [barbarianLevel]
 * @returns {number}
 */
export function rageDamageBonus(barbarianLevel = 0) {
  if (!barbarianLevel || barbarianLevel < 1) return 0
  if (barbarianLevel >= 16) return 4
  if (barbarianLevel >= 9) return 3
  return 2
}

// PHB 5.5e Rage (Barbarian L1+): the Rages column — 2 at level 1, 3 at 3, 4 at
// 6, 5 at 12, 6 at 17. `resets` is long_rest because that is the rule the pips
// can express; "one use returns on a Short Rest" is a partial refill the player
// makes by un-clicking a pip, so the caption says it instead.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultRage(char) {
  const level = vaultClassLevel(char, 'Barbarian')
  if (level < 1) return null
  const uses = level >= 17 ? 6 : level >= 12 ? 5 : level >= 6 ? 4 : level >= 3 ? 3 : 2
  return {
    key: 'rage',
    name: 'Rage',
    uses,
    resets: 'long_rest',
    // The one use a Short Rest hands back, stated as a number rather than only
    // in the prose below — the Short Rest action has to act on it.
    shortRestRegain: 1,
    detail: `Bonus Action, +${rageDamageBonus(level)} damage on Strength attacks; `
      + 'one use returns on a Short Rest',
  }
}

// Rage's level-scaled damage bonus, as an Effect, but only while the toggle is
// on. It cannot live on the content row like Rage's resistances do, because the
// amount depends on the character's level — yet it must obey the same toggle,
// so it is synthesised here.
//
// The Rage feature's id is not in `character.json`; the only place it appears is
// as the `sourceFeatureId` of the effects Rage already declares, which is also
// what the Features Tab keys its toggle on. So the id is read back out of those.
//
// **It is found by `sourceKind`, not by matching the display name.** The old
// `e.source === 'Rage'` was a string comparison against a content row's `name`
// column — a homebrew feature called Rage, or a rename, or a translation, and
// the Barbarian silently loses their damage bonus with nothing to show for it.
// `sourceKind: 'feature'` plus the benefit key is the same answer stated in
// terms the data guarantees. The name match stays as a fallback for the four
// live rows that predate the envelope, and comes out when they are re-baked.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[] | null} [resolvedEffects]
 * @param {ReadonlySet<string>} [activeFeatureIds]
 * @returns {Effect[]}
 */
export function vaultRageDamageEffects(char, resolvedEffects = [], activeFeatureIds = new Set()) {
  const level = vaultClassLevel(char, 'Barbarian')
  if (level < 1) return []
  const rage = (resolvedEffects ?? []).find(e => (
    isActivated(e)
    && (e.sourceKind === 'feature' || e.sourceKind == null)
    && (e.benefitKey === 'rage' || e.source === 'Rage')
  ))
  const rageId = rage?.sourceFeatureId
  if (!rageId || !activeFeatureIds.has(rageId)) return []
  return [{
    type: 'damage_roll_bonus',
    amount: rageDamageBonus(level),
    // "an attack using Strength — with either a weapon or an Unarmed Strike".
    weapon: { ability: 'str' },
    source: 'Rage',
    sourceKind: 'feature',
    benefitKey: 'rage',
    sourceFeatureId: rageId,
  }]
}

// PHB 5.5e Favored Enemy (Ranger L1+): free casts of Hunter's Mark, from the
// Favored Enemy column — 2 at level 1, then +1 at 5, 9, 13 and 17. Like the
// Paladin's free casts this is a fixed always-prepared spell rather than a
// `spell_choice` pick, so the derivation layer has no spell id to hand the
// Spell Panel and it renders as an ordinary pool instead.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultFavoredEnemy(char) {
  const level = vaultClassLevel(char, 'Ranger')
  if (level < 1) return null
  const uses = level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 3 : 2
  // Foe Slayer (L20) upgrades the spell's damage die, which the pips cannot say.
  const die = level >= 20 ? 'd10' : 'd6'
  return {
    key: 'favored_enemy',
    name: 'Favored Enemy',
    uses,
    resets: 'long_rest',
    detail: `Cast Hunter's Mark without expending a spell slot (${die} damage)`,
  }
}

// PHB 5.5e Tireless (Ranger L10+): a Magic action granting 1d8 + WIS Temporary
// Hit Points, usable a WIS-modifier number of times per Long Rest. The
// "Exhaustion drops by 1 on a Short Rest" half is not here: it is a
// `rest_recovery` effect on the feature itself (MYDND-405), read at the rest.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource | null}
 */
export function vaultTireless(char, effects = []) {
  const level = vaultClassLevel(char, 'Ranger')
  if (level < 10) return null
  const wisMod = vaultAbilityScores(char, effects).find(a => a.key === 'wis')?.mod ?? 0
  return {
    key: 'tireless',
    name: 'Tireless',
    uses: Math.max(1, wisMod),
    resets: 'long_rest',
    detail: 'Magic action: gain Temporary Hit Points',
    roll: { notation: rollNotation(1, 8, wisMod), dice: [{ count: 1, sides: 8 }], modifier: wisMod },
  }
}

// PHB 5.5e Nature's Veil (Ranger L14+): a Bonus Action granting the Invisible
// condition until the end of your next turn, a WIS-modifier number of times per
// Long Rest.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource | null}
 */
export function vaultNaturesVeil(char, effects = []) {
  const level = vaultClassLevel(char, 'Ranger')
  if (level < 14) return null
  const wisMod = vaultAbilityScores(char, effects).find(a => a.key === 'wis')?.mod ?? 0
  return {
    key: 'natures_veil',
    name: "Nature's Veil",
    uses: Math.max(1, wisMod),
    resets: 'long_rest',
    detail: 'Bonus Action: Invisible until the end of your next turn',
  }
}

// PHB 5.5e Monk's Focus (L2+): Focus Points equal to Monk level, recover on
// short or long rest. Returns null for Monks below L2 or non-Monk characters.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultMonkFocus(char) {
  const monk = (data(char).classes ?? []).find(c => c?.name === 'Monk')
  if (!monk?.level || monk.level < 2) return null
  return {
    key: 'monk_focus',
    name: 'Focus Points',
    uses: monk.level,
    resets: 'short_rest',
  }
}

// PHB 5.5e Uncanny Metabolism (Monk L2+): once per Long Rest, when you roll
// Initiative, regain every expended Focus Point and heal your Monk level plus a
// roll of the Martial Arts die. Refilling the Focus pool is the player's own
// click on that row — the pip here tracks only the once-per-Long-Rest
// permission, which is the part that is easy to lose track of.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultUncannyMetabolism(char) {
  const level = vaultClassLevel(char, 'Monk')
  if (level < 2) return null
  // A die at every Monk level from 1, and this is level 2 or more.
  const die = /** @type {number} */ (martialArtsDie(level))
  return {
    key: 'uncanny_metabolism',
    name: 'Uncanny Metabolism',
    uses: 1,
    resets: 'long_rest',
    detail: 'On Initiative: regain all Focus Points and heal',
    roll: { notation: rollNotation(1, die, level), dice: [{ count: 1, sides: die }], modifier: level },
  }
}

// PHB 5.5e Deflect Attacks (Monk L3+): a Reaction that reduces one attack's
// damage by 1d10 + DEX + Monk level. Not a pool — a Reaction is rationed by the
// round rather than by uses — so it carries no `uses` and renders as a rollable
// chip, the same shape Sneak Attack takes.
//
// The redirect is a save, not an attack (MYDND-399): reduced to 0, the damage can
// be sent for 1 Focus Point at a creature the Monk chooses, which makes a Dex
// save against the Focus save DC (8 + WIS + PB) or takes two Martial Arts dice
// + DEX. It must be within 5 ft for a melee attack and 60 ft for a ranged one.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultDeflectAttacks(char, effects = []) {
  const level = vaultClassLevel(char, 'Monk')
  if (level < 3) return null
  const scores = vaultAbilityScores(char, effects)
  const dexMod = scores.find(a => a.key === 'dex')?.mod ?? 0
  const wisMod = scores.find(a => a.key === 'wis')?.mod ?? 0
  const modifier = dexMod + level
  // A die at every Monk level from 1, and this is level 3 or more.
  const die = /** @type {number} */ (martialArtsDie(level))
  // Deflect Energy (L13) widens the damage types it answers; the redirect itself
  // is unchanged.
  const reduces = level >= 13 ? 'any damage' : 'Bludgeoning, Piercing or Slashing damage'
  return {
    key: 'deflect_attacks',
    name: 'Deflect Attacks',
    notation: rollNotation(1, 10, modifier),
    dice: [{ count: 1, sides: 10 }],
    modifier,
    detail: `Reduces ${reduces}. If that leaves 0, 1 Focus Point redirects it: a creature within 5 ft `
      + `(60 ft for a ranged attack) makes a DC ${8 + wisMod + vaultPb(char)} Dex save `
      + `or takes ${rollNotation(2, die, dexMod)}`,
    note: 'Reaction',
  }
}

// PHB 5.5e Wild Shape (L2+): the Wild Shape column of the Druid Features table
// — 2 uses at L2-5, 3 at L6-16, 4 at L17+. Regain one on a Short Rest, all on a
// Long Rest. Returns null for Druids below L2 or non-Druid characters.
//
// The 2024 Archdruid does NOT make this unlimited (that was the 2014 feature):
// at level 20 it regains one use when you roll Initiative empty, which the pips
// cannot express, so the caption says it instead. The temporary hit points are
// `wildShapeTempHp`'s, so Circle Forms' 3 × level is the caption's too (MYDND-400).
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultWildShape(char) {
  const druid = (data(char).classes ?? []).find(c => c?.name === 'Druid')
  if (!druid?.level || druid.level < 2) return null
  const level = druid.level
  const hours = Math.floor(level / 2)
  const subclass = typeof druid.subclass === 'object' ? druid.subclass?.name : druid.subclass
  const tempHp = wildShapeTempHp(level, { moon: hasCircleForms([subclass], level) })
  const base = `Bonus Action: Beast form for ${hours} hour${hours === 1 ? '' : 's'}, ${tempHp} temp HP`
  return {
    key: 'wild_shape',
    name: 'Wild Shape',
    uses: level >= 17 ? 4 : level >= 6 ? 3 : 2,
    resets: 'long_rest',
    shortRestRegain: 1,
    detail: level >= 20 ? `${base}; regain one use on Initiative when empty` : base,
  }
}

// PHB 5.5e Channel Divinity (Cleric L2+): the Channel Divinity column of the
// Cleric Features table — 2 uses at L2-5, 3 at L6-17, 4 at L18+. Regain one on a
// Short Rest, all on a Long Rest. Which effect a use creates (Divine Spark, Turn
// Undead, or a subclass option) is chosen at the table, not tracked here.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultChannelDivinity(char) {
  const cleric = (data(char).classes ?? []).find(c => c?.name === 'Cleric')
  if (!cleric?.level || cleric.level < 2) return null
  const level = cleric.level
  return {
    key: 'channel_divinity',
    name: 'Channel Divinity',
    uses: level >= 18 ? 4 : level >= 6 ? 3 : 2,
    resets: 'long_rest',
    shortRestRegain: 1,
  }
}

// PHB 5.5e Divine Intervention (Cleric L10+): once per Long Rest, cast any Cleric
// spell of level 5 or lower with no slot and no Material components. Greater
// Divine Intervention (L20) adds Wish at the cost of a 2d4 Long Rest cooldown,
// which the pip can't express — it is stated in the detail caption instead.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultDivineIntervention(char) {
  const cleric = (data(char).classes ?? []).find(c => c?.name === 'Cleric')
  if (!cleric?.level || cleric.level < 10) return null
  return {
    key: 'divine_intervention',
    name: 'Divine Intervention',
    uses: 1,
    resets: 'long_rest',
    detail: cleric.level >= 20
      ? 'Cast any Cleric spell of level 5 or lower, or Wish (then 2d4 Long Rests)'
      : 'Cast any Cleric spell of level 5 or lower, no slot or Material components',
  }
}

// PHB 5.5e Lay on Hands (Paladin L1+): a pool of 5 × Paladin level Hit Points
// that refills on a Long Rest. Unlike every other class resource this is spent
// in arbitrary amounts rather than whole uses — a Paladin heals 7 here and 3
// there — so it carries `pool: true` and the sheet renders a spend field
// instead of pips. `uses` is still the maximum, which keeps it compatible with
// the featureUsesUsed counter and with longRest() zeroing it.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultLayOnHands(char) {
  const level = vaultClassLevel(char, 'Paladin')
  if (!level) return null
  return {
    key: 'lay_on_hands',
    name: 'Lay on Hands',
    pool: true,
    unit: 'HP',
    uses: level * 5,
    resets: 'long_rest',
    detail: level >= 14
      ? 'Bonus Action: heal by touch; 5 HP removes Poisoned or one other condition'
      : 'Bonus Action: heal by touch; 5 HP removes the Poisoned condition',
  }
}

// PHB 5.5e Channel Divinity (Paladin L3+): the Channel Divinity column of the
// Paladin Features table — 2 uses at L3-10, 3 at L11+. Regain one on a Short
// Rest, all on a Long Rest.
//
// Deliberately a separate key from the Cleric's: they are two different class
// features with two separate pools, so a Cleric/Paladin tracks each on its own
// row. The name says which class it came from for exactly that reason.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultPaladinChannelDivinity(char) {
  const level = vaultClassLevel(char, 'Paladin')
  if (level < 3) return null
  return {
    key: 'paladin_channel_divinity',
    name: 'Channel Divinity (Paladin)',
    uses: level >= 11 ? 3 : 2,
    resets: 'long_rest',
    shortRestRegain: 1,
    detail: level >= 9 ? 'Divine Sense or Abjure Foes' : 'Divine Sense',
  }
}

// PHB 5.5e Paladin's Smite (L2) and Faithful Steed (L5): each grants one casting
// of a fixed always-prepared spell without a slot, once per Long Rest.
//
// These are free casts, but they cannot ride SpellPanel's freeCastSpells path —
// that renders rows built from a builder `spell_choice` pick, and these two
// spells are fixed rather than chosen, so the derive layer (which only ever sees
// character.json) has no spell id to hand it. A resource row naming the spell is
// the honest model.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource[]}
 */
export function vaultPaladinFreeCasts(char) {
  const level = vaultClassLevel(char, 'Paladin')
  /** @type {FeatureResource[]} */
  const rows = []
  if (level >= 2) {
    rows.push({
      key: 'paladins_smite',
      name: "Paladin's Smite",
      uses: 1,
      resets: 'long_rest',
      detail: 'Cast Divine Smite without expending a spell slot',
    })
  }
  if (level >= 5) {
    rows.push({
      key: 'faithful_steed',
      name: 'Faithful Steed',
      uses: 1,
      resets: 'long_rest',
      detail: 'Cast Find Steed without expending a spell slot',
    })
  }
  return rows
}

// PHB 5.5e Second Wind (Fighter L1+): the Second Wind column of the Fighter
// Features table — 2 uses at L1-3, 3 at L4-9, 4 at L10+. Regain one on a Short
// Rest, all on a Long Rest. The heal is 1d10 + Fighter level, which the sheet
// offers as a roll rather than only stating it.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultSecondWind(char) {
  const level = vaultClassLevel(char, 'Fighter')
  if (!level) return null
  return {
    key: 'second_wind',
    name: 'Second Wind',
    uses: level >= 10 ? 4 : level >= 4 ? 3 : 2,
    resets: 'long_rest',
    shortRestRegain: 1,
    // Tactical Mind (L2) spends the same pool on something else, so it is a line here.
    detail: level >= 2
      ? 'Bonus Action: regain HP. Tactical Mind: add 1d10 to a failed ability check instead; a check that still fails spends no use'
      : 'Bonus Action: regain HP',
    roll: { notation: rollNotation(1, 10, level), dice: [{ count: 1, sides: 10 }], modifier: level },
  }
}

// PHB 5.5e Action Surge (Fighter L2+): one extra action on your turn, once per
// Short or Long Rest — twice from L17, though still only once on a given turn.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultActionSurge(char) {
  const level = vaultClassLevel(char, 'Fighter')
  if (level < 2) return null
  return {
    key: 'action_surge',
    name: 'Action Surge',
    uses: level >= 17 ? 2 : 1,
    resets: 'short_rest',
    detail: level >= 17
      ? 'One extra action (not Magic), once per turn'
      : 'One extra action (not Magic)',
  }
}

// PHB 5.5e Indomitable (Fighter L9+): reroll a failed save with a bonus equal to
// your Fighter level. 1 use at L9-12, 2 at L13-16, 3 at L17+, all on a Long Rest.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultIndomitable(char) {
  const level = vaultClassLevel(char, 'Fighter')
  if (level < 9) return null
  return {
    key: 'indomitable',
    name: 'Indomitable',
    uses: level >= 17 ? 3 : level >= 13 ? 2 : 1,
    resets: 'long_rest',
    detail: `Reroll a failed saving throw with a +${level} bonus`,
  }
}

// PHB 5.5e Font of Magic (Sorcerer L2+): Sorcery Points equal to Sorcerer
// level, all back on a Long Rest. The class table's column is 0 at level 1,
// which is why this starts at 2 rather than returning an empty pool.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultSorceryPoints(char) {
  const level = vaultClassLevel(char, 'Sorcerer')
  if (level < 2) return null
  return {
    key: 'sorcery_points',
    name: 'Sorcery Points',
    uses: level,
    resets: 'long_rest',
    detail: 'Fuels Metamagic; convert to and from spell slots',
  }
}

// PHB 5.5e Innate Sorcery (Sorcerer L1+): twice per Long Rest, 1 minute of +1
// spell save DC and Advantage on Sorcerer spell attack rolls. Sorcery Incarnate
// (L7) lets a Sorcerer pay 2 Sorcery Points to use it while empty, which the
// pips cannot express — it is stated in the detail caption instead.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultInnateSorcery(char) {
  const level = vaultClassLevel(char, 'Sorcerer')
  if (!level) return null
  return {
    key: 'innate_sorcery',
    name: 'Innate Sorcery',
    uses: 2,
    resets: 'long_rest',
    detail: level >= 7
      ? 'Bonus Action, 1 min: +1 spell save DC, Advantage on spell attacks (or 2 SP when empty)'
      : 'Bonus Action, 1 min: +1 spell save DC, Advantage on spell attacks',
  }
}

// PHB 5.5e Sorcerous Restoration (Sorcerer L5+): once per Long Rest, a Short
// Rest gives back up to half your Sorcerer level in Sorcery Points. The pip
// tracks the once-per-Long-Rest permission, not the points themselves.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultSorcerousRestoration(char) {
  const level = vaultClassLevel(char, 'Sorcerer')
  if (level < 5) return null
  return {
    key: 'sorcerous_restoration',
    name: 'Sorcerous Restoration',
    uses: 1,
    resets: 'long_rest',
    detail: `Short Rest: regain up to ${Math.floor(level / 2)} Sorcery Points`,
  }
}

// PHB 5.5e Sneak Attack (L1+): the Rogue Features table grants ceil(level / 2)
// d6, once per turn. Not a spendable resource — no pips, just the current dice
// pool plus the Cunning Strike allowance that spends dice from it (L5 one
// effect, L11 two), with the save DC its effects ask for: 8 + DEX + PB. Returns
// null for non-Rogue characters.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 */
export function vaultSneakAttack(char, effects = []) {
  const rogue = (data(char).classes ?? []).find(c => c?.name === 'Rogue')
  if (!rogue?.level) return null
  const dice = Math.ceil(rogue.level / 2)
  const strikes = rogue.level >= 11 ? 2 : rogue.level >= 5 ? 1 : 0
  const dexMod = vaultAbilityScores(char, effects).find(a => a.key === 'dex')?.mod ?? 0
  return {
    key: 'sneak_attack',
    name: 'Sneak Attack',
    dice,
    die: 6,
    notation: `${dice}d6`,
    cunningStrikeEffects: strikes,
    ...(strikes > 0
      ? { detail: `Cunning Strike: give up dice for ${strikes === 1 ? 'one effect' : 'up to two effects'}, save DC ${8 + dexMod + vaultPb(char)}` }
      : {}),
  }
}

// PHB 5.5e Arcane Recovery (Wizard L1+): once per Long Rest, on a Short Rest,
// recover spell slots totalling up to half your Wizard level rounded up, none
// above level 5. The allowance is surfaced so the sheet can state it.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultArcaneRecovery(char) {
  const wizard = (data(char).classes ?? []).find(c => c?.name === 'Wizard')
  if (!wizard?.level) return null
  return {
    key: 'arcane_recovery',
    name: 'Arcane Recovery',
    uses: 1,
    resets: 'long_rest',
    // Memorize Spell (L5) has no uses to count; it happens at the same rest.
    detail: `Recover up to ${Math.ceil(wizard.level / 2)} slot level${
      Math.ceil(wizard.level / 2) === 1 ? '' : 's'} (none above level 5) on a Short Rest${
      wizard.level >= 5 ? '. Memorize Spell: on any Short Rest, swap one prepared spell for another in your book' : ''}`,
  }
}
