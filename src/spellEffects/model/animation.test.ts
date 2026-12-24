import { describe, expect, it } from 'vitest'

import { describeAnimation, spellAnimation, type SpellAnimationInput } from './animation'

// Every body is the Lore vault's own wording (docs/lessons/dice.md: run the
// parser over the vault, not over invented sentences).
const spell = (name: string, range: string, damageTypes: string[], body: string, extra: Partial<SpellAnimationInput> = {}) =>
  spellAnimation({ name, range, damageTypes, note: `---\ntitle: ${name}\nrange: ${range}\n---\n# ${name}\n\n${body}`, ...extra })

describe('a spell note as an animation spec (MYDND-338)', () => {
  it('reads Fireball as a 20 ft fire sphere at a point', () => {
    expect(
      spell(
        'Fireball',
        '150 feet',
        ['fire'],
        'A bright streak flashes from you to a point you choose within range and then blossoms with a low roar into a fiery explosion. Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
        { rank: 3 },
      ),
    ).toEqual({ shape: 'sphere', type: 'fire', types: ['fire'], sizeFeet: 20, origin: 'point' })
  })

  it('reads Chain Lightning as a chain of four, one more per slot above 6th', () => {
    const body =
      'You launch a lightning bolt toward a target you can see within range. Three bolts then leap from that target to as many as three other targets of your choice, each of which must be within 30 feet of the first target.\n\n**Using a Higher-Level Spell Slot.** One additional bolt leaps from the first target to another target for each spell slot level above 6.'
    expect(spell('Chain Lightning', '150 feet', ['lightning'], body, { rank: 6 })).toEqual({
      shape: 'chain',
      type: 'lightning',
      types: ['lightning'],
      targets: 4,
    })
    expect(spell('Chain Lightning', '150 feet', ['lightning'], body, { rank: 8 })?.targets).toBe(6)
  })

  it('counts the beams: Magic Missile by slot, Scorching Ray, Eldritch Blast by the caster', () => {
    const missile = 'You create three glowing darts of magical force. Each dart strikes a creature of your choice that you can see within range.'
    expect(spell('Magic Missile', '120 feet', ['force'], missile, { rank: 1 })).toMatchObject({ shape: 'several', targets: 3 })
    expect(spell('Magic Missile', '120 feet', ['force'], missile, { rank: 3 })).toMatchObject({ shape: 'several', targets: 5 })
    const rays = 'You hurl three fiery rays. You can hurl them at one target within range or at several. Make a ranged spell attack for each ray.'
    expect(spell('Scorching Ray', '120 feet', ['fire'], rays, { rank: 2 })).toMatchObject({ shape: 'several', type: 'fire', targets: 3 })
    const blast = 'You hurl a beam of crackling energy. Make a ranged spell attack against one creature or object in range. On a hit, the target takes 1d10 Force damage.'
    expect(spell('Eldritch Blast', '120 feet', ['force'], blast, { rank: 0, characterLevel: 1 })).toMatchObject({ shape: 'single' })
    expect(spell('Eldritch Blast', '120 feet', ['force'], blast, { rank: 0, characterLevel: 11 })).toMatchObject({ shape: 'several', targets: 3 })
  })

  it('heals only where there is no damage, and not on "can\'t regain"', () => {
    expect(
      spell('Mass Cure Wounds', '60 feet', [], 'A wave of healing energy washes out from a point you can see within range. Choose up to six creatures in a 30-foot-radius Sphere centered on that point. Each target regains Hit Points equal to 5d8 plus your spellcasting ability modifier.'),
    ).toEqual({ shape: 'sphere', type: 'healing', types: ['healing'], sizeFeet: 30, origin: 'point' })
    expect(spell('Cure Wounds', 'touch', [], 'A creature you touch regains a number of Hit Points equal to 2d8 plus your spellcasting ability modifier.')).toMatchObject({
      shape: 'single',
      type: 'healing',
    })
    expect(spell('Heal', '60 feet', [], 'Choose a creature that you can see within range. Positive energy washes through the target, restoring 70 Hit Points.')).toMatchObject({
      shape: 'single',
      type: 'healing',
    })
    expect(
      spell('Mass Healing Word', '60 feet', [], 'Up to six creatures of your choice that you can see within range regain Hit Points equal to 2d4 plus your spellcasting ability modifier.'),
    ).toMatchObject({ shape: 'several', type: 'healing', targets: 6 })
    // Damage wins, and the "can't regain" is a negation anyway.
    expect(
      spell('Chill Touch', 'touch', ['necrotic'], "Channeling the chill of the grave, make a melee spell attack against a target within reach. On a hit, the target takes 1d10 Necrotic damage, and it can't regain Hit Points until the end of your next turn."),
    ).toMatchObject({ shape: 'single', type: 'necrotic' })
    expect(spell('Withering', 'touch', [], "The target can't regain Hit Points until the end of your next turn.")).toBeNull()
    // A mention of hit points with no amount is not a heal.
    expect(
      spell('Beacon of Hope', '30 feet', [], 'Choose any number of creatures within range. For the duration, each target has Advantage on Wisdom saving throws and Death Saving Throws and regains the maximum number of Hit Points possible from any healing.'),
    ).toBeNull()
    expect(spell('Power Word Heal', '60 feet', [], 'A wave of healing energy washes over one creature you can see within range. The target regains all its Hit Points.')).toMatchObject({
      type: 'healing',
    })
  })

  it('has nothing to animate for a spell that neither harms nor heals', () => {
    expect(spell('Bless', '30 feet', [], 'You bless up to three creatures within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target adds 1d4 to the attack roll or save.')).toBeNull()
  })

  it('takes the type the prose names first, not the alphabetical first', () => {
    const guardians = spell(
      'Spirit Guardians',
      '15 feet',
      ['necrotic', 'radiant'],
      "Protective spirits flit around you in a 15-foot Emanation for the duration. On a failed save, the creature takes 3d8 Radiant damage (if you are good or neutral) or 3d8 Necrotic damage (if you are evil).",
    )
    expect(guardians).toEqual({ shape: 'emanation', type: 'radiant', types: ['radiant', 'necrotic'], sizeFeet: 15, origin: 'caster' })
    expect(
      spell('Ice Storm', '300 feet', ['cold', 'bludgeoning'], 'Hail falls in a 20-foot-radius, 40-foot-high Cylinder centered on a point within range. A creature takes 2d10 Bludgeoning damage and 4d6 Cold damage on a failed save.'),
    ).toMatchObject({ shape: 'cylinder', type: 'bludgeoning', types: ['bludgeoning', 'cold'], sizeFeet: 20 })
  })

  it('reads walls by their length, or their panels end to end', () => {
    expect(
      spell('Wall of Fire', '120 feet', ['fire'], 'You create a wall of fire on a solid surface within range. You can make the wall up to 60 feet long, 20 feet high, and 1 foot thick, or a ringed wall up to 20 feet in diameter, 20 feet high, and 1 foot thick.'),
    ).toEqual({ shape: 'wall', type: 'fire', types: ['fire'], sizeFeet: 60, origin: 'point' })
    expect(
      spell('Blade Barrier', '90 feet', ['force'], 'You create a wall of whirling blades made of magical energy. The wall appears within range and lasts for the duration. You make a straight wall up to 100 feet long, 20 feet high, and 5 feet thick.'),
    ).toMatchObject({ shape: 'wall', sizeFeet: 100 })
    expect(
      spell('Wall of Ice', '120 feet', ['cold'], 'You create a wall of ice on a solid surface within range. You can form it into a hemispherical dome or a globe with a radius of up to 10 feet, or you can shape a flat surface made up of ten 10-foot-square panels.'),
    ).toMatchObject({ shape: 'wall', sizeFeet: 100 })
  })

  it('reads the template shapes and where they start', () => {
    expect(
      spell('Burning Hands', '15 feet', ['fire'], 'A thin sheet of flames shoots forth from you. Each creature in a 15-foot Cone makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save or half as much damage on a successful one.'),
    ).toEqual({ shape: 'cone', type: 'fire', types: ['fire'], sizeFeet: 15, origin: 'caster' })
    expect(
      spell('Lightning Bolt', '100 feet', ['lightning'], 'A stroke of lightning forming a 100-foot-long, 5-foot-wide Line blasts out from you in a direction you choose. Each creature in the Line makes a Dexterity saving throw, taking 8d6 Lightning damage on a failed save.'),
    ).toEqual({ shape: 'line', type: 'lightning', types: ['lightning'], sizeFeet: 100, widthFeet: 5, origin: 'caster' })
    expect(
      spell('Thunderwave', '15 feet', ['thunder'], 'You unleash a wave of thunderous energy. Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you.'),
    ).toMatchObject({ shape: 'cube', sizeFeet: 15, origin: 'caster' })
    expect(
      spell('Moonbeam', '120 feet', ['radiant'], 'A silvery beam of pale light shines down in a 5-foot-radius, 40-foot-high Cylinder centered on a point within range. On a failed save, a creature takes 2d10 Radiant damage.'),
    ).toMatchObject({ shape: 'cylinder', sizeFeet: 5, origin: 'point' })
  })

  it('reads a radius circle on the ground as a sphere, and a light radius as nothing', () => {
    expect(
      spell('Earthquake', '500 feet', ['bludgeoning'], 'For the duration, an intense tremor rips through the ground in a 100-foot-radius circle centered on that point. A creature takes 5d6 Bludgeoning damage.'),
    ).toMatchObject({ shape: 'sphere', sizeFeet: 100, origin: 'point' })
    expect(
      spell('Maelstrom', '120 feet', ['bludgeoning'], 'A swirling mass of 5-foot-deep water appears in a 30-foot radius centered on a point you can see within range. A creature takes 6d6 bludgeoning damage.'),
    ).toMatchObject({ shape: 'sphere', sizeFeet: 30 })
    expect(
      spell('Produce Flame', 'self', ['fire'], 'A flickering flame appears in your hand, and it sheds Bright Light in a 20-foot radius and Dim Light for an additional 20 feet. The target takes 1d8 Fire damage.'),
    ).toMatchObject({ shape: 'self' })
  })

  it('keeps a spell on its caster when its range is Self and it has no area', () => {
    expect(
      spell('Armor of Agathys', 'self', ['cold'], 'Protective magical frost surrounds you. You gain 5 Temporary Hit Points. If a creature hits you with a melee attack roll before the spell ends, the creature takes 5 Cold damage.'),
    ).toEqual({ shape: 'self', type: 'cold', types: ['cold'] })
  })

  it('ignores a frontmatter type that is not a damage type', () => {
    expect(spell('Odd', '60 feet', ['Fire ', 'sonic'], 'The target takes 1d6 fire damage.')).toEqual({ shape: 'single', type: 'fire', types: ['fire'] })
  })
})

