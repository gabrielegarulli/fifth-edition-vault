import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { laterLine, laterSave, placesNothing } from './areaTiming'
import { parseSpellConditions, spellCastSpec } from './condition'

/** Web's own words, and one that says when it is asked in each way the notes do. */
const WEB =
  'The webs fill a 20-foot Cube there for the duration.\n\nThe first time a creature enters the webs on a turn or starts its turn there, it must succeed on a Dexterity saving throw or have the [[Restrained]] condition while in the webs or until it breaks free.\n\nThe webs are flammable. Any 5-foot Cube of webs exposed to fire burns away in 1 round, dealing 2d4 Fire damage to any creature that starts its turn in the fire.'

describe('when an area asks for its save (MYDND-418)', () => {
  it('is later where a creature enters it, or starts or ends its turn there', () => {
    expect(laterSave(WEB, 'DEX')).toEqual({ on: 'turn', save: 'DEX' })
    expect(laterSave('Any creature that ends its turn there must succeed on a Dexterity saving throw.', 'DEX')).toEqual({ on: 'turn', save: 'DEX' })
    expect(laterSave('Each creature that starts its turn in the Sphere must succeed on a Constitution saving throw.', 'CON')).toEqual({ on: 'turn', save: 'CON' })
  })

  it('is the cast\'s where every creature there is asked first, and again on its turns', () => {
    expect(laterSave('Each creature in that area makes a Strength saving throw. A creature also makes a Strength saving throw if it enters the area or ends its turn there.', 'STR')).toBeNull()
    expect(laterSave('Each creature in the Sphere makes a Dexterity saving throw.', 'DEX')).toBeNull()
  })

  it('is the cast\'s where the area reaches a creature as it appears', () => {
    expect(laterSave("Whenever the Emanation enters a creature's space and whenever a creature enters the Emanation or ends its turn there, the creature makes a Wisdom saving throw.", 'WIS')).toBeNull()
    expect(laterSave('A creature must make a Dexterity saving throw the first time on a turn that it enters the wind, including when the wind first appears.', 'DEX')).toBeNull()
    expect(laterSave('A creature that ends its turn there makes a Wisdom saving throw. When the light appears, each creature in it makes a Wisdom saving throw too.', 'WIS')).toBeNull()
  })

  it('does not take the higher-slot line, "when you cast this spell", for the cast asking', () => {
    const unpunctuated = 'When a creature starts its turn there, it must make a Constitution saving throw\n\n**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases.'
    expect(laterSave(unpunctuated, 'CON')).toEqual({ on: 'turn', save: 'CON' })
  })

  it('waits for a trigger, and names no ability where the note asks for several', () => {
    const glyph = 'If it is moved, the glyph is broken, and the spell ends without being triggered. '
    expect(laterSave(`${glyph}Each creature makes a Dexterity saving throw.`, 'DEX')).toEqual({ on: 'trigger', save: 'DEX' })
    expect(laterSave(`${glyph}Each target makes a Constitution saving throw. Each target makes a Wisdom saving throw.`, 'CON')).toEqual({ on: 'trigger', save: null })
  })

  it('has nothing to wait for where the area hurts whoever is in it, with no save', () => {
    expect(laterSave('Each creature in that area takes 4d4 Slashing damage. A creature also takes this damage if it enters the Cube or ends its turn there.', null)).toBeNull()
  })

  it('says what is still to come', () => {
    expect(laterLine({ on: 'turn', save: 'DEX' }, 14, '2d4')).toBe('Its DC 14 DEX save comes later, as creatures enter or turns pass there, and its 2d4 damage when the note says.')
    expect(laterLine({ on: 'trigger', save: null }, null, null)).toBe('Its save comes later, once it is triggered.')
  })
})

