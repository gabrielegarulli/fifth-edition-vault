import { describe, expect, it } from 'vitest'

import { spellResolution } from './spellResolution'

describe('spellResolution', () => {
  it('reads the save a spell asks for', () => {
    expect(
      spellResolution('Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save.'),
    ).toEqual({ attack: false, saves: ['DEX'] })
  })

  it('reads a spell attack, one or several', () => {
    expect(spellResolution('Make a ranged spell attack against one creature or object within range.')).toEqual({ attack: true, saves: [] })
    expect(spellResolution('Make two spell attack rolls directed at one target.').attack).toBe(true)
  })

  it('reads both from a spell that has both (Ice Knife)', () => {
    expect(
      spellResolution('Make a ranged spell attack against the target. The target and each creature within 5 feet of it must succeed on a Dexterity saving throw.'),
    ).toEqual({ attack: true, saves: ['DEX'] })
  })

  it('lists each save once, in order, and both halves of a choice', () => {
    expect(
      spellResolution('It must make a Strength or Dexterity saving throw. At the end of its turn it makes a Wisdom saving throw, then another Strength saving throw.').saves,
    ).toEqual(['STR', 'DEX', 'WIS'])
  })

  it('leaves out a save the spell helps with', () => {
    expect(spellResolution('The target has Advantage on Dexterity saving throws.').saves).toEqual([])
    expect(spellResolution('Whenever a target makes a saving throw, it adds 1d4.').saves).toEqual([])
  })

  it("leaves out a save that is not against the spell", () => {
    expect(spellResolution('It makes an Intelligence saving throw. It subtracts 1d6 from any Constitution saving throw to maintain Concentration.').saves).toEqual(['INT'])
    expect(spellResolution('an effect that allows it to make a Dexterity saving throw to take only half damage').saves).toEqual([])
  })

  it('does not call a weapon attack, or the words alone, a spell attack', () => {
    expect(spellResolution('Make a melee attack with it against one creature.').attack).toBe(false)
    expect(spellResolution('The target has Disadvantage on spell attack rolls.').attack).toBe(false)
  })

  it("mends a PDF's line-end hyphen", () => {
    expect(spellResolution('Each creature must make a Dexteri- ty saving throw.').saves).toEqual(['DEX'])
  })

  it('is empty for a note with no prose', () => {
    expect(spellResolution('')).toEqual({ attack: false, saves: [] })
  })
})
