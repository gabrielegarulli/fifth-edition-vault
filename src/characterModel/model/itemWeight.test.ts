import { describe, expect, it } from 'vitest'

import { bagWeight, type WeighedCatalogs } from './itemWeight'

const ITEMS: Record<string, { name: string; weight: number | null }> = {
  longsword: { name: 'Longsword', weight: 3 },
  arrow: { name: 'Arrow', weight: 0.05 },
  net: { name: 'Net', weight: null },
}
const MAGIC: Record<string, { name: string; weight: number | null }> = {
  'longsword-1': { name: 'Longsword +1', weight: null },
  'bag-of-holding': { name: 'Bag of Holding', weight: 5 },
}
const CATALOGS: WeighedCatalogs = { items: { byId: id => ITEMS[id] }, magicItems: { byId: id => MAGIC[id] } }

describe('bagWeight', () => {
  it('weighs each row by how many it holds', () => {
    const rows = [
      { id: 'a', quantity: 2, content_item_id: 'longsword' },
      { id: 'b', quantity: 1, magic_item_id: 'bag-of-holding' },
    ]
    expect(bagWeight(rows, CATALOGS)).toEqual({ pounds: 11, unweighed: 0 })
  })

  it('weighs a magic weapon as the weapon it is', () => {
    const rows = [{ id: 'a', quantity: 1, magic_item_id: 'longsword-1', base_content_item_id: 'longsword' }]
    expect(bagWeight(rows, CATALOGS)).toEqual({ pounds: 3, unweighed: 0 })
  })

  it('counts the rows no note weighs, and never as nothing', () => {
    const rows = [
      { id: 'a', quantity: 3, content_item_id: 'net' },
      { id: 'b', quantity: 1, custom_name: 'A strange idol' },
      { id: 'c', quantity: 0, content_item_id: 'net' },
    ]
    expect(bagWeight(rows, CATALOGS)).toEqual({ pounds: 0, unweighed: 2 })
  })

  it('gives a clean number for twenty arrows and three', () => {
    expect(bagWeight([{ id: 'a', quantity: 23, content_item_id: 'arrow' }], CATALOGS).pounds).toBe(1.15)
  })
})