describe('what an area spell does as it is cast (MYDND-418)', () => {
  it('leaves the save, the half, the push and the condition out of a cast that asks for none of them', () => {
    expect(parseSpellArea(WEB)).toMatchObject({ save: null, halfOnSave: false, conditions: [], later: { on: 'turn', save: 'DEX' } })
    const devil = parseSpellArea('A wind fills a 5-foot cube. Any creature that ends its turn near it must make a Strength saving throw. On a failed save, it is pushed 10 feet away. On a success it takes half as much damage.')
    expect(devil).toMatchObject({ save: null, halfOnSave: false, pushFeet: null })
  })

  it('keeps a condition the area simply gives, with no save, beside a save that comes later', () => {
    const dark = parseSpellArea('A 20-foot-radius Sphere of Darkness appears, and creatures fully within it have the [[Blinded]] condition. Any creature that ends its turn there must succeed on a Dexterity saving throw or take 2d6 Acid damage.')
    expect(dark).toMatchObject({ save: null, conditions: ['blinded'], unsaved: true, later: { on: 'turn', save: 'DEX' } })
  })

  it('keeps one beside a save the cast does ask', () => {
    const storm = parseSpellArea('A storm fills a 10-foot-radius, 40-foot-high Cylinder. While in this area, creatures have the [[Blinded]] and [[Deafened]] conditions. When the storm appears, each creature in it makes a Constitution saving throw, taking 2d10 Radiant damage on a failed save or half as much damage on a successful one.')
    expect(storm).toMatchObject({ save: 'CON', halfOnSave: true, conditions: ['blinded', 'deafened'], unsaved: true })
    expect(storm?.later).toBeUndefined()
  })

  it('gives a triggered spell no condition and no choice of one', () => {
    const symbol = parseSpellArea('The spell ends without being triggered. Once triggered, the glyph fills a 60-foot-radius Sphere.\n\n**Fear.** Each target must succeed on a Wisdom saving throw or have the [[Frightened]] condition.\n\n**Stunning.** Each target must succeed on a Wisdom saving throw or have the [[Stunned]] condition.')
    expect(symbol).toMatchObject({ save: null, conditions: [], later: { on: 'trigger', save: 'WIS' } })
    expect(symbol?.conditionChoices).toBeUndefined()
  })

  it('leaves out a condition for some of the creatures there, and the Circle spell\'s', () => {
    const save = 'Each creature in a 60-foot-radius Sphere makes a Constitution saving throw, taking 10d6 Cold damage on a failed save.'
    expect(parseSpellConditions(`${save} Creatures that were swimming on the surface of frozen water have the [[Restrained]] condition.`)).toBeNull()
    expect(parseSpellConditions(`${save} It has the [[Prone]] condition.\n\n**Casting as a Circle Spell.** A creature that fails its save also has the [[Stunned]] condition.`)?.conditions).toEqual(['prone'])
  })
})

