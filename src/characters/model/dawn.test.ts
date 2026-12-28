import { describe, expect, it } from 'vitest'

import type { InventoryItem } from '../../characterModel'
import { dawnPlan } from './dawn'

type Row = { charges: number | string | null; recharge: string | null; rechargeAmount: string | null }
const plan = (row: Row | null, used = 3) => {
  const item = { id: 'a', quantity: 1, charges_used: used } as InventoryItem
  const { recharge, left } = dawnPlan([item], () => row as never)
  return recharge.length > 0 ? recharge[0].amount : left.length > 0 ? 'left' : 'nothing'
}
const dawn = (rechargeAmount: string | null, charges: number | string | null = 7): Row => ({ charges, recharge: 'dawn', rechargeAmount })

// The spellings are the ones the vault's notes hold.
describe('dawnPlan (MYDND-508)', () => {
  it.each([['1d6 + 1', '1d6+1'], ['1d4+2', '1d4+2'], ['3', 3], ['all', 7]])('reads %s', (written, amount) => {
    expect(plan(dawn(written))).toBe(amount)
  })

  it('gives back a once-a-day use, and guesses at nothing larger', () => {
    expect(plan(dawn(null, 1), 1)).toBe(1)
    // Some lose their charges at dawn, and their notes say so in prose only.
    expect(plan(dawn(null, 4))).toBe('left')
    expect(plan(dawn('half', 4))).toBe('left')
  })

  it.each(['restShort', 'special', 'dusk', '1d4 + 2', 'all'])('leaves %s, which is not dawn', recharge => {
    expect(plan({ charges: 7, recharge, rechargeAmount: null })).toBe('left')
  })

  it('says nothing about what is full, has no charges, or is not in the catalog', () => {
    expect(plan(dawn('3'), 0)).toBe('nothing')
    expect(plan(dawn('3', null))).toBe('nothing')
    expect(plan(null)).toBe('nothing')
  })
})
