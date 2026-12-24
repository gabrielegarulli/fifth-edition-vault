import { describe, expect, it } from 'vitest'

import { spellCastSpec } from './condition'
import { parseSpellTargets, targetsAt, whyNotTarget } from './targets'

// The notes' own words, but for the invented names: a book's spell named here
// would drop this file from the public repository.
const CHAIN =
  'You launch a lightning bolt toward a target you can see within range. Three bolts then leap from that target to as many as three other targets of your choice, each of which must be within 30 feet of the first target. A target can be a creature or an object and can be targeted by only one of the bolts.\n\nEach target makes a Dexterity saving throw, taking 10d8 Lightning damage on a failed save or half as much damage on a successful one.\n\n**Using a Higher-Level Spell Slot.** One additional bolt leaps from the first target to another target for each spell slot level above 6.'
const HOLD =
  'Choose a Humanoid that you can see within range. The target must succeed on a Wisdom saving throw or have the [[Paralyzed]] condition for the duration.\n\n**Using a Higher-Level Spell Slot.** You can target one additional Humanoid for each spell slot level above 2.'
const DREAD =
  'The target must succeed on a Wisdom saving throw or become [[frightened]] of you until the spell ends.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, you can target one additional creature for each slot level above 1st. The creatures must be within 30 feet of each other when you target them.'

describe('who else a spell may be cast at (MYDND-419)', () => {
  it('reads a bolt that leaps from the first target, and one more per slot level', () => {
    const chain = parseSpellTargets(CHAIN)
    expect(chain).toEqual({ count: 4, above: 6, near: { feet: 30, of: 'first' } })
    expect([6, 7, 9].map(rank => targetsAt(chain!, rank))).toEqual([4, 5, 7])
  })

  it('reads one more target per slot level, and how close they must stand to each other', () => {
    expect(parseSpellTargets(HOLD)).toEqual({ count: 1, above: 2, near: null })
    expect(parseSpellTargets(DREAD)).toEqual({ count: 1, above: 1, near: { feet: 30, of: 'all' } })
    expect([1, 2, 5].map(rank => targetsAt(parseSpellTargets(HOLD)!, rank))).toEqual([1, 1, 4])
  })

  it.each([
    'You can choose an additional target for each spell slot level above 2.',
    'You can affect one additional creature for each spell slot above 2.',
    'One additional creature can be targeted for each spell slot above 2.',
    'You can target one  \nadditional creature for each spell slot level above 2.',
  ])('reads the other ways a note says it: %s', line => {
    expect(parseSpellTargets(line)).toEqual({ count: 1, above: 2, near: null })
  })

  it.each([
    'The damage increases by 1d8 for each spell slot level above 1.',
    'Up to eight willing creatures of your choice within range are linked.',
    'You create one additional dart for each spell slot level above 1.',
    'Another creature within 30 feet of the first target can use its action.',
  ])('reads no further target in: %s', line => {
    expect(parseSpellTargets(line)).toBeNull()
  })

  it('gives a cast its targets where they save, with no name to know the leaping bolt by', () => {
    expect(spellCastSpec(CHAIN, 'Any Name')).toEqual({
      trigger: 'save',
      save: 'DEX',
      halfOnSave: true,
      conditions: [],
      targets: { count: 4, above: 6, near: { feet: 30, of: 'first' } },
    })
    expect(spellCastSpec(HOLD, 'Hold Person')).toMatchObject({ save: 'WIS', conditions: ['paralyzed'], targets: { count: 1, above: 2 } })
    const struck = 'Make a ranged spell attack. On a hit, the target has the [[Poisoned]] condition.\n\nYou can target one additional creature for each spell slot level above 1.'
    expect(spellCastSpec(struck, 'Any Name')).not.toHaveProperty('targets')
  })
})

describe('who cannot be the next target (MYDND-419)', () => {
  // On a line, in feet.
  const at: Record<string, number> = { a: 0, b: 30, c: 60, d: -30 }
  const within = (id: string, feet: number, from: string): boolean => Math.abs(at[id] - at[from]) <= feet

  it('measures a leap from the first target alone', () => {
    const chain = parseSpellTargets(CHAIN)!
    expect(whyNotTarget(chain, [], 'c', within)).toBeNull()
    expect(whyNotTarget(chain, ['a'], 'b', within)).toBeNull()
    expect(whyNotTarget(chain, ['a', 'b'], 'd', within)).toBeNull()
    expect(whyNotTarget(chain, ['a', 'b'], 'c', within)).toBe('over 30 ft from the first target')
  })

  it('measures "each other" from every target so far', () => {
    const dread = parseSpellTargets(DREAD)!
    expect(whyNotTarget(dread, ['a'], 'b', within)).toBeNull()
    expect(whyNotTarget(dread, ['a', 'b'], 'd', within)).toBe('over 30 ft from another target')
  })

  it('never takes the same one twice', () => {
    expect(whyNotTarget(parseSpellTargets(HOLD)!, ['a'], 'a', within)).toBe('already a target')
    expect(whyNotTarget(parseSpellTargets(HOLD)!, ['a'], 'c', within)).toBeNull()
  })
})
