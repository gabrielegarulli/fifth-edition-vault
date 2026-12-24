// The death saving throw's bonus: what reaches "every saving throw" (MYDND-396).

import type { Sheet } from './sheet/sheet'

/**
 * The flat bonus a death saving throw adds to its d20, read off the sheet's
 * own six saves.
 *
 * **A death save is a saving throw tied to no ability**, so what reaches it is
 * what reaches *every* save: Aura of Protection, a Ring or Cloak of Protection.
 * Each save's total is its ability modifier, its proficiency, and those bonuses;
 * so the part all six share — the smallest of `total − mod − proficiency` — is
 * the bonus to all of them. One that reaches a single save (a Wild Shape's
 * Constitution) raises only that one, and the minimum leaves it out.
 *
 * **Why the sheet and not the effects.** The effects the roller reads at click
 * time carry only what switches on and off, grants a defence or changes a roll's
 * mode (`featureEffects`); a passive bonus like Aura of Protection is already
 * in the sheet's save totals, baked for a Vault character and as D&D Beyond
 * reported for an import. Reading it here makes the death save agree with the
 * six saves beside it, whichever kind of character it is.
 *
 * Exhaustion's −2 per level is **not** here: it is the roll target's penalty,
 * applied at roll time like every other d20 Test's (MYDND-310). A sheet without
 * all six saves, or without a modifier for one, gives 0 rather than a guess.
 */
export function deathSaveBonus(sheet: Sheet | null | undefined): number {
  const saves = Array.isArray(sheet?.saves) ? sheet.saves : []
  const mods = new Map((sheet?.abilities ?? []).map(a => [String(a?.label ?? '').toUpperCase(), a?.mod]))
  const pb = sheet?.proficiency_bonus
  if (saves.length < 6 || typeof pb !== 'number') return 0
  let shared = Number.POSITIVE_INFINITY
  for (const save of saves) {
    const mod = mods.get(String(save?.label ?? '').toUpperCase())
    if (typeof mod !== 'number' || typeof save?.total !== 'number') return 0
    shared = Math.min(shared, save.total - mod - (save.proficient ? pb : 0))
  }
  return Number.isFinite(shared) ? shared : 0
}
