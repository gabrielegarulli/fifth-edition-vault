import { describe, expect, it } from 'vitest'

import type { ItemRow, MagicItemRow } from '../../compendium'
import {
  customTillKey,
  mundaneShelfSub,
  parsePriceToCp,
  searchShopShelf,
  shelfPriceLabel,
} from './shopShelf'

function itemRow(over: Partial<ItemRow> & { id: string; name: string }): ItemRow {
  return {
    path: `items/${over.id}.md`,
    source: 'XPHB',
    itemType: 'Adventuring Gear',
    weaponCategory: null,
    costCp: 100,
    tags: [],
    scfType: null,
    weight: 1,
    packContents: [],
    damage: null,
    damageType: null,
    versatileDamage: null,
    range: null,
    properties: [],
    mastery: null,
    ac: null,
    strength: null,
    stealthDisadvantage: false,
    ...over,
  }
}

function magicRow(over: Partial<MagicItemRow> & { id: string; name: string }): MagicItemRow {
  return {
    path: `magic-items/${over.id}.md`,
    source: 'DMG',
    itemType: 'Wondrous Item',
    rarity: 'uncommon',
    requiresAttunement: false,
    attunementRestriction: null,
    valueCp: null,
    loadoutSlot: null,
    bearingCost: null,
    bearingBonus: null,
    cursed: false,
    setName: null,
    tags: [],
    craftComponent: null,
    craftCreatureType: null,
    baseItemType: null,
    image: null,
    wondrous: true,
    staff: false,
    sentient: false,
    weight: null,
    charges: null,
    recharge: null,
    rechargeAmount: null,
    bonusAc: null,
    bonusWeapon: null,
    bonusSavingThrow: null,
    bonusSpellAttack: null,
    casts: [],
    summary: null,
    ...over,
  }
}

describe('parsePriceToCp (MYDND-313)', () => {
  it('converts whole and exact-copper decimal amounts across coin units', () => {
    expect(parsePriceToCp('5', 'gp')).toBe(500)
    expect(parsePriceToCp('2.5', 'gp')).toBe(250)
    expect(parsePriceToCp('1.25', 'gp')).toBe(125)
    expect(parsePriceToCp('3', 'sp')).toBe(30)
    expect(parsePriceToCp('0.5', 'sp')).toBe(5)
    expect(parsePriceToCp('7', 'cp')).toBe(7)
    expect(parsePriceToCp('2', 'pp')).toBe(2000)
    expect(parsePriceToCp('0.1', 'pp')).toBe(100)
    expect(parsePriceToCp('  4  ', 'gp')).toBe(400)
  })

  it('rejects fractional copper, zero, negative, and non-numeric inputs', () => {
    expect(parsePriceToCp('1.5', 'cp')).toBeNull()
    expect(parsePriceToCp('1.234', 'gp')).toBeNull()
    expect(parsePriceToCp('0', 'gp')).toBeNull()
    expect(parsePriceToCp('-5', 'gp')).toBeNull()
    expect(parsePriceToCp('', 'gp')).toBeNull()
    expect(parsePriceToCp('abc', 'gp')).toBeNull()
    expect(parsePriceToCp('1e3', 'gp')).toBeNull()
    expect(parsePriceToCp('5gp', 'gp')).toBeNull()
  })
})

describe('shelfPriceLabel', () => {
  it('prints Free (or custom zero text) for 0 cp instead of copperLabel’s dash', () => {
    expect(shelfPriceLabel(0)).toBe('Free')
    expect(shelfPriceLabel(0, '0 cp')).toBe('0 cp')
    expect(shelfPriceLabel(null)).toBe('—')
    expect(shelfPriceLabel(500)).toBe('5 gp')
    expect(shelfPriceLabel(50)).toBe('5 sp')
    expect(shelfPriceLabel(5)).toBe('5 cp')
  })
})

describe('mundaneShelfSub', () => {
  it('names mundane goods with weapon category when present without duplicating it', () => {
    expect(mundaneShelfSub({ itemType: 'Melee Weapon', weaponCategory: 'martial' })).toBe(
      'Mundane · martial melee weapon',
    )
    expect(mundaneShelfSub({ itemType: 'Martial Weapon', weaponCategory: 'martial' })).toBe(
      'Mundane · martial weapon',
    )
    expect(mundaneShelfSub({ itemType: 'Adventuring Gear', weaponCategory: null })).toBe(
      'Mundane · adventuring gear',
    )
    expect(mundaneShelfSub({ itemType: null, weaponCategory: null })).toBe('Mundane · other')
  })
})

describe('searchShopShelf', () => {
  const ITEMS = [
    itemRow({ id: 'rations', name: 'Rations', costCp: 50 }),
    itemRow({ id: 'potion-of-healing', name: 'Potion of Healing', costCp: 5000 }),
    itemRow({ id: 'longsword', name: 'Longsword', itemType: 'Melee Weapon', weaponCategory: 'martial', costCp: 1500 }),
  ]
  const MAGIC = [
    magicRow({ id: 'potion-of-healing', name: 'Potion of Healing', itemType: 'Potion', rarity: 'common' }),
    magicRow({ id: 'ring-of-protection', name: 'Ring of Protection', itemType: 'Ring', rarity: 'rare' }),
    magicRow({ id: 'healing-elixir', name: 'Elixir of Healing', itemType: 'Potion', rarity: 'uncommon' }),
  ]

  it('waits for two characters before returning matches', () => {
    expect(searchShopShelf(ITEMS, MAGIC, '', 'all')).toEqual([])
    expect(searchShopShelf(ITEMS, MAGIC, 'p', 'all')).toEqual([])
  })

  it('searches across both catalogs in All mode, ranking exact and prefix matches first', () => {
    const found = searchShopShelf(ITEMS, MAGIC, 'potion of healing', 'all')
    expect(found.map(e => `${e.kind}:${e.row.id}`)).toEqual([
      'mundane:potion-of-healing',
      'magic:potion-of-healing',
    ])

    const healing = searchShopShelf(ITEMS, MAGIC, 'healing', 'all')
    expect(healing.map(e => `${e.kind}:${e.row.name}`)).toEqual([
      'magic:Elixir of Healing',
      'mundane:Potion of Healing',
      'magic:Potion of Healing',
    ])
  })

  it('narrows to gear or magic when filtered', () => {
    expect(searchShopShelf(ITEMS, MAGIC, 'potion', 'gear').map(e => e.kind)).toEqual(['mundane'])
    expect(searchShopShelf(ITEMS, MAGIC, 'potion', 'magic').map(e => e.kind)).toEqual(['magic'])
    expect(searchShopShelf(ITEMS, MAGIC, 'ring', 'gear')).toEqual([])
    expect(searchShopShelf(ITEMS, MAGIC, 'rations', 'magic')).toEqual([])
  })

  it('distinguishes custom till keys by inventory flag, price, and normalised name', () => {
    expect(customTillKey('Inn stay', 300, false)).toBe(customTillKey('  inn stay ', 300, false))
    expect(customTillKey('Inn stay', 300, false)).not.toBe(customTillKey('Inn stay', 300, true))
    expect(customTillKey('Inn stay', 300, false)).not.toBe(customTillKey('Inn stay', 400, false))
  })
})
