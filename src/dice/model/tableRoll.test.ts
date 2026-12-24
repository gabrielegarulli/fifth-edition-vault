import { describe, expect, it } from 'vitest'

import { describeRoll } from './rollLog'
import { tableRoll, type LoggedTableRoll } from './tableRoll'

/** MYDND-435. The shapes are Atlas 0.24.0's, from a real table on 2026-12-22. */

const entry = (over: Partial<LoggedTableRoll> = {}, roll: Record<string, unknown> = {}): LoggedTableRoll => ({
  kind: 'roll',
  id: 'e1',
  who: 'player-1',
  name: 'Phil',
  roll: { formula: '1d20+5', rolls: [{ die: 'd20', value: 14, max: 20 }], modifiers: 5, total: 19, crit: null, source: { type: 'toolbar' }, ...roll },
  ...over,
})

describe('a player’s roll at the table', () => {
  it('is a real roll, under the character given, or else the player', () => {
    expect(tableRoll(entry({ flavor: 'Stealth' }), 'Gibbs', 7)).toMatchObject({
      label: 'Stealth',
      formula: '1d20+5',
      dice: [{ face: 14, sides: 20 }],
      modifier: 5,
      total: 19,
      character: 'Gibbs',
      simulated: false,
      at: 7,
    })
    expect(tableRoll(entry(), null, 7)?.character).toBe('Phil')
  })

  it('is called what it was for, or its formula', () => {
    expect(tableRoll(entry({}, { source: { type: 'statblock', abilityName: 'Longsword' } }), null, 0)?.label).toBe('Longsword')
    expect(tableRoll(entry(), null, 0)?.label).toBe('1d20+5')
  })

  it('shows the die advantage left out, and one rolled again, as dropped', () => {
    const rolls = [{ die: 'd20', value: 3, dropped: true }, { die: 'd20', value: 17 }, { die: 'd6', value: 1, rerolled: true }]
    const roll = tableRoll(entry({ flavor: 'Stealth' }, { rolls, total: 22, advantage: 'advantage' }), 'Gibbs', 0)!
    expect(roll.dice.map(d => d.dropped)).toEqual([true, undefined, true])
    expect(describeRoll(roll)).toBe('Stealth: (3) 17 (1) + 5 = 22 (advantage)')
  })

  it('takes Atlas’s total, which a formula of its own may not add up to', () => {
    expect(tableRoll(entry({}, { formula: '1d20*2', modifiers: 0, total: 28, linear: false }), null, 0)?.total).toBe(28)
  })

  it.each([
    ['the GM’s, a website roll’s included', { who: 'gm' }],
    ['a private one', { mode: 'gm' }],
    ['one only the roller sees', { mode: 'self' }],
    ['a secret', { kind: 'secret', mode: 'blind' }],
    ['a chat line', { kind: 'chat', roll: undefined }],
    ['one that says nothing of its dice', { roll: { total: 4 } }],
  ])('leaves out %s', (_name, over) => {
    expect(tableRoll(entry(over), null, 0)).toBeNull()
  })
})
