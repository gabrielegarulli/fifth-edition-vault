import { describe, expect, it } from 'vitest'

import type { ClassFence, ItemFence } from '../../../compendium'
import { blankDraft } from '../draft'
import { FIGHTER, WARLOCK, ctx, pickClass } from './__fixtures__/classes'
import { canMaster, masteryCountFor, masteryOf, masteryWeaponOf } from './masteries'
import { featOffers } from './prerequisites'

describe('a weapon mastery', () => {
  it('reads a mastery off the weapon fence, and none off a weapon without one', () => {
    expect(masteryOf({ mastery: 'Sap' })).toBe('Sap')
    expect(masteryOf({ mastery: '  ' })).toBeNull()
    expect(masteryOf(null)).toBeNull()
  })
})

describe('how many weapons a character masters', () => {
  const PALADIN: ClassFence = { ...FIGHTER, name: 'Paladin', data: { weaponMasteryProgression: [2, 2, 2, 2, 2] } }

  it('adds up what each class gives (MYDND-408)', () => {
    const draft = pickClass(pickClass(blankDraft(), 0, 'fighter', FIGHTER, 4), 1, 'paladin', PALADIN, 1)
    expect(masteryCountFor(draft, [ctx(0, 'fighter', FIGHTER), ctx(1, 'paladin', PALADIN)])).toBe(6)
  })

  it('counts nothing for a class without the feature', () => {
    const draft = pickClass(pickClass(blankDraft(), 0, 'fighter', FIGHTER, 1), 1, 'warlock', WARLOCK, 5)
    expect(masteryCountFor(draft, [ctx(0, 'fighter', FIGHTER), ctx(1, 'warlock', WARLOCK)])).toBe(3)
  })
})

describe('which weapons a character may master', () => {
  const weapon = (name: string, weaponCategory: string | null, fence: ItemFence = {}, itemType = 'Melee Weapon') => {
    const out = masteryWeaponOf({ id: name.toLowerCase(), name, itemType, weaponCategory }, { damage: '1d8', mastery: 'Sap', ...fence })
    if (!out) throw new Error(`${name} names no mastery`)
    return out
  }
  const CLUB = weapon('Club', 'simple')
  const LONGSWORD = weapon('Longsword', 'martial', { properties: ['Versatile'] })
  const RAPIER = weapon('Rapier', 'martial', { properties: ['Finesse'] })
  const SCIMITAR = weapon('Scimitar', 'martial', { properties: ['Finesse', 'Light'] })
  const ALL = [CLUB, LONGSWORD, RAPIER, SCIMITAR]

  /** The names a class of these weapon proficiencies is offered. */
  const offered = (weapons: string[] | undefined, extra: Partial<ClassFence> = {}): string[] => {
    const fence: ClassFence = {
      ...FIGHTER,
      name: 'Tested',
      data: { ...FIGHTER.data, ...(weapons ? { startingProficiencies: { weapons } } : {}) },
      ...extra,
    }
    const draft = pickClass(blankDraft(), 0, 'tested', fence, 1)
    const { training } = featOffers(draft, { contexts: [ctx(0, 'tested', fence)], race: null, feats: [] }, { species: [], feats: [] })(null)
    return ALL.filter(w => canMaster(training, w)).map(w => w.name)
  }

  it('offers only the weapons its class trains', () => {
    expect(offered(['simple weapons'])).toEqual(['Club'])
    expect(offered(['simple weapons', 'martial weapons'])).toEqual(['Club', 'Longsword', 'Rapier', 'Scimitar'])
  })

  it("reads the Rogue's Finesse or Light as either one", () => {
    expect(offered(['simple weapons', 'Martial weapons that have the Finesse or Light property'])).toEqual(['Club', 'Rapier', 'Scimitar'])
  })

  it('counts training a feature gives, not the class list alone', () => {
    const features: ClassFence['features'] = [
      { name: 'Martial Training', level: 1, data: { effects: [{ type: 'weapon_proficiency', category: 'martial' }] } },
    ]
    expect(offered(['simple weapons'], { features })).toEqual(['Club', 'Longsword', 'Rapier', 'Scimitar'])
  })

  it('hides nothing when the notes do not say, say it in words nothing reads, or are not read yet', () => {
    expect(offered(undefined)).toHaveLength(4)
    expect(offered(['simple weapons', 'Martial weapons that lack the Two-Handed property'])).toHaveLength(4)
    expect(ALL.every(w => canMaster(null, w))).toBe(true)
  })

  it('has nothing to offer for a weapon that names no mastery', () => {
    expect(masteryWeaponOf({ id: 'net', name: 'Net', itemType: 'Ranged Weapon', weaponCategory: 'martial' }, {})).toBeNull()
  })
})