describe('an area whose damage is not the cast\'s (MYDND-440)', () => {
  const DAMAGE_ON = (on: string) => ({ on, save: null, unasked: true })
  const SPIKES =
    'The ground in a 20-foot-radius Sphere centered on a point within range sprouts hard spikes and thorns. When a creature moves into or within the area, it takes 2d4 Piercing damage for every 5 feet it travels.'
  const BEAD =
    'A beam of yellow light condenses as a glowing bead for the duration. When the spell ends, the bead explodes, and each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw. A creature takes Fire damage equal to the total accumulated damage on a failed save or half as much damage on a successful one. The base damage is 12d6. When the bead explodes, flammable objects start burning.'
  const BREATH =
    'You touch one willing creature. Until the spell ends, the target can take a Magic action to exhale a 15-foot Cone. Each creature in that area makes a Dexterity saving throw, taking 3d6 damage of the chosen type on a failed save or half as much damage on a successful one.'

  it.each([
    ['moves in it', SPIKES],
    ['starts its turn', 'Creatures of your choice that start their turn in the Emanation take 1d8 Radiant damage.'],
    ['begins its turn', 'Any other creature that enters or begins its turn in the area takes 4d6 Necrotic damage.'],
    ['is there as your turn ends', 'At the end of each of your turns, each creature of your choice in a 5-foot Emanation takes 3d8 Fire damage.'],
  ])('waits for whoever %s, where no save is asked', (_, body) => {
    expect(laterSave(body, null)).toEqual(DAMAGE_ON('turn'))
  })

  it.each([
    ['any attack you make deals an extra 2d8 damage when you hit a creature in the Emanation.'],
    ['you and your allies each deal an extra 1d4 Radiant damage when hitting with a weapon or an Unarmed Strike.'],
    ['the first time the creature takes damage during a turn, it takes an extra 1d6 Necrotic damage.'],
  ])('leaves extra damage to the hits it is extra on: %s', body => {
    expect(laterSave(body, null)).toEqual(DAMAGE_ON('hit'))
  })

  it('deals on the cast where the area reaches the creature, and leaves healing alone', () => {
    expect(laterSave('Whenever the Emanation enters the space of a creature and whenever a creature ends its turn there, you can deal 2d4 Bludgeoning damage to that creature.', null)).toBeNull()
    expect(laterSave('Creatures that start their turn there regain 2d6 Hit Points.', null)).toBeNull()
  })

  it('places the area of a bead that explodes as the spell ends, and rolls nothing', () => {
    const bead = parseSpellArea(BEAD)
    expect(bead).toMatchObject({ kind: 'Sphere', sizeFeet: 20, save: null, halfOnSave: false, later: { on: 'end', save: 'DEX' } })
    expect(placesNothing({ on: 'end', save: 'DEX' })).toBe(false)
  })

  it.each([
    ['a hidden trap', 'The first time a creature comes within 5 feet of the trap, the trap explodes in a fiery burst that fills a 20-foot-radius Sphere. Each creature within the Sphere makes a Dexterity saving throw.'],
    ['an object set off later', 'You can take a Bonus Action to detonate the flower. When the flower explodes, each creature within a 30-foot Emanation must make a Dexterity saving throw.'],
  ])('waits for %s to be set off, and shows no area', (_, body) => {
    const later = laterSave(body, 'DEX')
    expect(later).toEqual({ on: 'trigger', save: 'DEX' })
    expect(later && placesNothing(later)).toBe(true)
  })

  it.each([
    ['a breath', BREATH],
    ['a line of fire', 'You can use your action to create a line of fire 15 feet long and 5 feet wide extending from you in a direction you choose. Each creature in the line must make a Dexterity saving throw.'],
    ['a labelled Magic action', '- As a Magic action, a Line of venom 15 feet long and 5 feet wide blasts from you. Each creature in the Line must make a Dexterity saving throw.'],
  ])('leaves %s to the action the spell gives', (_, body) => {
    const later = laterSave(body, 'DEX')
    expect(later).toEqual({ on: 'action', save: 'DEX' })
    expect(later && placesNothing(later)).toBe(true)
  })

  it('asks at once where an action only repeats or moves the cast\'s own area', () => {
    const save = 'Each creature in the Line makes a Constitution saving throw.'
    expect(laterSave(`You launch a sunbeam in a 5-foot-wide, 60-foot-long Line. ${save} Until the spell ends, you can take a Magic action to create a new Line of radiance.`, 'CON')).toBeNull()
    expect(laterSave(`A 5-foot-wide, 60-foot-long Line of force leaps from you. ${save} As a Magic action, a 15-foot Cone follows it.`, 'CON')).toBeNull()
    expect(laterSave('When you cast the spell, and as a Magic action on your subsequent turns, you can unleash a burst. Each creature in a 15-foot Cone makes a Constitution saving throw.', 'CON')).toBeNull()
  })

  it('halves on a success what the note calls the initial damage', () => {
    const sphere = 'Each creature in a 20-foot-radius Sphere makes a Dexterity saving throw. On a failed save, a creature takes 10d4 Acid damage and another 5d4 Acid damage at the end of its next turn. On a successful save, a creature takes'
    expect(parseSpellArea(`${sphere} half the initial damage only.`)).toMatchObject({ save: 'DEX', halfOnSave: true })
    expect(parseSpellArea(`${sphere} nothing.`)).toMatchObject({ save: 'DEX', halfOnSave: false })
  })

  it('reads no area in the size of an illusion one creature sees', () => {
    const size = 'you create a phantasmal object that is no larger than a 10-foot Cube'
    expect(parseSpellArea(`The target makes an Intelligence saving throw. On a failed save, ${size} and that is perceivable only to the target for the duration.`)).toBeNull()
    expect(parseSpellArea(`On a point within range, ${size}. It seems real.`)).toMatchObject({ kind: 'Cube', sizeFeet: 10 })
  })

  it('says what brings the damage, and names no save the note does not ask', () => {
    expect(laterLine({ on: 'turn', save: null, unasked: true }, 14, '2d4')).toBe('Its 2d4 damage comes later, as creatures move or turns pass there.')
    expect(laterLine({ on: 'hit', save: null, unasked: true }, 14, null)).toBe('Its damage comes later, as extra on the hits it helps.')
    expect(laterLine({ on: 'end', save: 'DEX' }, 15, '12d6')).toBe('Its DC 15 DEX save comes later, when the spell ends, and its 12d6 damage when the note says.')
    expect(laterLine({ on: 'action', save: 'DEX' }, 15, '3d6')).toBe('Its DC 15 DEX save comes later, with the action it gives, and its 3d6 damage when the note says.')
  })
})

