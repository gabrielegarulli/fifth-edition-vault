// @ts-check
// What enchanting a magic item costs in gold, per rarity band — VAULT-41.
//
// Only the table lives here (MYDND-391). Public `magicItemValue.js` checks its
// value ladder against it, so it is rules-kernel data; the crafting functions
// that read it (`magicItemCraftGold`, `uncraftableReason`, …) are the full
// edition's and live in `src/crafting/model/rules/magicItemCraftCost.js`, with
// the reasoning behind the band.
//
//   common 100gp · uncommon 500gp · rare 5,000gp · very rare 25,000gp
//   legendary 100,000gp · artifact null
//
// The band is the Vault's own economy, a project decision rather than a figure
// printed in a book.

/**
 * The enchanting cost per rarity band, in gold.
 *
 * Keyed by `rarity.id`, the lower-case name — the same key `MAGIC_ITEM_VALUE_GP`
 * and `ENCHANTING_DC` use.
 *
 * **Artifact is null on purpose, and null is an answer.** VAULT-37 made an
 * artifact priceless; the same logic makes it uncraftable, and the two sides of
 * the money agree.
 *
 * @type {Readonly<Record<string, number | null>>}
 */
export const MAGIC_ITEM_CRAFT_COST_GP = {
  common: 100,
  uncommon: 500,
  rare: 5000,
  'very rare': 25000,
  legendary: 100000,
  artifact: null,
}
