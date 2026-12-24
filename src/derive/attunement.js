// @ts-check
// Attunement rules. PHB 2024: a character can be attuned to at most three
// magic items at once unless a feature says more, and only items that ask for it can be attuned to at all.
//
// Pure functions over the equipment rows `inventory.listEquipment` returns, so
// the limit is stated once and every surface that needs it — the toggle, the
// counter, the tooltip explaining why a toggle is disabled — agrees.
//
// This lives in `packages/derive` rather than beside the panel because the
// character-sheet derivation needs `attunementSatisfied` to decide whether a
// magic item's Effects count, and derive cannot import from `apps/`. Stating the
// rule twice is exactly what this module exists to prevent.

// The limit without a feature that raises it.
export const ATTUNEMENT_LIMIT = 3

/**
 * How many items this character may attune to: three, or the most any of its
 * `attunement_limit` effects says (MYDND-407). Each states the whole limit, so
 * the highest wins, and one below three costs nothing.
 *
 * @param {readonly ({ type?: unknown, amount?: unknown } | null | undefined)[] | null | undefined} effects
 *   the character's baked effects
 * @returns {number}
 */
export function attunementLimit(effects) {
  let limit = ATTUNEMENT_LIMIT
  for (const effect of effects ?? []) {
    if (effect?.type !== 'attunement_limit') continue
    if (typeof effect.amount === 'number' && Number.isInteger(effect.amount)) limit = Math.max(limit, effect.amount)
  }
  return limit
}

/**
 * The part of an equipment row these rules read.
 *
 * @typedef {{
 *   attuned?: boolean | null,
 *   magic_item?: { requires_attunement?: boolean | null, attunement_restriction?: string | null } | null,
 * }} AttunableRow
 */

// Only magic items declare attunement; a mundane greatsword never can.
/** @param {AttunableRow | null | undefined} row */
export function requiresAttunement(row) {
  return !!row?.magic_item?.requires_attunement
}

/**
 * @template {AttunableRow} T
 * @param {readonly T[] | null | undefined} rows
 * @returns {T[]}
 */
export function attunedRows(rows) {
  return (rows ?? []).filter(r => r.attuned && requiresAttunement(r))
}

// Whether an equipped row's *magical* benefits apply — its Effects, and so its
// AC bonus and its resistances.
//
// The gate is on the Effects and not on the item, because those are different
// questions: a magic breastplate you have equipped but not attuned is still a
// breastplate, and still gives you breastplate AC. What it does not give you is
// the +1. So `equippedItems` stays whole — armour state, weapon actions and the
// Unarmed Strike loadout all read it unchanged — and only the Effects are
// filtered. An item that never asked for attunement is unaffected.
/** @param {AttunableRow | null | undefined} row */
export function attunementSatisfied(row) {
  return !requiresAttunement(row) || !!row?.attuned
}

/** @param {readonly AttunableRow[] | null | undefined} rows */
export function attunedCount(rows) {
  return attunedRows(rows).length
}

/**
 * @param {readonly AttunableRow[] | null | undefined} rows
 * @param {number} [limit] the character's own, from `attunementLimit`
 */
export function atAttunementLimit(rows, limit = ATTUNEMENT_LIMIT) {
  return attunedCount(rows) >= limit
}

// Why this row's attunement toggle is unavailable, as a phrase to show the
// player — or null when it is available. Attuning is blocked at the limit;
// *un*attuning never is, which is why the current state is part of the question.
/**
 * @param {AttunableRow | null | undefined} row
 * @param {readonly AttunableRow[] | null | undefined} rows
 * @param {number} [limit] the character's own, from `attunementLimit`
 * @returns {string | null}
 */
export function attunementBlockedReason(row, rows, limit = ATTUNEMENT_LIMIT) {
  if (!requiresAttunement(row)) return 'This item does not require attunement.'
  if (row?.attuned) return null
  if (atAttunementLimit(rows, limit)) {
    return `Already attuned to ${limit} items — break one first.`
  }
  return null
}

// `inertEquipped` lived here until VAULT-57 and is now **only** in
// `itemBenefits.js`, which asks the same question of whichever system the
// campaign plays with. Two exported functions of one name, one of which
// silently ignored the loadout system, is not a hazard worth keeping for the
// sake of a shorter import: `EquipmentPanel` imported this one and spent five
// tickets telling loadout campaigns about attunement. The replacement is
// `inertEquipped(rows, { loadoutSystem })`, and with the flag off it filters
// exactly what this did — `!attunementSatisfied` *is* `requires && !attuned`.

// The restriction is free text from the catalog ("by a druid", "by a creature
// of good alignment"), so it is shown rather than enforced — nothing in the
// data models alignment, and a homebrew restriction can say anything.
/** @param {AttunableRow | null | undefined} row */
export function attunementLabel(row) {
  const restriction = row?.magic_item?.attunement_restriction
  return restriction ? `Attunement: ${restriction}` : 'Requires attunement'
}
