import { describe, expect, it } from 'vitest'

import { lairMatters, legendaryLeft, legendaryOf, spendLegendary } from './legendary'

const actions = [{ name: 'Pounce', desc: 'It moves.' }]
const block = (legendary_description: string | undefined, resistance?: string) => ({
  legendary_actions: actions,
  legendary_description,
  traits: resistance ? [{ name: 'Amphibious' }, { name: resistance }] : [],
})
const pools = (...args: Parameters<typeof block>) => {
  const l = legendaryOf(block(...args))!
  return [l.actions, l.lairActions, l.resistances, l.lairResistances]
}

// The spellings are the bestiary's own.
describe('legendaryOf (MYDND-509)', () => {
  it.each([
    ['Legendary Action Uses: 3 (4 in Lair). Immediately after…', 'Legendary Resistance (4/Day, or 5/Day in Lair)', [3, 4, 4, 5]],
    ['Legendary Action Uses: 2.', 'Legendary Resistance (3/Day or 4/Day in Lair)', [2, 2, 3, 4]],
    ['The dragon can take 3 legendary actions (or 4 in its lair), choosing…', 'Legendary Resistance (1/Day)', [3, 4, 1, 1]],
    ['It can take two legendary actions.', undefined, [2, 2, 0, 0]],
    [undefined, undefined, [3, 3, 0, 0]],
  ])('reads %s', (description, resistance, expected) => {
    expect(pools(description, resistance)).toEqual(expected)
  })

  it('answers null for a monster with neither', () => {
    expect(legendaryOf({ actions })).toBeNull()
    expect(legendaryOf(null)).toBeNull()
  })

  it('spends and takes back within the pool, which the lair makes larger', () => {
    let l = legendaryOf(block('Legendary Action Uses: 1 (2 in Lair).'))!
    expect(lairMatters(l)).toBe(true)
    l = spendLegendary(spendLegendary(l, 'actions', 1), 'actions', 1)
    expect(legendaryLeft(l).actions).toEqual({ left: 0, max: 1 })
    expect(legendaryLeft({ ...l, lair: true }).actions).toEqual({ left: 1, max: 2 })
    expect(spendLegendary(spendLegendary(l, 'actions', -1), 'actions', -1).actionsUsed).toBe(0)
  })
})
