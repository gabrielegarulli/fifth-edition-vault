import { describe, expect, it } from 'vitest'

import { initiativeMod, initiativePassiveShift, monsterInitiative } from './monsterInitiative'

describe('initiativeMod', () => {
  it('reads the modifier, not the bracketed passive score', () => {
    // The whole hazard: 17 is the *passive* initiative. Rolling `1d20+17` for a
    // creature with +7 is a ten-point error that looks completely plausible.
    expect(initiativeMod('+7 (17)')).toBe(7)
  })

  it('reads a negative one, which 31 notes write', () => {
    expect(initiativeMod('-2 (8)')).toBe(-2)
  })

  it('takes a bare number', () => {
    expect(initiativeMod(3)).toBe(3)
  })

  it('answers null rather than NaN or 0 for something it cannot read', () => {
    expect(initiativeMod(undefined)).toBeNull()
    expect(initiativeMod('')).toBeNull()
    expect(initiativeMod('varies')).toBeNull()
  })
})

describe('initiativePassiveShift', () => {
  it('is the 5 that Advantage adds to a passive score, or Disadvantage takes', () => {
    expect(initiativePassiveShift('+2 (17)')).toBe(5)
    expect(initiativePassiveShift('-1 (4)')).toBe(-5)
  })

  it('is 0 for a plain block, a missing bracket and a passive that is neither', () => {
    expect(initiativePassiveShift('+7 (17)')).toBe(0)
    expect(initiativePassiveShift('+7')).toBe(0)
    expect(initiativePassiveShift(7)).toBe(0)
    expect(initiativePassiveShift('+2 (15)')).toBe(0)
    expect(initiativePassiveShift(undefined)).toBe(0)
  })
})

describe('monsterInitiative', () => {
  const stats = [10, 16, 10, 10, 10, 10]

  it('reads the written line before the scores', () => {
    expect(monsterInitiative({ initiative: '+7 (17)', stats })).toEqual({ mod: 7, mode: null })
    expect(monsterInitiative({ initiative: '+0 (10)', stats })).toEqual({ mod: 0, mode: null })
  })

  it('falls back to the Dexterity modifier with no line', () => {
    expect(monsterInitiative({ stats })).toEqual({ mod: 3, mode: null })
    expect(monsterInitiative({ initiative: '', stats: [10, 7, 10, 10, 10, 10] })).toEqual({ mod: -2, mode: null })
  })

  it('reads Advantage and Disadvantage off the passive score', () => {
    expect(monsterInitiative({ initiative: '+2 (17)', stats })).toEqual({ mod: 2, mode: 'advantage' })
    expect(monsterInitiative({ initiative: '+2 (7)', stats })).toEqual({ mod: 2, mode: 'disadvantage' })
  })

  it('has no modifier for a block with neither, or no block', () => {
    expect(monsterInitiative({})).toEqual({ mod: null, mode: null })
    expect(monsterInitiative({ stats: [10, 16] })).toEqual({ mod: null, mode: null })
    expect(monsterInitiative(null)).toEqual({ mod: null, mode: null })
  })
})
