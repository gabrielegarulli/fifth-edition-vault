import { describe, expect, it } from 'vitest'

import type { SaveAbility } from './area'
import { hasEvasion, hasMagicResistance, targetSave } from './targetSave'

const statblock = (trait: string): string =>
  ['```statblock', 'name: Arcanaloth', 'traits:', `  - name: ${trait}`, '    desc: "…"', '```'].join('\n')

describe('the Magic Resistance trait (MYDND-403)', () => {
  it('is read off the statblock, quoted or not, on either line ending', () => {
    expect(hasMagicResistance(statblock('"Magic Resistance"'))).toBe(true)
    expect(hasMagicResistance(statblock('Magic Resistance'))).toBe(true)
    expect(hasMagicResistance(statblock('"Magic Resistance"').replaceAll('\n', '\r\n'))).toBe(true)
  })

  it('is not the two traits that do something else', () => {
    expect(hasMagicResistance(statblock('"Limited Magic Resistance"'))).toBe(false)
    expect(hasMagicResistance(statblock('"Greater Magic Resistance"'))).toBe(false)
  })

  it('is not a mention in the prose outside the fence', () => {
    expect(hasMagicResistance('- name: "Magic Resistance"')).toBe(false)
  })
})

describe('Evasion (MYDND-409)', () => {
  const sheet = (classes: string, level = 0): string => ['```charsheet', `classes: "${classes}"`, `level: ${level}`, '```'].join('\n')

  it('is a monster trait of that exact name', () => {
    expect(hasEvasion(statblock('"Evasion"'))).toBe(true)
    expect(hasEvasion(statblock('Evasion').replaceAll('\n', '\r\n'))).toBe(true)
    expect(hasEvasion(statblock('"Fey Evasion"'))).toBe(false)
    expect(hasEvasion('- name: "Evasion"')).toBe(false)
  })

  it('is a class feature from 7th level in that class, not of the character', () => {
    expect(hasEvasion(sheet('Rogue (Soulknife) 14', 14))).toBe(true)
    expect(hasEvasion(sheet('Monk 7', 7))).toBe(true)
    expect(hasEvasion(sheet('Monk 6', 6))).toBe(false)
    expect(hasEvasion(sheet('Fighter 5 / Rogue (Thief) 6', 11))).toBe(false)
    expect(hasEvasion(sheet('Fighter 1 / Rogue 7', 8))).toBe(true)
    expect(hasEvasion(sheet('Wizard 20', 20))).toBe(false)
    expect(hasEvasion(sheet('Rogue', 9))).toBe(true)
  })

  it('reads a sheet that will not parse as having none', () => {
    expect(hasEvasion('```charsheet\nclasses: "Rogue 9\n  - [\n```')).toBe(false)
  })

  it('counts for a Dexterity save alone, and never while Incapacitated', () => {
    const evades = (ability: SaveAbility, conditions: string[]) =>
      targetSave({ ability, saveMod: 2, conditions, magicResistance: false, spell: true, evasion: true }).evades
    expect(evades('DEX', [])).toBe(true)
    expect(evades('CON', [])).toBeUndefined()
    for (const c of ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']) expect(evades('DEX', [c])).toBeUndefined()
    expect(evades('DEX', ['restrained'])).toBe(true)
  })
})

describe('what a target brings to a save (MYDND-403)', () => {
  const save = (ability: SaveAbility, conditions: string[], { magicResistance = false, spell = true } = {}) => {
    const { fails, mode } = targetSave({ ability, saveMod: 2, conditions, magicResistance, spell })
    return [fails, mode]
  }

  it('fails Strength and Dexterity outright under each of the four conditions', () => {
    for (const [condition, name] of [
      ['paralyzed', 'Paralyzed'],
      ['petrified', 'Petrified'],
      ['stunned', 'Stunned'],
      ['unconscious', 'Unconscious'],
    ]) {
      expect(save('STR', [condition])).toEqual([name, null])
      expect(save('DEX', [condition])).toEqual([name, null])
      for (const other of ['CON', 'INT', 'WIS', 'CHA'] as const) expect(save(other, [condition])).toEqual([null, null])
    }
  })

  it('does not fail one that is only Incapacitated or Prone', () => {
    expect(save('DEX', ['incapacitated', 'prone'])).toEqual([null, null])
  })

  it('gives Magic Resistance Advantage on any save against a spell, and on no other', () => {
    expect(save('WIS', [], { magicResistance: true })).toEqual([null, 'advantage'])
    expect(save('CON', [], { magicResistance: true, spell: false })).toEqual([null, null])
  })

  it('gives Restrained Disadvantage on Dexterity alone, which cancels Magic Resistance', () => {
    expect(save('DEX', ['restrained'])).toEqual([null, 'disadvantage'])
    expect(save('STR', ['restrained'])).toEqual([null, null])
    expect(save('DEX', ['restrained'], { magicResistance: true })).toEqual([null, null])
  })
})