describe('an animation spec in words (MYDND-338)', () => {
  it('names the shape, its size, where it starts and its types', () => {
    expect(describeAnimation({ shape: 'sphere', type: 'fire', types: ['fire'], sizeFeet: 20, origin: 'point' })).toBe('Sphere · 20 ft radius · at a point · Fire')
    expect(describeAnimation({ shape: 'line', type: 'lightning', types: ['lightning'], sizeFeet: 100, widthFeet: 5, origin: 'caster' })).toBe(
      'Line · 100 × 5 ft · from the caster · Lightning',
    )
    expect(describeAnimation({ shape: 'cube', type: 'thunder', types: ['thunder'], sizeFeet: 15, origin: 'caster' })).toBe('Cube · 15 ft · from the caster · Thunder')
    expect(describeAnimation({ shape: 'cone', type: 'fire', types: ['fire'], sizeFeet: 15, origin: 'caster' })).toBe('Cone · 15 ft long · from the caster · Fire')
    expect(describeAnimation({ shape: 'wall', type: 'fire', types: ['fire'], sizeFeet: 60, origin: 'point' })).toBe('Wall · 60 ft long · at a point · Fire')
  })

  it('leaves out an emanation’s origin, and counts targets', () => {
    expect(describeAnimation({ shape: 'emanation', type: 'radiant', types: ['radiant', 'necrotic'], sizeFeet: 15, origin: 'caster' })).toBe(
      'Emanation · 15 ft radius · Radiant + Necrotic',
    )
    expect(describeAnimation({ shape: 'chain', type: 'lightning', types: ['lightning'], targets: 4 })).toBe('Chain · 4 targets · Lightning')
    expect(describeAnimation({ shape: 'single', type: 'healing', types: ['healing'] })).toBe('Single target · Healing')
  })
})
