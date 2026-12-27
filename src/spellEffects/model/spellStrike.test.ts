import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { shapeIn } from './areaShape'
import { spellCastSpec } from './condition'
import { burstLine, parseSpellStrike, strikeCount, strikeCritFrom, strikeLines } from './spellStrike'

/** Invented, in the books' words: a spell of theirs named here would keep this file out of the public repository. */
const BURSTING =
  'You hurl a stone. Make a ranged spell attack roll against a target you can see within range. On a hit, the target takes 5d10 Bludgeoning damage and an explosion extends from it in a 5-foot Emanation. Each creature other than the target within the Emanation makes a Dexterity saving throw, taking half as much damage as the target on a failed save.'
const CORRODING =
  'Make a melee spell attack against a creature or object within your reach. On a hit, a creature takes 6d4 Acid damage.\n\nIf you target an object, you destroy parts of it that can fit within a 1-foot Cube.'
const STORM =
  'A 20-foot-radius sphere of air appears. Each creature in the sphere when it appears must succeed on a Strength saving throw or take 2d6 bludgeoning damage.\n\nYou can use a bonus action to cause a bolt to leap from it. Make a ranged spell attack. On a hit, the target takes 4d6 lightning damage.'
const OPTIONS =
  '**Single.** Make a ranged spell attack against a creature. On a hit, it takes 2d12 damage.\n\n**Cone.** Each creature in a 30-foot Cone makes a Dexterity saving throw, taking 5d8 damage on a failed save.'

describe('a spell attack that names a shape (MYDND-447)', () => {
  it('has no area, and leaves the burst round its target to be said', () => {
    expect(parseSpellArea(BURSTING, '600 feet')).toBeNull()
    expect(spellCastSpec(BURSTING, 'Any Name')).toEqual({
      trigger: 'hit', save: null, halfOnSave: false, conditions: [], attack: { kind: 'ranged', count: 1, burst: { feet: 5, save: 'DEX' } },
    })
  })

  it('has no area in how much of an object it corrodes, and no burst', () => {
    expect(parseSpellArea(CORRODING, 'touch')).toBeNull()
    expect(spellCastSpec(CORRODING, 'Any Name')?.attack).toEqual({ kind: 'melee', count: 1 })
  })

  it.each([
    ['named before the attack', STORM, 'Sphere'],
    ['of a labelled option', OPTIONS, 'Cone'],
  ])('keeps an area %s', (_, note, kind) => {
    expect(parseSpellStrike(note)).toBeNull()
    expect(parseSpellArea(note)).toMatchObject({ kind })
  })

  it('says who the burst reaches, and what they save with', () => {
    expect(burstLine({ feet: 5, save: 'DEX' }, 15)).toBe("It bursts: each other creature within 5 ft of the target makes a DC 15 DEX save, or takes half the damage. That is the GM's to roll")
    expect(burstLine({ feet: 5, save: 'DEX' }, null)).toContain('makes a DEX save')
  })
})

const HIT = 'On a hit, the target takes 3d6 Cold damage.'

