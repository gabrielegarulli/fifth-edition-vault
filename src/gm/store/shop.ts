// The GM shop store: pricing, change-making, and buying/selling magic items,
// mundane gear, and custom priced line items (MYDND-11, MYDND-313).

import { formatCp } from '@vault/derive/currency.js'
import {
  canBeBought,
  inventorySellCp,
  magicItemBuyCp,
  unbuyableReason,
} from '@vault/derive/magicItemValue.js'
import type { MagicEconomy } from '@vault/derive/magicItemLadders.js'

import type { InventoryChange, InventoryCurrency, InventoryItem } from '../../characterModel'
import type { InventoryStore } from '../../characters'
import { hydrateRow, type InventoryCatalogs } from '../../characterModel'

/**
 * The shop — `buy_item` and `sell_item`, in JS.
 *
 * Two of the eleven RPCs MYDND-5 left for Phase 5. Single-player makes them
 * tractable for the reason the plan gives: there is no concurrency, so
 * read-modify-write on one file is acceptable where a transaction was required.
 *
 * ## Every price comes from `@vault/derive`
 *
 * `magicItemBuyCp`, `inventorySellCp`, `canBeBought` and `unbuyableReason` are
 * the authority, and `magicItemValue.js` says so explicitly — the plpgsql
 * `buy_item` and the JS had to agree because the anon key shipped in the web
 * app's bundle, so "a price the browser names is not a price". **Here there is
 * no server at all**, which does not make the client the authority so much as
 * make the shared library the only one. Nothing in this file computes a price.
 *
 * The world sells at twice what it pays, on either of the campaign's ladders
 * (`magicItemLadders.js`, MYDND-407), so
 * crafting an item and selling it loses three quarters of the craft cost, which
 * is what a middleman is for.
 *
 * **The campaign percentage reaches only the magic branch** (VAULT-42). A
 * campaign saying magic is cheap here has said nothing about rope and rations.
 *
 * ## Change-making moved down (MYDND-371)
 *
 * `spendCp`, `receiveCp` and `breakIntoCoins` are `characterModel/model/coins.ts`
 * now, so the inventory makes change inside its own write. They are re-exported
 * here for the callers that knew them as the shop's.
 */

export { breakIntoCoins, emptyCurrency, receiveCp, spendCp, type SpendResult } from '../../characterModel'

export interface MagicShopItem {
  kind?: 'magic'
  /** The magic-item catalog row's id — its note slug. */
  id: string
  name: string
  rarity?: string | null
  /** The shape `magicItemValue.js` reads: `rarity_id`, `value_cp`, `item_type`, `name`. */
  row: Record<string, unknown>
}

export interface MundaneShopItem {
  kind: 'mundane'
  /** The mundane-item catalog row's id — its note slug (`content_item_id`). */
  id: string
  name: string
  /** Catalog cost in copper (`cost_cp`), or null when the note carries no price. */
  costCp: number | null
}

export interface CustomShopItem {
  kind: 'custom'
  name: string
  /** Explicit unit price in copper. */
  priceCp: number
  /**
   * True for ad-hoc goods that land in `vault-inventory`; false for services
   * (inn stay, passage, spellcasting) that only deduct coin and log the trade.
   */
  addToInventory: boolean
}

export type ShopItem = MagicShopItem | MundaneShopItem | CustomShopItem

export interface BuyInput {
  characterPath: string
  item: ShopItem
  /** Units to buy. Defaults to 1. */
  quantity?: number
  /** The campaign's price ladder and percentage. Applies to magic items only. */
  economy?: MagicEconomy
  content?: InventoryCatalogs
}

export interface SellInput {
  characterPath: string
  itemId: string
  quantity?: number
  economy?: MagicEconomy
  content?: InventoryCatalogs
}

export interface ShopOutcome {
  ok: boolean
  /** User-visible, and a phrase rather than a code path. */
  error?: string
  /** What changed hands, in copper. */
  priceCp?: number
  currency?: InventoryCurrency
}

export interface Shop {
  /** What this item costs to buy here, or `null` when no shop can price it. */
  buyPrice(item: ShopItem, economy?: MagicEconomy): number | null
  /** Why it cannot be bought, or `null` when it can. */
  refusal(item: ShopItem): string | null
  /** What a character would be paid for one of their rows. */
  sellPrice(item: InventoryItem, economy?: MagicEconomy, content?: InventoryCatalogs): number | null
  buy(input: BuyInput): Promise<ShopOutcome>
  sell(input: SellInput): Promise<ShopOutcome>
}

const GONE = 'That item is no longer in the inventory.'
const EQUIPPED = 'Unequip it first — selling an equipped item would change the sheet.'

