import { describe, expect, it } from 'vitest'

import { counterspellFrom } from './counterspell'

const note = (...lines: string[]): string => ['```statblock', 'name: Someone', ...lines, '```'].join('\n')

describe('reading a Counterspell off a statblock (MYDND-409)', () => {
  it('finds it by its link, under any name, with its uses and the stated DC', () => {
    expect(
      counterspellFrom(
        note(
          'actions:',
          '  - name: "Spellcasting"',
          '    desc: "It casts one of these (spell save DC 17): [[Fireball]]"',
          'reactions:',
          '  - name: "Protective Magic (3/Day)"',
          '    desc: "The archmage casts [[Counterspell]] or [[Shield]]."',
        ),
      ),
    ).toEqual({ dc: 17, usage: '3/Day' })
  })

  it('finds one in a spell list, and reads the reaction before a trait about it', () => {
    expect(counterspellFrom(note('traits:', '  - name: "Spells"', '    desc: "(spell save DC 15) 4/Day Each: [[counterspell]]"'))).toEqual({ dc: 15, usage: null })
    expect(
      counterspellFrom(
        note(
          'traits:',
          '  - name: "Spell Siphon (1/Day)"',
          '    desc: "When its [[Counterspell]] interrupts a spell (spell save DC 14)."',
          'reactions:',
          '  - name: "Counterspell (1/Short Rest)"',
          '    desc: "It casts [[Counterspell]]."',
        ),
      )?.usage,
    ).toBe('1/Short Rest')
  })

  it('works a DC out from the ability it names where none is stated', () => {
    const stats = ['stats: [17, 6, 30, 15, 18, 21]', 'cr: "22"', 'reactions:', '  - name: "Counterspell"']
    expect(counterspellFrom(note(...stats, '    desc: "It casts [[Counterspell]]. Charisma is its spellcasting ability."'))?.dc).toBe(20)
    expect(counterspellFrom(note(...stats, '    desc: "It casts [[Counterspell]]."'))).toEqual({ dc: null, usage: null })
  })

  it('is none where the word is not a link, is outside the statblock, or will not parse', () => {
    expect(counterspellFrom(note('traits:', '  - name: "Wary"', '    desc: "It fears a Counterspell."'))).toBeNull()
    expect(counterspellFrom('It casts [[Counterspell]].')).toBeNull()
    expect(counterspellFrom(note('reactions: [', '  [[Counterspell]]'))).toBeNull()
  })
})
