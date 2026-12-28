import type { InventoryItem } from '../../characterModel'
import { chargeCount, type MagicItemRow } from '../../compendium'
import { isRollable } from '../../dice'

/** One spent item that gets charges back at dawn: a set number, or dice to roll. */
export interface DawnRecharge {
  item: InventoryItem
  /** What comes back: a number, or a formula with no spaces (`1d6+1`). */
  amount: number | string
}

export interface DawnPlan {
  recharge: DawnRecharge[]
  /**
   * Spent, and not something dawn is known to give back: another time (`on a
   * short rest`), `special`, or no amount in the note. Named rather than guessed
   * at, because a few items *lose* their charges at dawn.
   */
  left: InventoryItem[]
}

/** What dawn gives back to a bag (MYDND-508). Items with nothing spent are in neither list. */
export function dawnPlan(
  items: readonly InventoryItem[],
  magicItemOf: (item: InventoryItem) => Pick<MagicItemRow, 'charges' | 'recharge' | 'rechargeAmount'> | null,
): DawnPlan {
  const plan: DawnPlan = { recharge: [], left: [] }
  for (const item of items) {
    const row = magicItemOf(item)
    const max = row ? chargeCount(row) : null
    const used = Math.min(max ?? 0, item.charges_used ?? 0)
    if (!row || max === null || used <= 0) continue
    const amount = row.recharge?.trim().toLowerCase() === 'dawn' ? dawnAmount(row.rechargeAmount, max) : null
    if (amount === null) plan.left.push(item)
    else plan.recharge.push({ item, amount })
  }
  return plan
}

/** `3`, `1d6+1`, or the whole pool for `all`; null where the note does not say. One use a day needs no amount. */
function dawnAmount(written: string | null, max: number): number | string | null {
  const text = (written ?? '').replace(/\s+/g, '')
  if (text === '') return max === 1 ? 1 : null
  if (/^all$/i.test(text)) return max
  if (/^\d+$/.test(text)) return Number(text)
  return isRollable(text) ? text : null
}