export function createShop(inventory: InventoryStore): Shop {
  const buyPrice = (item: ShopItem, economy?: MagicEconomy): number | null => {
    if (item.kind === 'mundane') {
      // Mundane goods sell at book `cost_cp` — never doubled and never scaled
      // by `magic_item_value_percent` (VAULT-42).
      return item.costCp != null && Number.isFinite(item.costCp) && item.costCp >= 0 ? Math.floor(item.costCp) : null
    }
    if (item.kind === 'custom') {
      return Number.isFinite(item.priceCp) && item.priceCp >= 0 ? Math.floor(item.priceCp) : null
    }
    return magicItemBuyCp(item.row, economy?.percent, economy?.ladder)
  }

  const refusal = (item: ShopItem): string | null => {
    if (item.kind === 'mundane') {
      return buyPrice(item) === null ? 'This item has no recorded price and cannot be bought.' : null
    }
    if (item.kind === 'custom') {
      if (!item.name.trim()) return 'Give this line a name before buying it.'
      if (buyPrice(item) === null) return 'Enter a valid price in coin.'
      return null
    }
    return canBeBought(item.row) ? null : ((unbuyableReason(item.row)) ?? 'This item cannot be bought.')
  }

  const sellPrice = (item: InventoryItem, economy?: MagicEconomy, content?: InventoryCatalogs): number | null => {
    // Hydrated first, because `inventorySellCp` reads the *embeds*
    // (`content_item.cost_cp`, `magic_item.rarity_id`) rather than the flat row
    // — the same shape PostgREST returned, which is why `hydrateRow` exists.
    const row = hydrateRow(item, content)
    return inventorySellCp(row, economy?.percent, economy?.ladder)
  }

  const buy = async (input: BuyInput): Promise<ShopOutcome> => {
    const no = refusal(input.item)
    if (no) return { ok: false, error: no }

    const unitCp = buyPrice(input.item, input.economy)
    if (unitCp === null) return { ok: false, error: 'This item has no price here.' }

    const quantity = Math.max(1, Math.floor(input.quantity ?? 1))
    const priceCp = unitCp * quantity
    const item = input.item

    // What lands in the pack. Two magic items stay two rows: each can carry its
    // own attunement, charges, or slot independently.
    const adds: InventoryChange[] =
      item.kind === 'mundane'
        ? [{ add: { content_item_id: item.id, name: item.name, quantity } }]
        : item.kind === 'custom'
          ? item.addToInventory
            ? [{ add: { name: item.name.trim(), quantity } }]
            : []
          : Array.from({ length: quantity }, () => ({ add: { magic_item_id: item.id, name: item.name, quantity: 1 } }))

    // The item and the money in **one** write (MYDND-371), against the purse as
    // it is then: the trade lands whole or not at all. It was two writes (N + 1
    // for magic), ordered so a failure left the party up, with MYDND-364's
    // reconciliation telling the till what had landed.
    const done = await inventory.apply(input.characterPath, {
      require: [
        {
          coin: priceCp,
          // Named in coins rather than copper: a shortfall of 1,250 means
          // nothing at a table and "12 gp 5 sp" means something.
          refuse: (short: number) => `Not enough coin — ${formatCp(short)} short of ${formatCp(priceCp)}.`,
        },
      ],
      changes: [...adds, { pay: priceCp }],
    })
    if (done.error !== null) return { ok: false, error: done.error }
    return { ok: true, priceCp, currency: done.inventory.currency }
  }

  const sell = async (input: SellInput): Promise<ShopOutcome> => {
    const { items } = await inventory.getInventory(input.characterPath)
    const item = items.find(i => i.id === input.itemId)
    if (!item) return { ok: false, error: GONE }

    // Selling something that is equipped would take it off the character
    // sideways — under the loadout system the slot *is* what puts it on the
    // sheet, so an item vanishing from a slot is an AC change nobody asked for.
    if (item.equipped || item.loadout_slot) return { ok: false, error: EQUIPPED }

    const unit = sellPrice(item, input.economy, input.content)
    if (unit === null) {
      return { ok: false, error: 'No shop can put a price on this — it has no recorded value.' }
    }

    const quantity = Math.max(1, Math.min(item.quantity, Math.floor(input.quantity ?? 1)))
    const priceCp = unit * quantity

    // The money and the item in one write, checked against the row as it is
    // then (MYDND-371): a stack that shrank, or was put on, since the read
    // above refuses rather than writing the quantity read here.
    const done = await inventory.apply(input.characterPath, {
      require: [
        {
          item: item.id,
          quantity,
          unworn: true,
          refuse: (have, row) => (!row ? GONE : have < quantity ? `Only ${have} left to sell.` : EQUIPPED),
        },
      ],
      changes: [{ remove: { item: item.id, quantity } }, { receive: priceCp }],
    })
    if (done.error !== null) return { ok: false, error: done.error }
    return { ok: true, priceCp, currency: done.inventory.currency }
  }

  return { buyPrice, refusal, sellPrice, buy, sell }
}