describe('an area with a wording of its own (MYDND-447)', () => {
  // Invented notes, in the books' words.
  const SAVE = 'takes 4d8 Force damage on a failed save, or half as much damage on a successful one.'

  it.each([
    ['attacks or casts', `Swords hang in a 20-foot-radius Sphere. Whenever a creature within the Sphere makes an attack or casts a spell, you can force it to make a Dexterity saving throw. It ${SAVE}`, 'DEX'],
    ['lies', 'Lights fill a 20-foot-radius sphere. A creature that speaks a lie while there must make a Charisma saving throw. On a failed save, it takes 3d6 psychic damage.', 'CHA'],
  ])('waits for a creature there that %s', (_, note, save) => {
    expect(parseSpellArea(note)).toMatchObject({ save: null, halfOnSave: false, later: { on: 'deed', save } })
  })

  it('calls no dice damage where the note deals none', () => {
    const tangle = 'You tangle a 20-foot-radius sphere. Whenever a creature attempts to cast a spell there, it makes an ability check. On a failure, roll a d10.\n\nThe caster regains 2d10 hit points.'
    const later = parseSpellArea(tangle)?.later
    expect(later).toEqual({ on: 'deed', save: null, unasked: true, harmless: true })
    expect(later && laterLine(later, 14, '2d10')).toBe('What it does comes later, when a creature there does what the note says.')
    expect(laterSave('Whenever a creature casts a spell there, it takes 2d4 Fire damage.', null)).toEqual({ on: 'deed', save: null, unasked: true })
  })

  it('waits for the turns of the caster, and imposes nothing yet', () => {
    const grove =
      'Trees wake in a 60-foot cube.\n\n**Trees.** At the start of each of your turns, each enemy near a tree must succeed on a Dexterity saving throw or take 4d6 slashing damage.\n\n**Roots.** At the end of each of your turns, one creature must succeed on a Strength saving throw or become [[restrained]].'
    expect(parseSpellArea(grove)).toMatchObject({ kind: 'Cube', save: null, conditions: [], later: { on: 'turn', save: null } })
  })

  it('hides a trap, and shows a thing that waits for a command', () => {
    const pit = laterSave('This spell creates a hidden pit trap. When a creature moves onto the lid, it makes a Dexterity saving throw or falls.', 'DEX')
    const claw = laterSave('A claw fills a 10-foot square. You can command the claw to perform one of the following tasks:\n\n**Seize.** The target must succeed on a Strength saving throw or be [[restrained]].', 'STR')
    expect([pit, claw]).toEqual([{ on: 'trigger', save: 'DEX' }, { on: 'command', save: 'STR' }])
    expect([pit, claw].map(later => later && placesNothing(later))).toEqual([true, false])
  })

  it('asks its save now and deals its damage on the turns after', () => {
    const brew = 'Acid flies in a line 30 feet long and 5 feet wide. Each creature in the line must succeed on a Dexterity saving throw or be covered in acid.'
    expect(parseSpellArea(`${brew} A covered creature takes 2d4 acid damage at start of each of its turns.`)).toMatchObject({ save: 'DEX', damageLater: true })
    // Dice before that are the cast's own.
    expect(parseSpellArea(`${brew} It takes 4d4 acid damage. A covered creature takes 2d4 acid damage at the start of each of its turns.`)?.damageLater).toBeUndefined()
  })

  it('deals nothing on the first save where the dice are a second one\'s', () => {
    const mud = 'Rock in a 40-foot cube becomes mud. Any creature there must make a Strength saving throw or is [[restrained]].'
    const falls = `If the mud falls, any creature under it must make a Dexterity saving throw. It ${SAVE}`
    expect(parseSpellArea(`${mud} ${falls}`)).toMatchObject({ save: 'STR', halfOnSave: false, conditions: ['restrained'], damageLater: true })
    expect(parseSpellArea(`${mud} ${falls.replace('Dexterity', 'Strength')}`)?.damageLater).toBeUndefined()
  })

  it('has no area where the only one is that second save\'s, and asks who sees the thing', () => {
    const shade =
      'You create a shade. When it appears, any enemy that can see it makes a Wisdom saving throw. On a failed save, the creature has the [[Frightened]] condition.\n\nAs a Bonus Action, it breathes in a 60-foot Cone. Each creature in the Cone makes an Intelligence saving throw, taking 6d6 Cold damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellArea(shade)).toBeNull()
    expect(spellCastSpec(shade, 'Any Name')).toMatchObject({ save: 'WIS', conditions: ['frightened'], damage: 'later', targets: { count: 'any' } })
  })

  it('leaves the damage of a second save on the cast where it has no shape of its own', () => {
    const leap = 'Each creature within 10 feet must make a Strength saving throw or be knocked [[prone]]. Each creature where you land must make a Dexterity saving throw, taking 5d10 thunder damage on a failure.'
    expect(spellCastSpec(leap, 'Any Name')?.damage).toBeUndefined()
  })
})
