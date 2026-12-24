import { describe, expect, it } from 'vitest'

import type { MonsterRow } from '../../../compendium/model/monsters'
import type { Sheet } from './sheet'
import { beastForms, druidLevel, formFromStatblock, statblockFlies, wildShapeRules } from './wildShape'

const m = (id: string, cr: number | null, creatureType: string, moves: MonsterRow['moves'] = []): MonsterRow =>
  ({ id, name: id, cr, creatureType, moves, path: `bestiary/${id}.md` }) as MonsterRow

describe('Wild Shape on the sheet (MYDND-51)', () => {
  it('reads the leading AC and walking speed off a statblock fence', () => {
    expect(
      formFromStatblock(
        { id: 'wolf', name: 'Wolf', cr: 0.25 },
        { ac: '13 (natural armor)', speed: '40 ft., climb 30 ft.' },
      ),
    ).toEqual({
      id: 'wolf',
      name: 'Wolf',
      cr: 0.25,
      ac: 13,
      walkSpeed: 40,
    })
    expect(formFromStatblock({ id: 'x', name: 'X', cr: null }, null)).toMatchObject({ ac: null, walkSpeed: null })
  })

  // MYDND-400. The lines are as Lore, the monster builder and a hand write them.
  it.each([
    ['40 ft., Climb 40 ft.', 40],
    ['40 ft. fly 40 ft. (hover)', 40],
    ['Walk 30 ft., Swim 40 ft.', 30],
    ['Swim 40 ft., 10 ft.', 10],
    ['30 feet', 30],
    ['30', 30],
    [30, 30],
    ['0 ft., Swim 50 ft.', 0],
    ['Swim 40 ft.', 0],
    ['Fly 50 ft. (hover)', 0],
    ["Climb or Fly 20 ft. (DM's choice)", 0],
    ['', null],
    ['varies', null],
    [undefined, null],
  ])('reads the walk of %j as %j', (speed, walkSpeed) => {
    const fence = { speed } as Parameters<typeof formFromStatblock>[1]
    expect(formFromStatblock({ id: 'x', name: 'X', cr: 0 }, fence).walkSpeed).toBe(walkSpeed)
  })

  it('sees a Fly Speed in the statblock', () => {
    expect(statblockFlies({ speed: '10 ft., Fly 40 ft.' })).toBe(true)
    expect(statblockFlies({ speed: "20 ft., Climb or Fly 20 ft. (DM's choice)" })).toBe(true)
    expect(statblockFlies({ speed: '20 ft., Swim 80 ft.' })).toBe(false)
    expect(statblockFlies(null)).toBe(false)
  })

  it('offers beasts at or under the cap, weakest first', () => {
    const rows = [
      m('wolf', 0.25, 'Beast'),
      m('brown-bear', 1, 'beast'),
      m('cat', 0, 'Beast'),
      m('goblin', 0.25, 'Humanoid'),
    ]
    expect(beastForms(rows, 0.25, true).map(r => r.id)).toEqual(['cat', 'wolf'])
    expect(beastForms(rows, null, true)).toEqual([])
  })

  it('leaves out a form with a Fly Speed until the Druid can fly', () => {
    const rows = [m('eagle', 0, 'beast', ['fly']), m('crab', 0, 'beast', ['swim']), m('cat', 0, 'beast')]
    expect(beastForms(rows, 1, false).map(r => r.id)).toEqual(['cat', 'crab'])
    expect(beastForms(rows, 1, true).map(r => r.id)).toEqual(['cat', 'crab', 'eagle'])
  })

  it('takes the Druid level from the hit-die lines', () => {
    const sheet = {
      hit_dice: [
        { label: 'Druid', formula: '4d8' },
        { label: 'Fighter', formula: '1d10' },
      ],
    } as Sheet
    expect(druidLevel(sheet)).toBe(4)
    expect(druidLevel({ hit_dice: [] } as unknown as Sheet)).toBe(0)
  })

  // MYDND-284.
  describe('wildShapeRules', () => {
    const druid = (level: number, subclasses: string[]): Sheet =>
      ({
        hit_dice: [{ label: 'Druid', formula: `${level}d8` }],
        subclasses,
        abilities: [{ label: 'WIS', score: 16, mod: 3 }],
      }) as unknown as Sheet
    const wolf = { id: 'wolf', name: 'Wolf', cr: 0.25, ac: 13, walkSpeed: 40 }

    it('gives a Circle of the Moon Druid Circle Forms', () => {
      const rules = wildShapeRules(druid(6, ['Circle of the Moon']))
      expect(rules).toMatchObject({ level: 6, moon: true, cap: 2, tempHp: 18 })
      expect(rules.take(wolf)).toEqual({ ...wolf, ac: 16 })
      expect(rules.take({ ...wolf, ac: 18 }).ac).toBe(18)
    })

    it('lets a form fly from Druid 8, Circle of the Moon or not', () => {
      const canFly = (level: number, sub: string) => wildShapeRules(druid(level, [sub])).canFly
      expect([canFly(7, 'Circle of the Land'), canFly(8, 'Circle of the Land')]).toEqual([false, true])
      expect([canFly(7, 'Circle of the Moon'), canFly(8, 'Circle of the Moon')]).toEqual([false, true])
    })

    it('leaves any other Druid on the base rules', () => {
      const rules = wildShapeRules(druid(6, ['Circle of the Land']))
      expect(rules).toMatchObject({ level: 6, moon: false, cap: 0.5, tempHp: 6 })
      expect(rules.take(wolf)).toBe(wolf)
    })
  })
})
