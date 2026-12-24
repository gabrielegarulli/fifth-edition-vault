// @ts-check
// The 2024 class features an audit found missing (MYDND-406): the pools, the
// rows a class adds to the sheet's actions, and the save whose DC rises with
// each use. Apart from `classFeatures.js` because only the pools are resources.
// Re-exported by name from `../vaultDerive.js`.

import { deriveSpellcasting } from '../spellcasting.js'
import { martialArtsDie } from '../unarmedStrike.js'
import { amountContext, modMap, rollNotation, vaultAbilityScores, vaultClassLevel, vaultPb } from './core.js'

/** @typedef {import('./core.js').Effect} Effect */
/** @typedef {import('./core.js').FeatureResource} FeatureResource */
/** @typedef {import('./core.js').VaultChar} VaultChar */

/**
 * A class feature that is an action rather than a pool. `notation` is null when
 * there is nothing to roll: Patient Defense is a choice of actions.
 *
 * @typedef {{ name: string, notation: string | null, activation: 'action' | 'bonus action', detail: string }} ClassAction
 */

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} effects
 * @param {string} ability
 * @returns {number}
 */
function modOf(char, effects, ability) {
  return vaultAbilityScores(char, effects).find(a => a.key === ability)?.mod ?? 0
}

// Flash of Genius (Artificer L7+): a Reaction adding INT (minimum +1) to a
// failed check or save, an INT-modifier number of times (minimum once) per Long
// Rest. Refreshed Genius (L14) gives one back on a Short Rest. Magical Guidance
// (L20) gives them all back, but only while attuned to a magic item, which a
// pool written into the note cannot know, so the caption says it.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource | null}
 */
export function vaultFlashOfGenius(char, effects = []) {
  const level = vaultClassLevel(char, 'Artificer')
  if (level < 7) return null
  const bonus = Math.max(1, modOf(char, effects, 'int'))
  const base = `Reaction, within 30 ft: add +${bonus} to a failed ability check or saving throw`
  return {
    key: 'flash_of_genius',
    name: 'Flash of Genius',
    uses: bonus,
    resets: 'long_rest',
    ...(level >= 14 ? { shortRestRegain: 1 } : {}),
    detail: level >= 20 ? `${base}; all uses back on a Short Rest while attuned to a magic item` : base,
  }
}

// Spell-Storing Item (Artificer L11+): the stored spell can be used twice the
// INT modifier times (minimum twice). It is stored again after a Long Rest,
// which is what refills it.
/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource | null}
 */
export function vaultSpellStoringItem(char, effects = []) {
  if (vaultClassLevel(char, 'Artificer') < 11) return null
  return {
    key: 'spell_storing_item',
    name: 'Spell-Storing Item',
    uses: Math.max(2, 2 * modOf(char, effects, 'int')),
    resets: 'long_rest',
    detail: 'After a Long Rest, store a level 1 to 3 Artificer spell in an item; whoever holds it casts the spell as a Magic action',
  }
}

// Wild Resurgence (Druid L5+). Only one direction is rationed: a use of Wild
// Shape for a level 1 slot, once per Long Rest. The pip is that permission; the
// slot and the Wild Shape use are the player's own clicks, as Arcane Recovery's
// are. Slot to Wild Shape is once a turn and has no counter.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultWildResurgence(char) {
  if (vaultClassLevel(char, 'Druid') < 5) return null
  return {
    key: 'wild_resurgence',
    name: 'Wild Resurgence',
    uses: 1,
    resets: 'long_rest',
    detail: 'Trade a Wild Shape use for a level 1 spell slot. With no uses left, a spell slot buys one back, once a turn',
  }
}

// Nature Magician (Archdruid, Druid L20): any number of unspent Wild Shape uses
// become one spell slot, 2 spell levels each, once per Long Rest. The pip is the
// permission, as Wild Resurgence's is: the uses and the slot are the player's own
// clicks.
/**
 * @param {VaultChar} char
 * @returns {FeatureResource | null}
 */
