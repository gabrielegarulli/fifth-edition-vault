import { describe, expect, it } from 'vitest'
import { spellDice } from '../spellDice'

/**
 * What a higher slot adds to a spell's own roll. The same cases as
 * `dnd-rules-engine`'s `tests/spellDice.test.ts`, because the two files are
 * copies: change one, change the other.
 */
describe('spellDice, the growth of the held dice', () => {
  const higher = (text: string) => [{ type: 'entries', name: 'Using a Higher-Level Spell Slot', entries: [text] }]

  // MYDND-448: most books write the growth as plain dice, or scale two rolls at once.
  /** `[upcast_dice, upcast_every]` of a spell with these texts. */
  const growth = (entries: string, higherText: string) => {
    const out = spellDice({ entries: [entries], entriesHigherLevel: higher(higherText) })
    return [out.upcast_dice, out.upcast_every]
  }

  it('Conjure Elemental, Acid Arrow, Storm Sphere: a tag that scales two rolls grows the held one', () => {
    expect(growth(
      "… takes {@damage 8d8} damage of the spirit's type … takes {@damage 4d8} damage …",
      'The damage increases by {@scaledamage 8d8;4d8|5-9|1d8} for each spell slot level above 5.',
    )).toEqual(['1d8', undefined])
    expect(growth(
      '… {@damage 4d4} Acid damage and {@damage 2d4} Acid damage at the end of its next turn.',
      'The damage (both initial and later) increases by {@scaledamage 4d4;2d4|2-9|1d4} for each spell slot level above 2.',
    )).toEqual(['1d4', undefined])
    expect(growth(
      '… take {@damage 2d6} bludgeoning damage … takes {@damage 4d6} lightning damage.',
      '… the damage for each of its effects increases by {@scaledamage 2d6;4d6|4-9|1d6} for each slot level above 4th.',
    )).toEqual(['1d6', undefined])
  })

  it('plain dice: @damage, @dice, bare dice, and a sentence that raises something else first', () => {
    const eruption = '… {@damage 3d8} Fire damage on a failed save …'
    expect(growth(eruption, 'The damage increases by {@damage 1d8} for each spell slot level above 2.')).toEqual(['1d8', undefined])
    expect(growth(eruption, 'The damage increases by {@dice 1d8} for each spell slot level above 2.')).toEqual(['1d8', undefined])
    expect(growth(eruption, '… the distance you can move increases by 10 feet, and the damage increases by {@dice 1d8}, for each slot level above 2nd.')).toEqual(['1d8', undefined])
    // Eelskin (HGMH) writes neither tag, and steps by two.
    expect(growth('… {@damage 1d8} lightning damage …', '… the damage increases by 1d8 per two slot levels above 2nd.')).toEqual(['1d8', 2])
  })

  it("Rain of Fire: a named type that is the held dice's grows them", () => {
    expect(growth('… {@damage 3d8} Fire damage … deals {@damage 1d6} Necrotic damage …', 'The Fire damage increases by {@damage 1d8} for each spell slot level above 3.')).toEqual(['1d8', undefined])
  })

  it("Tranquility, Vampiric Blood, Wind Strike: 'additional' and 'extra' dice of the same kind", () => {
    const heal = '… to regain {@variantrule Hit Points|XPHB} equal to {@dice 2d8} plus your spellcasting ability modifier.'
    expect(growth(heal, 'Creatures regain {@dice 1d8} additional {@variantrule Hit Points|XPHB} for each spell slot level above 6.')).toEqual(['1d8', undefined])
    expect(growth('whenever you regain {@variantrule Hit Points|XPHB}, you regain an extra {@dice 1d6} …', 'The additional healing increases by {@dice 1d6} for each spell slot level above 1.')).toEqual(['1d6', undefined])
    expect(growth('… an extra {@damage 1d8} thunder damage.', '… each attack deals an extra {@dice 1d8} thunder damage on a hit, for each slot level above 2nd.')).toEqual(['1d8', undefined])
  })

  it("White Water Wall: 'every two levels' said of something else does not slow the damage", () => {
    expect(growth(
      '… {@damage 3d10} Bludgeoning damage …',
      'The damage increases by {@damage 1d10} for each spell slot level above 5. The size of creature that can be pulled increases by one for each two spell slot levels above 5.',
    )).toEqual(['1d10', undefined])
    // The same in a tag's sentence.
    expect(growth(
      '… {@damage 3d10} Bludgeoning damage …',
      'The damage increases by {@scaledamage 3d10|5-9|1d10} for each spell slot level above 5. It pulls one size larger for every two slot levels above 5.',
    )).toEqual(['1d10', undefined])
  })

  it("a growth that is not the held dice's is left off", () => {
    const none = (entries: string, higherText: string) => expect(growth(entries, higherText)).toEqual([undefined, undefined])
    // Ice Knife: the Cold explosion, by a tag and by plain dice.
    const iceKnife = '… {@damage 1d10} Piercing damage … take {@damage 2d6} Cold damage.'
    none(iceKnife, 'The Cold damage increases by {@scaledamage 2d6|1-9|1d6} for each spell slot level above 1.')
    none('… {@damage 1d6} Piercing damage … take {@damage 2d6} Cold damage.', 'The Cold damage increases by {@damage 1d6} for each spell slot level above 1.')
    // Corrupting Ichor: the later damage. The same die, so only the words tell.
    none('… {@damage 2d8} Necrotic damage … {@damage 1d8} Necrotic damage at the start of each of its turns …', "The damage at the start of the target's next turn increases by {@dice 1d8} for each spell slot level above 1.")
    // Dark Sacrament: the first tag is a later blessing's 1d4, not the 4d8 that grows.
    none('… roll the dice plus {@dice 4d8} … an extra {@damage 1d4} Radiant damage.', 'The initial damage increases by {@dice 1d8} for each spell slot level above 4.')
    // Elemental Exhalation: the first tag burns later; the spell's 5d6 is the one that grows.
    none('… takes {@damage 2d6} Fire damage at the end of its next turn. … takes {@damage 5d6} damage of the chosen type.', 'The damage increases by {@dice 1d6} for each spell slot level above 3.')
    // Hardlight Blaster: Lightning added to Force.
    none('… {@damage 3d6} force damage.', '… you deal an additional {@damage 1d6} lightning damage for each slot level above 1st.')
    // Shadow Blade: a new total at some slots, not a step.
    none('… {@damage 2d8} psychic damage …', '… using a 3rd- or 4th-level spell slot, the damage increases to {@damage 3d8}.')
    // Something else grows by dice.
    none('… {@damage 2d6} fire damage …', 'The damage reduction increases by {@dice 1d6} for each spell slot level above 1.')
    none('… {@damage 2d6} fire damage …', 'The number of rounds increases by {@dice 1d6} for each spell slot level above 1.')
    // Not by the slot.
    none('… {@damage 2d6} fire damage …', 'The damage increases by {@dice 1d6} if the target is wet.')
  })

  it('a lone roll that lands each turn still grows: Bloodletter', () => {
    expect(growth('… {@damage 2d6} Necrotic damage at the start of each of its turns.', 'The damage increases by {@dice 1d6} for each spell slot above 2.')).toEqual(['1d6', undefined])
  })

  it("two kinds keep a tag's growth when no sentence says 'increases by'", () => {
    const out = spellDice({
      entries: ['… {@damage 3d8} cold damage and {@damage 1d8} fire damage …'],
      entriesHigherLevel: higher('Add {@scaledamage 3d8|2-9|1d8} for each slot level above 2nd.'),
    })
    expect([out.upcast_dice, out.extra_upcast_dice]).toEqual(['1d8', undefined])
  })
})
