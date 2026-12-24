// @ts-check
// Which price ladder a campaign's magic items run on (MYDND-407).
//
// Pure rules math. A ladder is what each rarity is worth and costs to enchant,
// plus how far a shop's two prices sit from that worth. There are two:
//
//   vault       make it for X · worth X  · a shop asks 2X · and pays X
//   dmg-2024    make it for X · worth 2X · a shop asks 2X · and pays X
//
// The Vault's is the project's own economy (`magicItemCraftCost.js` has why)
// and the default, so a campaign that has said nothing prices as it always did.
// The other is the 2024 rules' own table. The campaign's percentage cannot turn
// one into the other, because the ratio between them changes with the rarity;
// it scales whichever ladder is chosen.
//
// "Worth" differs because the 2024 table prints a purchase price, and Value in
// the catalog has to be the number a reader finds in the rules.
//
// ## Consumables are half, on both
//
// "Halve the value for a consumable item other than a Spell Scroll", and the
// same for its crafting cost. A Spell Scroll is worth double what scribing it
// costs, by the spell's level. The scribing costs belong to the 2024 ladder
// alone: on the Vault's, a scroll keeps its rarity's band, unhalved.
import { MAGIC_ITEM_CRAFT_COST_GP } from './magicItemCraftCost.js'

/** @typedef {'vault' | 'dmg-2024'} MagicItemLadder */

/**
 * The magic economy a campaign runs: its ladder, and the percentage over it.
 *
 * @typedef {{ percent?: number, ladder?: MagicItemLadder }} MagicEconomy
 */

/**
 * What the ladder rules read off a magic item.
 *
 * @typedef {{ name?: string | null, item_type?: string | null, rarity_id?: string | null }} LadderItem
 */

/** @type {MagicItemLadder} */
export const MAGIC_ITEM_LADDER_DEFAULT = 'vault'

/** @type {readonly MagicItemLadder[]} */
export const MAGIC_ITEM_LADDERS = Object.freeze(['vault', 'dmg-2024'])

/**
 * The 2024 enchanting costs, in gold. The value table is exactly double it.
 * Artifact is null: neither table prices one.
 *
 * @type {Readonly<Record<string, number | null>>}
 */
export const DMG_2024_CRAFT_COST_GP = Object.freeze({
  common: 50,
  uncommon: 200,
  rare: 2000,
  'very rare': 20000,
  legendary: 100000,
  artifact: null,
})

/**
 * What scribing a Spell Scroll costs, in gold, by spell level; 0 is a cantrip.
 *
 * @type {readonly number[]}
 */
export const SCRIBE_COST_GP = Object.freeze([15, 25, 100, 150, 1000, 1500, 10000, 12500, 15000, 50000])

/**
 * - `craftGp`: the enchanting cost per rarity.
 * - `worth`: value, as a multiple of that cost.
 * - `asks`: what a shop charges, as a multiple of value. The Vault's 2 is the
 *   merchant's margin: doubled going out, one number to hold in your head. The
 *   2024 value already is a purchase price, so its multiple is 1.
 * - `paysOver`: what a shop pays is value divided by this.
 * - `scribeGp`: scroll costs by spell level, where the ladder has them.
 *
 * @type {Readonly<Record<MagicItemLadder, {
 *   craftGp: Readonly<Record<string, number | null>>,
 *   worth: number,
 *   asks: number,
 *   paysOver: number,
 *   scribeGp: readonly number[] | null,
 * }>>}
 */
const LADDERS = Object.freeze({
  vault: { craftGp: MAGIC_ITEM_CRAFT_COST_GP, worth: 1, asks: 2, paysOver: 1, scribeGp: null },
  'dmg-2024': { craftGp: DMG_2024_CRAFT_COST_GP, worth: 2, asks: 1, paysOver: 2, scribeGp: SCRIBE_COST_GP },
})

/**
 * The ladder a stored value names; the Vault's for anything else. A campaign
 * note is hand-edited, and a typo must not leave its shop with no prices.
 *
 * @param {unknown} stored a campaign's `magic_item_prices`
 * @returns {MagicItemLadder}
 */