/** Invented, in the wording of the Lore notes. */
describe('the attacks a cast makes (MYDND-479)', () => {
  it.each([
    ['one', `Make a ranged spell attack against the target. ${HIT}`, { kind: 'ranged', count: 1 }],
    ['one of either kind', `Make a melee or ranged spell attack against the target. ${HIT}`, { kind: null, count: 1 }],
    ['one with no full stops', 'A mote arcs to a creature within range Make a ranged spell attack against the target On a hit, the target takes 1d8 damage\n\nThe spell creates more than one mote when you reach higher levels: two motes at 5th level, three motes at 11th level, and four motes at 17th level Make a separate attack roll for each mote', { kind: 'ranged', count: 1, tiers: true }],
    ['made the moment a thing appears', `When the axe appears, you make a melee spell attack against a target within 5 feet of the axe. ${HIT}\n\nOn your later turns, you can take a Bonus Action to repeat the attack.`, { kind: 'melee', count: 1 }],
    ['on the cast and again later', `When you cast this spell, and as a Magic action on each of your turns, you can make a melee spell attack against a creature. ${HIT}`, { kind: 'melee', count: 1 }],
    ['a number of them', `Make two spell attack rolls directed at one target or two different targets. ${HIT}`, { kind: null, count: 2 }],
    ['up to a number', `You can immediately make up to two melee spell attacks. ${HIT} This attack scores a Critical Hit if the number on the d20 is 18 or higher.`, { kind: 'melee', count: 2, upTo: true, critFrom: 18 }],
    ['one for each thing made', `*Level 5 Evocation*\n\nYou hurl three shards of ice at one target or at several. Make a ranged spell attack for each shard. ${HIT}\n\n**Using a Higher-Level Spell Slot.** You create one additional shard of ice for each spell slot level above 3.`, { kind: 'ranged', count: 3, above: 3 }],
    ['one for each ray, whatever number of creatures', `Three rays shoot at up to five creatures. Make a ranged spell attack for each ray. ${HIT}\n\n**At Higher Levels.** You create one additional ray for each slot level above 2nd, to a maximum of 6 rays.`, { kind: 'ranged', count: 3, above: 2, most: 6 }],
    ['one more dart with something said between', `You create three darts of force. Make a ranged spell attack for each missile. ${HIT}\n\n**At Higher Levels.** The spell creates one more dart, and its cost increases by 1 gp, for each slot level above 1st.`, { kind: 'ranged', count: 3, above: 1 }],
    ['one against each target', `Choose up to five creatures you can see within range. Make a melee spell attack against each target. ${HIT}`, { kind: 'melee', count: 5, upTo: true, targets: { count: 5, above: null, near: null } }],
    ['targets close together', `You fire at up to two targets that are within 30 feet of each other. Make a ranged spell attack for each target. ${HIT}`, { kind: 'ranged', count: 2, upTo: true, targets: { count: 2, above: null, near: { feet: 30, of: 'all' } } }],
    ['a critical that widens', `Make a ranged spell attack against the target. ${HIT} You score a Critical Hit with this spell if you roll a 19 or  higher on the d20. Cantrip Upgrade. The minimum roll you need on the d20 to score a Critical Hit decreases by 1 when you reach levels 5 (18), 11 (17), and 17 (16).`, { kind: 'ranged', count: 1, critFrom: 19, critTiers: true }],
    ['a splash and a later burn', 'Make a ranged spell attack against the target. On a hit, the target takes 4d4 Acid damage and 2d4 Acid damage at the end of its next turn. On a miss, the arrow splashes it for half as much of the initial damage only.', { kind: 'ranged', count: 1, later: '2d4 Acid', missHalf: true }],
    ['a burst, hit or miss', 'Make a ranged spell attack against the target. On a hit, the target takes 1d10 Piercing damage. Hit or miss, the shard then explodes. The target and each creature within 5 feet of it must succeed on a Dexterity saving throw or take 2d6 Cold damage.', { kind: 'ranged', count: 1, burst: { feet: 5, save: 'DEX', dice: '2d6 Cold' } }],
  ])('reads %s', (_, note, strike) => {
    expect(parseSpellStrike(note)).toEqual(strike)
  })

  it.each([
    ['takes an action of its own', `You evoke a blade.\n\nAs a Magic action, you can make a melee spell attack with the blade. ${HIT}`],
    ['takes a Bonus Action a sentence before', `You can use a bonus action to send one of the motes at a creature. When you do so, make a ranged spell attack. ${HIT}`],
    ['is somebody else\u2019s to throw', `You or someone else can make a ranged spell attack with one of the pebbles. ${HIT}`],
    ['is one effect of a list', `When you cast this spell and as a Bonus Action later, you can cause one of the following effects: Maw. Make a melee spell attack against the target. ${HIT}`],
    ['is under a bullet', `The hand can do this:\n\n- **Fist:** The hand strikes. Make a melee spell attack. ${HIT}`],
    ['is offered against a save', `Choose whether you make a ranged spell attack roll or if the target makes a Dexterity saving throw. ${HIT}`],
    ['follows a save', `The creature makes a Charisma saving throw or takes 6d6 damage. The snake becomes a tooth. Make a melee spell attack. ${HIT}`],
    ['rolls Hit Dice it expended', 'You must expend six Hit Point Dice. Make a ranged spell attack against a target. On a hit, roll the Hit Point Dice.'],
    ['deals more with each hit', 'Make three melee spell attacks. On the first hit, the target takes 1d12 damage, on the second hit, it takes 2d12.'],
    ['does not say how many', `Each ribbon targets a creature. Make a melee spell attack against each creature you targeted. ${HIT}`],
    ['is only mentioned', 'You have Advantage on spell attack rolls.'],
  ])('reads none that %s', (_, note) => {
    expect(parseSpellStrike(note)).toBeNull()
  })

  it('counts a higher slot, a cantrip tier, and the most there can be', () => {
    const rays = { kind: null, count: 3, above: 2, most: 6 }
    expect([2, 4, 5, 9].map(rank => strikeCount(rays, rank, 1))).toEqual([3, 5, 6, 6])
    expect([4, 5, 11, 17].map(level => strikeCount({ kind: null, count: 1, tiers: true }, 0, level))).toEqual([1, 2, 3, 4])
    expect([4, 5, 17].map(level => strikeCritFrom({ kind: null, count: 1, critFrom: 19, critTiers: true }, level))).toEqual([19, 18, 16])
    expect(strikeCritFrom({ kind: null, count: 1 }, 17)).toBe(20)
  })

  it('lands a condition on a critical only where the note says so', () => {
    const attack = `Make a ranged spell attack against the target. ${HIT}`
    expect(spellCastSpec(`${attack} On a Critical Hit, the target has the [[Restrained]] condition.`, 'Any Name')).toMatchObject({ conditions: ['restrained'], onCritical: true, attack: { count: 1 } })
    expect(spellCastSpec(`${attack} The target has the [[Restrained]] condition.`, 'Any Name')).not.toHaveProperty('onCritical')
  })

  it('leaves the GM what each result calls for, and nothing else', () => {
    const arrow = { kind: null, count: 1, later: '2d4 Acid', missHalf: true as const }
    expect(strikeLines(arrow, { landed: 1, missed: 0 }, 15)).toEqual([expect.stringContaining('2d4 Acid damage more')])
    expect(strikeLines(arrow, { landed: 0, missed: 1 }, 15)).toEqual([expect.stringContaining('A miss still deals half')])
    const shard = { kind: null, count: 1, burst: { feet: 5, save: 'DEX' as const, dice: '2d6 Cold' } }
    expect(strikeLines(shard, { landed: 0, missed: 1 }, 15)).toEqual([expect.stringContaining('the target and each creature within 5 ft of it makes a DC 15 DEX save, or takes 2d6 Cold damage')])
    expect(strikeLines({ kind: null, count: 1, burst: { feet: 5, save: 'DEX' } }, { landed: 0, missed: 1 }, 15)).toEqual([])
  })
})

describe('the first shape a note names (MYDND-447)', () => {
  const RING = 'Sparks fill a 10-foot Emanation originating from you.'
  const LINE = 'As a Magic action, you can emit a 60-foot-long, 5-foot-wide Line.'

  it('is the one that comes first, whichever way round', () => {
    expect(shapeIn(`${RING} ${LINE}`)?.shape).toMatchObject({ kind: 'Emanation', sizeFeet: 10 })
    expect(shapeIn(`${LINE} ${RING}`)?.shape).toMatchObject({ kind: 'Line', sizeFeet: 60, widthFeet: 5 })
  })

  it('asks the save of the Emanation it reads', () => {
    const save = "Whenever the Emanation enters a creature's space and whenever a creature ends its turn there, it makes a Constitution saving throw. On a failed save, it takes 3d6 Lightning damage, or half as much damage on a successful one."
    expect(parseSpellArea(`${RING} ${save}\n\n${LINE} Each creature in the Line makes a Dexterity saving throw, taking 6d6 damage on a failed save.`)).toMatchObject({
      kind: 'Emanation', save: 'CON', halfOnSave: true,
    })
  })
})
