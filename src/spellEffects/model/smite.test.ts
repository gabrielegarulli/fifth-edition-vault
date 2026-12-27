import { describe, expect, it } from 'vitest'

import { spellCastSpec } from './condition'
import { addsToAttack, creatureTypeAmong, extraAgainst, typeFromStatblock, withMoreDice } from './smite'

const BANE =
  'The target takes an extra 2d8 Radiant damage from the attack. The damage increases by 1d8 if the target is a Fiend or an Undead.'

describe('extra damage on a strike that already hit (MYDND-417)', () => {
  it('is read from the words, and not from extra damage of any other kind', () => {
    expect(addsToAttack(BANE)).toBe(true)
    expect(addsToAttack('If you deal damage to the target with an attack roll or a spell, the target takes an extra 1d8 Necrotic damage.')).toBe(false)
    expect(addsToAttack('The first time each turn the target takes damage of the chosen type, the target takes an extra 2d6 damage of that type.')).toBe(false)
  })

  it('casts a smite with no condition at one target, its damage landing with no save', () => {
    expect(spellCastSpec(BANE, 'Gleaming Smite')).toEqual({
      trigger: 'cast',
      save: null,
      halfOnSave: false,
      conditions: [],
      damage: 'always',
      strike: true,
      against: { dice: '1d8', types: ['fiend', 'undead'] },
    })
  })

  it('leaves a save that comes on later turns off the cast', () => {
    expect(
      spellCastSpec(
        'As you hit the target, it takes an extra 1d6 Fire damage from the attack. At the start of each of its turns until the spell ends, the target takes 1d6 Fire damage and then makes a Constitution saving throw. On a failed save, the spell continues.',
        'Kindling Smite',
      ),
    ).toEqual({ trigger: 'cast', save: null, halfOnSave: false, conditions: [], damage: 'always', strike: true })
  })

  it('leaves alone extra damage that is one option of several', () => {
    const note = [
      'This spell speeds or slows an attack (see the chosen effect below).',
      '',
      '**Speed.** The target takes an extra 2d6 damage from the attack.',
      '',
      '**Slow.** Reduce the damage the target takes by 2d6.',
    ].join('\n')
    expect(addsToAttack(note)).toBe(true)
    expect(spellCastSpec(note, 'Speed or Slow')).toBeNull()
  })

  it('reads one creature type as well as two, and none where the note names none', () => {
    expect(extraAgainst('The damage increases by 1d8 if the target is a Celestial.')).toEqual({ dice: '1d8', types: ['celestial'] })
    expect(extraAgainst('The damage increases by 1d8 for each spell slot level above 1.')).toBeNull()
  })
})

describe('whether a creature is one of the types (MYDND-417)', () => {
  const TYPES = ['fiend', 'undead']

  it.each([
    ['undead', 'undead'],
    ['Fiend (Demon)', 'fiend'],
    ['swarm of Tiny undead', 'undead'],
    ['swarm of Tiny Fiends', 'fiend'],
    ['fiend or undead', 'fiend'],
    ['humanoid', null],
    ['humanoid (undead hunter)', null],
    ['celestial or fiend', null],
    ['fiend or celestial', null],
    ['', null],
  ])('%s is %s', (written, found) => {
    expect(creatureTypeAmong([written], TYPES)).toBe(found)
  })

  it("takes the statblock's word where the frontmatter's type is no creature's", () => {
    expect(typeFromStatblock('---\ntype: npc\n---\n```statblock\nsize: Medium\ntype: "Undead"\n```')).toBe('Undead')
    expect(typeFromStatblock('type: undead')).toBeNull()
    expect(creatureTypeAmong(['npc', 'Undead'], TYPES)).toBe('undead')
  })
})

it.each([
  ['2d8', '1d8', '3d8'],
  ['4d8+2', '1d8', '5d8+2'],
  ['2d6', '1d8', '2d6+1d8'],
])('%s and %s more is %s (MYDND-417)', (formula, more, all) => {
  expect(withMoreDice(formula, more)).toBe(all)
})
