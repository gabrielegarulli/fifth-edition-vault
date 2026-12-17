// Change-making: paying a price out of a purse of four coins, and money coming in.

import { currencyToCp } from '@vault/derive/currency.js'

import type { InventoryCurrency } from './inventory'

/**
 * Coins, for the inventory's own write (MYDND-371).
 *
 * These were the shop's (`gm/store/shop.ts`, MYDND-11) and moved here so that
 * `inventory.apply` can make change **inside** the write, against the purse as
 * it is then: a price paid out of a purse read earlier wrote that purse's
 * coins back. `gm` and `crafting` re-export or import them from here.
 *
 * ## Change-making is the hard part, and it is here rather than in derive
 *
 * `vault_state.currency` stores `{pp, gp, sp, cp}` **independently — nothing
 * rolls up**, which is the schema's own decision and the reason `charCurrency`
 * reads four numbers rather than one. So spending is not subtraction: a 5 cp
 * purchase out of a purse holding one platinum piece has to break the coin.
 *
 * The rule below is what happens at a table: **pay from the smallest coins
 * first, break a larger one only when the smaller ones will not cover it, and
 * take the change.** That keeps the common case — paying 5 cp from 7 cp —
 * a plain decrement, and no purchase silently converts a purse it did not need
 * to touch.
 */

const DENOMINATIONS = [
  { key: 'cp' as const, cp: 1 },
  { key: 'sp' as const, cp: 10 },
  { key: 'gp' as const, cp: 100 },
  { key: 'pp' as const, cp: 1000 },
]

export const emptyCurrency = (): InventoryCurrency => ({ pp: 0, gp: 0, sp: 0, cp: 0 })

/**
 * The canonical breakdown of an amount of copper, for money *coming in*.
 *
 * **It never produces platinum.** A shop paying 2,000 copper hands over 20 gold,
 * not 2 platinum — platinum is treasure a party finds, not change a merchant
 * makes. Minting it here would quietly turn a party's spendable gold into coins
 * they then have to break to buy rations.
 */
export function breakIntoCoins(cp: number): InventoryCurrency {
  const total = Math.max(0, Math.floor(cp))
  return {
    pp: 0,
    gp: Math.floor(total / 100),
    sp: Math.floor((total % 100) / 10),
    cp: total % 10,
  }
}

export interface SpendResult {
  /** Per-denomination deltas to apply. Negative for coins handed over. */
  deltas: Partial<InventoryCurrency>
  /** Shortfall in copper. `0` when the purse covers it. */
  short: number
}

/**
 * What to subtract from a purse to pay `priceCp`.
 *
 * Smallest coins first, breaking a larger one only when the smaller ones will
 * not cover the rest — and crediting the overshoot back as change. Returns a
 * `short` rather than throwing, because "you cannot afford this" is a thing the
 * UI says and not an error.
 */
export function spendCp(currency: InventoryCurrency, priceCp: number): SpendResult {
  const price = Math.max(0, Math.floor(priceCp))
  const have = currencyToCp(currency)
  if (price === 0) return { deltas: {}, short: 0 }
  if (have < price) return { deltas: {}, short: price - have }

  const held: Record<string, number> = { ...currency }
  const spent: Record<string, number> = { pp: 0, gp: 0, sp: 0, cp: 0 }
  let remaining = price

  // Pass one: pay with coins that do not need breaking — every coin whose value
  // still fits inside what is owed.
  for (const d of DENOMINATIONS) {
    if (remaining <= 0) break
    const affordable = Math.min(held[d.key] ?? 0, Math.floor(remaining / d.cp))
    if (affordable <= 0) continue
    spent[d.key] += affordable
    held[d.key] -= affordable
    remaining -= affordable * d.cp
  }

  // Pass two: whatever is left is smaller than any coin still held, so one coin
  // has to be broken. The smallest one that covers it, so the change is least.
  if (remaining > 0) {
    const coin = DENOMINATIONS.find(d => d.cp >= remaining && (held[d.key] ?? 0) > 0)
    // `have >= price` guarantees one exists: if no single coin covered the
    // remainder, pass one would have spent more of the smaller ones.
    if (coin) {
      spent[coin.key] += 1
      const change = coin.cp - remaining
      remaining = 0
      const coins = breakIntoCoins(change)
      spent.gp -= coins.gp
      spent.sp -= coins.sp
      spent.cp -= coins.cp
    }
  }

  const deltas: Partial<InventoryCurrency> = {}
  for (const key of ['pp', 'gp', 'sp', 'cp'] as const) {
    if (spent[key] !== 0) deltas[key] = -spent[key]
  }
  return { deltas, short: remaining > 0 ? remaining : 0 }
}

/** What to add to a purse when money comes in. */
export function receiveCp(cp: number): Partial<InventoryCurrency> {
  const coins = breakIntoCoins(cp)
  const deltas: Partial<InventoryCurrency> = {}
  if (coins.gp) deltas.gp = coins.gp
  if (coins.sp) deltas.sp = coins.sp
  if (coins.cp) deltas.cp = coins.cp
  return deltas
}

/** A purse with `deltas` applied, no coin below zero. */
export function addCoins(currency: InventoryCurrency, deltas: Partial<InventoryCurrency>): InventoryCurrency {
  return {
    pp: Math.max(0, (currency.pp || 0) + (deltas.pp || 0)),
    gp: Math.max(0, (currency.gp || 0) + (deltas.gp || 0)),
    sp: Math.max(0, (currency.sp || 0) + (deltas.sp || 0)),
    cp: Math.max(0, (currency.cp || 0) + (deltas.cp || 0)),
  }
}