export function magicItemLadder(stored) {
  const key = typeof stored === 'string' ? stored.trim().toLowerCase() : ''
  return MAGIC_ITEM_LADDERS.find(l => l === key) ?? MAGIC_ITEM_LADDER_DEFAULT
}

const CONSUMABLE_TYPES = new Set(['potion', 'scroll', 'ammunition'])

// "+1 Ammunition" and "Potion of Planar Infusion" are typed Generic Variant, so
// only the name says what they are stamped onto. Asked of variants alone: an
// Arrow-Catching Shield and a Wand of Lightning Bolts are typed as themselves.
const CONSUMABLE_VARIANT = /\b(ammunition|arrows?|bolts?)\b|^(potion|scroll) of\b/i

/**
 * Whether an item is used up: a potion, a scroll or ammunition.
 *
 * A single-use wondrous item is not caught. No field marks one, and reading the
 * prose would be a guess; a GM prices it with `value_cp`.
 *
 * @param {LadderItem | null | undefined} item
 * @returns {boolean}
 */
export function isConsumable(item) {
  const type = (item?.item_type ?? '').trim().toLowerCase()
  if (CONSUMABLE_TYPES.has(type)) return true
  return type === 'generic variant' && CONSUMABLE_VARIANT.test((item?.name ?? '').trim())
}

const SPELL_SCROLL = /^spell scroll\b/i

/**
 * The spell level a Spell Scroll holds: 0 for a cantrip, null for a scroll that
 * does not say, or for anything that is not one.
 *
 * @param {LadderItem | null | undefined} item
 * @returns {number | null}
 */
export function spellScrollLevel(item) {
  const name = (item?.name ?? '').trim()
  if (!SPELL_SCROLL.test(name)) return null
  if (/\bcantrip\b/i.test(name)) return 0
  const level = /\blevel (\d)\b|\b(\d)(?:st|nd|rd|th)[ -]level\b/i.exec(name)
  return level ? Number(level[1] ?? level[2]) : null
}

/**
 * What enchanting an item costs on a ladder, in gold, before the campaign's
 * percentage and before any price written on the item itself.
 *
 * @param {LadderItem | null | undefined} item
 * @param {MagicItemLadder} [ladder]
 * @returns {number | null} null for an artifact, and for a rarity no ladder has
 */
export function ladderCraftGp(item, ladder = MAGIC_ITEM_LADDER_DEFAULT) {
  const { craftGp, scribeGp } = LADDERS[ladder]
  const level = spellScrollLevel(item)
  if (scribeGp && level !== null) return scribeGp[level] ?? null
  const rarity = item?.rarity_id
  const band = craftGp[typeof rarity === 'string' ? rarity.toLowerCase().trim() : ''] ?? null
  if (band === null) return null
  return isConsumable(item) && !SPELL_SCROLL.test((item?.name ?? '').trim()) ? band / 2 : band
}

/**
 * What an item is worth on a ladder, in gold, before the percentage.
 *
 * @param {LadderItem | null | undefined} item
 * @param {MagicItemLadder} [ladder]
 * @returns {number | null}
 */
export function ladderValueGp(item, ladder = MAGIC_ITEM_LADDER_DEFAULT) {
  const craft = ladderCraftGp(item, ladder)
  return craft === null ? null : craft * LADDERS[ladder].worth
}

/**
 * What a shop asks for something of this value, in the value's own unit.
 *
 * @param {number} value
 * @param {MagicItemLadder} [ladder]
 * @returns {number}
 */
export function shopAsks(value, ladder = MAGIC_ITEM_LADDER_DEFAULT) {
  return value * LADDERS[ladder].asks
}

/**
 * What a shop pays for something of this value, rounded up to a whole copper.
 *
 * @param {number} valueCp
 * @param {MagicItemLadder} [ladder]
 * @returns {number}
 */
export function shopPays(valueCp, ladder = MAGIC_ITEM_LADDER_DEFAULT) {
  return Math.ceil(valueCp / LADDERS[ladder].paysOver)
}
