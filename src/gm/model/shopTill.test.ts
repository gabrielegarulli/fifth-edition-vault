import { describe, expect, it } from 'vitest'

import { reconcileTill, type TillLine } from './shopTill'

const ringLine = (quantity = 5): TillLine => ({
  key: 'buy:magic:ring-of-protection',
  kind: 'buy',
  name: 'Ring of Protection',
  unitCp: 1000000,
  quantity,
  item: {
    kind: 'magic',
    id: 'ring-of-protection',
    name: 'Ring of Protection',
    row: { rarity_id: 'rare' },
  },
})

const rationsLine = (quantity = 5): TillLine => ({
  key: 'buy:mundane:rations',
  kind: 'buy',
  name: 'Rations',
  unitCp: 50,
  quantity,
  item: {
    kind: 'mundane',
    id: 'rations',
    name: 'Rations',
    costCp: 50,
  },
})

const sellLine = (quantity = 2): TillLine => ({
  key: 'sell:row-1',
  kind: 'sell',
  name: 'Longsword',
  unitCp: 750,
  quantity,
  itemId: 'row-1',
})

describe('reconcileTill (MYDND-364, MYDND-371)', () => {
  it('drops the lines that went through and keeps the rest whole', () => {
    // Settle stopped on the ring line: each trade is one write, so that line
    // changed nothing, and it and the rations wait for the retry as they were.
    const prev = [sellLine(1), ringLine(5), rationsLine(2)]
    const next = reconcileTill(prev, new Set(['sell:row-1']))
    expect(next).toEqual([ringLine(5), rationsLine(2)])
  })

  it('empties the till when every line went through', () => {
    const prev = [sellLine(2), rationsLine(5)]
    expect(reconcileTill(prev, new Set(prev.map(l => l.key)))).toEqual([])
  })
})
