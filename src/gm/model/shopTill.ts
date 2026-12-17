// Pure shop till types, labels, and what Settle leaves in the till (MYDND-364, MYDND-371).

import type { ShopItem } from '../store/shop'

export interface TillLine {
  key: string
  kind: 'buy' | 'sell'
  name: string
  /** Per unit, as quoted — the trade itself re-prices through the state layer. */
  unitCp: number
  quantity: number
  item?: ShopItem
  itemId?: string
}

export const isCustomService = (line: TillLine): boolean =>
  line.kind === 'buy' && line.item?.kind === 'custom' && !line.item.addToInventory

export const tillChipVerb = (line: TillLine): string =>
  line.kind === 'sell' ? 'Sell' : isCustomService(line) ? 'Pay' : 'Buy'

export const tillPhrase = (line: TillLine): string =>
  `${line.kind === 'sell' ? 'sold' : isCustomService(line) ? 'paid for' : 'bought'} ${line.quantity > 1 ? `${line.quantity} × ` : ''}${line.name}`

/**
 * The till after Settle finishes or stops at a failure: the lines that went
 * through leave it, and the rest stay, as they were.
 *
 * Each trade is one write since MYDND-371, so a line either went through whole
 * or changed nothing: there is no partly delivered or partly paid line to keep
 * (MYDND-364 had to reconcile those, when a trade was two writes or more).
 */
export function reconcileTill(prev: readonly TillLine[], completedKeys: ReadonlySet<string>): TillLine[] {
  return prev.filter(line => !completedKeys.has(line.key))
}