export function vaultNatureMagician(char) {
  if (vaultClassLevel(char, 'Druid') < 20) return null
  return {
    key: 'nature_magician',
    name: 'Nature Magician',
    uses: 1,
    resets: 'long_rest',
    detail: 'Turn any number of unspent Wild Shape uses into one spell slot, 2 spell levels per use (no action)',
  }
}

/**
 * Divine Spark (Cleric L2+): 1d8 + WIS, 2d8 at 7, 3d8 at 13, 4d8 at 18, as
 * healing or as damage against a Constitution save. The DC is the Cleric's spell
 * save DC, so what raises that raises this.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} effects
 * @returns {ClassAction | null}
 */
function divineSpark(char, effects) {
  const level = vaultClassLevel(char, 'Cleric')
  if (level < 2) return null
  const scores = vaultAbilityScores(char, effects)
  const wis = scores.find(a => a.key === 'wis')?.mod ?? 0
  const { saveDc } = deriveSpellcasting({
    abilityMod: wis,
    pb: vaultPb(char),
    className: 'Cleric',
    effects,
    amountCtx: amountContext(char, modMap(scores)),
  })
  const dice = level >= 18 ? 4 : level >= 13 ? 3 : level >= 7 ? 2 : 1
  return {
    name: 'Divine Spark',
    notation: rollNotation(dice, 8, wis),
    activation: 'action',
    detail: 'Spend a Channel Divinity use on another creature within 30 ft: heal it, or it makes a '
      + `DC ${saveDc} Con save against Necrotic or Radiant damage (half on a success)`,
  }
}

/**
 * Patient Defense and Step of the Wind (Monk L2+), each a free Bonus Action with
 * a better version for 1 Focus Point. Heightened Focus (L10) adds to the paid one.
 *
 * @param {VaultChar} char
 * @returns {ClassAction[]}
 */
function monkBonusActions(char) {
  const level = vaultClassLevel(char, 'Monk')
  if (level < 2) return []
  const heightened = level >= 10
  return [
    {
      name: 'Patient Defense',
      notation: null,
      activation: 'bonus action',
      detail: 'Disengage. For 1 Focus Point: Disengage and Dodge'
        + (heightened ? `, and gain 2d${martialArtsDie(level)} Temporary Hit Points` : ''),
    },
    {
      name: 'Step of the Wind',
      notation: null,
      activation: 'bonus action',
      detail: 'Dash. For 1 Focus Point: Disengage and Dash, with your jump distance doubled for the turn'
        + (heightened ? ', and a willing Large or smaller creature within 5 ft moves with you' : ''),
    },
  ]
}

/**
 * The rows a class adds to the sheet's actions.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {ClassAction[]}
 */
export function vaultClassActions(char, effects = []) {
  const spark = divineSpark(char, effects)
  return [...(spark ? [spark] : []), ...monkBonusActions(char)]
}

/** Every name `vaultClassActions` can give a row, so a caller can replace its own. */
export const CLASS_ACTION_NAMES = Object.freeze(['Divine Spark', 'Patient Defense', 'Step of the Wind'])

/**
 * Relentless Rage (Barbarian L11+): a DC 10 Constitution save that goes up by 5
 * each time the feature is used, whether or not the save succeeds, and back to
 * 10 on either rest. There is no number of uses, so it is not a pool: what the
 * sheet counts is how far the DC has risen.
 *
 * Asked by level rather than off a character, because the level is all it needs
 * and a sheet already carries that.
 *
 * @param {number} barbarianLevel
 * @returns {{ key: string, name: string, ability: 'con', dc: number, step: number, detail: string } | null}
 */
export function relentlessRage(barbarianLevel) {
  if (barbarianLevel < 11) return null
  return {
    key: 'relentless_rage',
    name: 'Relentless Rage',
    ability: 'con',
    dc: 10,
    step: 5,
    detail: `Dropped to 0 HP while raging, and not killed outright: on a success you have ${2 * barbarianLevel} HP instead`,
  }
}
