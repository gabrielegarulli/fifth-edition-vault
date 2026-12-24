import { describe, expect, it } from 'vitest'

import { sideOf, sizeRank, spaceRule } from './passing'

const foe = { side: 'opponents', size: 2, incapacitated: false }
const me = { side: 'players', size: 2 }

describe('whose space can be moved through (MYDND-409)', () => {
  it('blocks an enemy of about the same size', () => {
    expect(spaceRule(me, foe)).toBe('blocked')
    expect(spaceRule(me, { ...foe, size: 1 })).toBe('blocked')
    expect(spaceRule(me, { ...foe, size: 3 })).toBe('blocked')
  })

  it('lets one two sizes apart be passed as Difficult Terrain, either way', () => {
    expect(spaceRule(me, { ...foe, size: 4 })).toBe('difficult')
    expect(spaceRule({ ...me, size: 3 }, { ...foe, size: 1 })).toBe('difficult')
  })

  it('lets an Incapacitated one be passed as Difficult Terrain', () => {
    expect(spaceRule(me, { ...foe, incapacitated: true })).toBe('difficult')
  })

  it('makes an ally and a Tiny creature no obstacle at all', () => {
    expect(spaceRule(me, { ...foe, side: 'players' })).toBe('clear')
    expect(spaceRule(me, { ...foe, size: 0 })).toBe('clear')
    expect(spaceRule(me, { side: 'players', size: 4, incapacitated: true })).toBe('clear')
  })
})

describe("a creature's size", () => {
  it('is its note\'s, whatever the token was left at', () => {
    expect(sizeRank('Huge', 1)).toBe(4)
    expect(sizeRank('Tiny', undefined)).toBe(0)
  })

  it('is the token\'s where the note names none, or names several with it among them', () => {
    expect([0.75, 0.875, 1, 1.5, 2, 2.5].map(size => sizeRank(null, size))).toEqual([0, 1, 2, 3, 4, 5])
    expect(sizeRank('Small/Medium', 1)).toBe(2)
    expect(sizeRank('Medium/Small', 0.875)).toBe(1)
    expect(sizeRank('Huge/Gargantuan', 1)).toBe(4)
    expect(sizeRank('unusual', undefined)).toBe(2)
  })
})

describe('the side a token is on', () => {
  it('is the one the GM set, a named side of their own too', () => {
    expect(sideOf({ side: 'opponents', vision: { enabled: true } }, true)).toBe('opponents')
    expect(sideOf({ side: 'mercenaries' }, false)).toBe('mercenaries')
  })

  it('is otherwise the players\' for a character or a token that sees', () => {
    expect(sideOf({}, true)).toBe('players')
    expect(sideOf({ vision: { enabled: true } }, false)).toBe('players')
    expect(sideOf({ vision: { enabled: false } }, false)).toBe('opponents')
    expect(sideOf({ side: '' }, false)).toBe('opponents')
  })
})
