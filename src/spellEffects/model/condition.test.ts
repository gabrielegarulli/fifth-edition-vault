import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { fireShots, perPart, volleySummary } from './attack'
import {
  conditionImmunitiesFrom,
  formatConditionOutcomes,
  isCharacterNote,
  isImmuneToCondition,
  parseSpellConditions,
  parseSpellSave,
  spellCastSpec,
  woundedFormula,
  resolveAtlasConditionId,
  toppleDc,
} from './condition'
import { areaCastSummary, resolveAreaCast } from './save'

describe('parseSpellConditions (MYDND-323)', () => {
  it('parses area and single-target save conditions from 5.5e and 2014 prose', () => {
    expect(
      parseSpellConditions(
        'Each creature (other than you) in the area when you cast the spell must succeed on a Strength saving throw or have the [[Restrained]] condition until the spell ends.',
      ),
    ).toEqual({ trigger: 'save', save: 'STR', halfOnSave: false, conditions: ['restrained'] })

    expect(
      parseSpellConditions(
        'When the grease appears, each creature standing in its area must succeed on a Dexterity saving throw or have the [[Prone]] condition.',
      ),
    ).toEqual({ trigger: 'save', save: 'DEX', halfOnSave: false, conditions: ['prone'] })

    expect(
      parseSpellConditions(
        'One Humanoid you can see within range makes a Wisdom saving throw. On a failed save, the target has the [[Charmed]] condition until the spell ends.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['charmed'] })

    expect(
      parseSpellConditions(
        'The target must succeed on a Wisdom saving throw or become [[frightened]] of you until the spell ends.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['frightened'] })

    expect(
      parseSpellConditions(
        'The target must succeed on a Constitution saving throw or take 1d4 necrotic damage and fall [[prone]].',
      ),
    ).toEqual({ trigger: 'save', save: 'CON', halfOnSave: false, conditions: ['prone'] })
  })

  it('captures multiple simultaneous conditions (Hypnotic Pattern, Hideous Laughter)', () => {
    expect(
      parseSpellConditions(
        'Each creature in the area who can see the pattern must succeed on a Wisdom saving throw or have the [[Charmed]] condition for the duration. While [[Charmed]], the creature has the [[Incapacitated]] condition and a Speed of 0.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['charmed', 'incapacitated'] })

    expect(
      parseSpellConditions(
        'One creature of your choice makes a Wisdom saving throw. On a failed save, it has the [[Prone]] and [[Incapacitated]] conditions for the duration.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['prone', 'incapacitated'] })
  })

  it('captures choice conditions without applying both (Blindness/Deafness)', () => {
    expect(
      parseSpellConditions(
        'One creature that you can see within range must succeed on a Constitution saving throw, or it has the [[Blinded]] or [[Deafened]] condition (your choice) for the duration.',
      ),
    ).toEqual({
      trigger: 'save',
      save: 'CON',
      halfOnSave: false,
      conditions: ['blinded'],
      choices: ['blinded', 'deafened'],
    })
  })

  it('distinguishes 2024 on-hit Ray of Sickness from 2014 hit-then-save Ray of Sickness', () => {
    expect(
      parseSpellConditions(
        'Make a ranged spell attack against the target. On a hit, the target takes 2d8 Poison damage and has the [[Poisoned]] condition until the end of your next turn.',
      ),
    ).toEqual({ trigger: 'hit', save: null, halfOnSave: false, conditions: ['poisoned'] })

    expect(
      parseSpellConditions(
        'Make a ranged spell attack against the target. On a hit, the target takes 2d8 poison damage and must make a Constitution saving throw. On a failed save, it is also [[poisoned]] until the end of your next turn.',
      ),
    ).toEqual({ trigger: 'hit', save: 'CON', halfOnSave: false, conditions: ['poisoned'] })
  })

  it('ignores curing, removal, immunity, non-benefit, and multi-save escalation clauses', () => {
    // Faerie Fire: "can't benefit from the [[Invisible]] condition"
    expect(
      parseSpellConditions(
        "Each creature in the Cube is also outlined if it fails a Dexterity saving throw. Affected creatures can't benefit from the [[Invisible]] condition.",
      ),
    ).toBeNull()

    // Lesser Restoration: removes conditions
    expect(
      parseSpellConditions(
        'You touch a creature and end one condition on it: [[Blinded]], [[Deafened]], [[Paralyzed]], or [[Poisoned]].',
      ),
    ).toBeNull()

    // Heroism: grants immunity to Frightened
    expect(
      parseSpellConditions('Until the spell ends, the creature is immune to the [[Frightened]] condition.'),
    ).toBeNull()

    // Invisibility: no save or attack
    expect(
      parseSpellConditions('A creature you touch has the [[Invisible]] condition until the spell ends.'),
    ).toBeNull()

    // Sleep: turn 1 is Incapacitated only, not Unconscious from second save
    expect(
      parseSpellConditions(
        'Each creature in a 5-foot-radius Sphere must succeed on a Wisdom saving throw or have the [[Incapacitated]] condition until the end of its next turn. If the target fails the second save, the target has the [[Unconscious]] condition for the duration.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['incapacitated'] })

    // Flesh to Stone: initial fail is Restrained only, not Petrified after three failed saves
    expect(
      parseSpellConditions(
        'The target makes a Constitution saving throw. On a failed save, it has the [[Restrained]] condition. On three failed saves, the target becomes [[Petrified]].',
      ),
    ).toEqual({ trigger: 'save', save: 'CON', halfOnSave: false, conditions: ['restrained'] })
  })

  // The wording below is the Lore vault's own: a survey of its spells found each
  // of these read as an imposition before (MYDND-323 review).
  it('reads the real notes: escalation, preconditions and the caster’s own cost are not impositions', () => {
    // Flesh to Stone as exported: "fails its saves three times", then the full-duration clause.
    expect(
      parseSpellConditions(
        [
          'The target makes a Constitution saving throw. On a failed save, it has the [[Restrained]] condition for the duration.',
          '',
          'A [[Restrained]] target makes another Constitution saving throw at the end of each of its turns. If it fails its saves three times, it is turned to stone and has the [[Petrified]] condition for the duration.',
          '',
          'If you maintain your Concentration on this spell for the entire possible duration, the target is [[Petrified]] until the condition is ended.',
        ].join('\n'),
      ),
    ).toEqual({ trigger: 'save', save: 'CON', halfOnSave: false, conditions: ['restrained'] })

    // Mind Spike: Invisible is the target's state it loses the benefit of, not one it gains.
    expect(
      parseSpellConditions(
        'The target makes a Wisdom saving throw, taking 3d8 Psychic damage on a failed save or half as much damage on a successful one. While you have this knowledge, the target can’t become hidden from you, and if it has the [[Invisible]] condition, it gains no benefit from that condition against you.',
      ),
    ).toBeNull()

    // Dispel Evil and Good: Break Enchantment ends Charmed or Frightened.
    expect(
      parseSpellConditions(
        [
          '**Break Enchantment.** As a Magic action, you touch a creature that is possessed by or has the [[Charmed]] or [[Frightened]] condition from one or more creatures of the types above.',
          '',
          '**Dismissal.** The target must succeed on a Charisma saving throw or be sent back to its home plane.',
        ].join('\n'),
      ),
    ).toBeNull()

    // Contact Other Plane: the caster is the one Incapacitated.
    expect(
      parseSpellConditions(
        'Make a DC 15 Intelligence saving throw. On a failed save, you take 6d6 Psychic damage and have the [[Incapacitated]] condition until you finish a Long Rest.',
      ),
    ).toBeNull()

    // Power Word Stun: "If the target has 150 Hit Points or fewer" is a threshold, and it still stuns.
    expect(
      parseSpellConditions(
        'If the target has 150 Hit Points or fewer, it has the [[Stunned]] condition. It makes a Constitution saving throw at the end of each of its turns.',
      ),
    ).toEqual({ trigger: 'cast', save: null, halfOnSave: false, conditions: ['stunned'] })
  })

  describe('when the damage and the save land (MYDND-415)', () => {
    const SMITE =
      'The target takes an extra 4d6 Psychic damage from the attack, and the target must succeed on a Wisdom saving throw or have the [[Stunned]] condition until the end of your next turn.'

    it("reads a smite's damage as landing whatever the save", () => {
      expect(parseSpellConditions(SMITE)).toEqual({
        trigger: 'save',
        save: 'WIS',
        halfOnSave: false,
        conditions: ['stunned'],
        damage: 'always',
        strike: true,
      })
    })

    it('reads the hit points a save is asked at', () => {
      expect(
        parseSpellConditions(
          'The target hit by the attack roll takes an extra 5d10 Force damage from the attack. If the attack reduces the target to 50 Hit Points or fewer, the target must succeed on a Charisma saving throw or be transported to a harmless demiplane for the duration. While there, the target has the [[Incapacitated]] condition.',
        ),
      ).toEqual({
        trigger: 'save',
        save: 'CHA',
        halfOnSave: false,
        conditions: ['incapacitated'],
        damage: 'always',
        strike: true,
        saveUpTo: 50,
      })
    })

    it('asks no save on the cast where the condition comes before any save is named', () => {
      expect(
        parseSpellConditions(
          'The target hit by the strike takes an extra 3d8 Radiant damage from the attack, and the target has the [[Blinded]] condition until the spell ends. At the end of each of its turns, the [[Blinded]] target makes a Constitution saving throw, ending the spell on itself on a success.',
        ),
      ).toEqual({ trigger: 'cast', save: null, halfOnSave: false, conditions: ['blinded'], damage: 'always', strike: true })
    })

    it.each([
      ['Geas', 'The target must succeed on a Wisdom saving throw or have the [[Charmed]] condition for the duration.\n\nWhile [[Charmed]], the creature takes 5d10 Psychic damage if it acts in a manner directly counter to your command.'],
      ['Ensnaring Strike', 'As you hit the target, it makes a Strength saving throw. On a failed save, the target has the [[Restrained]] condition until the spell ends.\n\nWhile [[Restrained]], the target takes 1d6 Piercing damage at the start of each of its turns.'],
    ])('reads the damage of %s as coming later', (_, note) => {
      expect(parseSpellConditions(note)).toMatchObject({ trigger: 'save', damage: 'later' })
    })

    it('leaves damage on the save where the save names dice of its own', () => {
      const spec = parseSpellConditions(
        'The target must succeed on a Strength saving throw or take 2d6 damage and have the [[Restrained]] condition. While [[Restrained]], the target takes 2d6 Bludgeoning damage at the start of each of its turns.',
      )
      expect(spec).toEqual({ trigger: 'save', save: 'STR', halfOnSave: false, conditions: ['restrained'] })
    })

    it('reads a push on the failed save, from the caster and nowhere else (MYDND-417)', () => {
      const pushed = (how: string): unknown =>
        parseSpellConditions(`The target must succeed on a Strength saving throw or be pushed ${how} and have the [[Prone]] condition.`)?.push
      expect(pushed('10 feet away from you')).toEqual({ feet: 10, ignoresSize: true })
      expect(pushed('10 feet away from you if it is Large or smaller')).toEqual({ feet: 10, ignoresSize: false })
      expect(pushed('10 feet away from that space')).toBeUndefined()
      expect(pushed('up to 20 feet')).toBeUndefined()
    })

    it('asks no single-target save for a spell whose save is not the cast', () => {
      expect(['Conjure Elemental', 'Dream', 'Earthquake', 'Prismatic Wall', 'Storm of Vengeance'].map(n => spellCastSpec(SMITE, n))).toEqual(
        [null, null, null, null, null],
      )
      expect(spellCastSpec(SMITE, 'Ringing Smite')?.save).toBe('WIS')
      expect(
        spellCastSpec('The target makes a Dexterity saving throw or takes 1d8 Radiant damage.', 'Sacred Flame'),
      ).toMatchObject({ trigger: 'save', save: 'DEX', conditions: [] })
    })
  })

  describe('damage a failed save does not decide (MYDND-445)', () => {
    // The notes' own words under no name: a book's spell named here would drop this file from the public repository.
    const CHARM = 'The target makes a Wisdom saving throw. On a failed save, the target has the [[Charmed]] condition for the duration.'

    it.each([
      ['at the end of each of its turns', 'The target must succeed on a Strength saving throw or be pulled underground for the duration.\n\nA creature pulled underground has the [[Blinded]] and [[Restrained]] conditions, has Total Cover, and takes 4d6 Bludgeoning damage at the end of each of its turns.'],
      ['at the start of each of its turns, after a semicolon', 'It must succeed on an Intelligence saving throw or have the [[Charmed]] condition.\n\nWhile [[Charmed]] in this way, the target hears a ballad; it takes 1d6 Psychic damage at the start of each of its turns.'],
      ['if it ends its turn beside the caster', `${CHARM} If the [[Charmed]] creature ends its turn within 5 feet of you, it takes 4d8 Psychic damage.`],
      ['when a save it repeats succeeds', `${CHARM}\n\nThe target makes a Wisdom saving throw whenever it takes damage and at the end of each of its turns for the duration. On a successful save, it takes 4d10 Psychic damage and the spell ends.`],
    ])('owes the damage it deals %s', (_, note) => {
      expect(parseSpellConditions(note)).toMatchObject({ trigger: 'save', damage: 'later' })
    })

    it('leaves the dice of the failure on the cast, whatever comes on later turns', () => {
      const spec = parseSpellConditions(
        'It makes a Constitution saving throw. On a failed save, it takes 3d8 Necrotic damage and has the [[Poisoned]] condition for the duration. On a successful save, it takes half as much damage only. A creature [[Poisoned]] in this way takes 1d8 Necrotic damage at the start of each of its turns.',
      )
      expect(spec).toEqual({ trigger: 'save', save: 'CON', halfOnSave: true, conditions: ['poisoned'] })
    })

    it.each([
      ['takes the damage only', 'On a failed save, the creature takes 2d6 Force damage and has the [[Stunned]] condition. On a successful save, the creature takes the damage only.'],
      ['takes the same dice', 'On a successful save, the target takes 5d10 psychic damage, and the spell ends. On a failed save, the target takes 5d10 psychic damage and is [[stunned]].'],
    ])('lands the same damage on a success that %s, and on no attack', (_, note) => {
      expect(parseSpellConditions(`The target makes a Constitution saving throw. ${note}`)).toEqual({
        trigger: 'save',
        save: 'CON',
        halfOnSave: false,
        conditions: ['stunned'],
        damage: 'always',
      })
    })

    it('guesses nothing where a success and a failure deal different dice', () => {
      const spec = parseSpellConditions(
        'The target makes a Constitution saving throw. On a successful save, the target takes 2d10 Psychic damage. On a failed save, the target takes 4d10 Psychic damage and has the [[Blinded]] condition.',
      )
      expect(spec).toEqual({ trigger: 'save', save: 'CON', halfOnSave: false, conditions: ['blinded'] })
    })

    it('reads damage a success alone takes, and offers neither what comes with a later step nor what ends the spell', () => {
      const song =
        "It makes a Wisdom saving throw. On a failed save, the creature is [[charmed]] until the start of your next turn. When the creature enters a space within 5 feet of you, it falls [[prone]]. On a successful save, the creature instead takes 2d8 Psychic damage.\n\nIf a creature [[charmed]] by this spell becomes [[deafened]], the spell's effects end on it."
      expect(parseSpellConditions(song)).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['charmed'], damage: 'success' })
    })
  })

  describe('a save whose two sides deal their own dice (MYDND-478)', () => {
    const sided = (success: string, failure: string, more = ''): string =>
      `This spell curses a creature. The target must make an Intelligence saving throw.\n\n**Successful Saving Throw.** On a successful save, the target takes 3d10 Force damage${success} and is aware of it.\n\n**Initial Effect.** On a failed save, the target takes 6d10 Force damage${failure} and is cursed.${more}`

    it('gives each side its own dice and conditions, and no choice between them', () => {
      const note = sided(', has the [[Incapacitated]] condition until the end of its next turn,', ', has the [[Stunned]] condition until the end of its next turn,')
      expect(spellCastSpec(note, 'Forgetting')).toEqual({
        trigger: 'save',
        save: 'INT',
        halfOnSave: false,
        conditions: ['stunned'],
        onSuccess: { dice: '3d10', conditions: ['incapacitated'] },
      })
    })

    it('asks for the save where neither side imposes anything, and leaves out what a later stage does', () => {
      const note = sided('', '', '\n\n**Stage 3.** The cursed creature has the [[Prone]] condition if it misses an attack roll.')
      expect(spellCastSpec(note, 'Forgetting')).toEqual({ trigger: 'save', save: 'INT', halfOnSave: false, conditions: [], onSuccess: { dice: '3d10', conditions: [] } })
    })

    it('is not read where both sides deal the same dice', () => {
      expect(spellCastSpec(sided('', ', has the [[Stunned]] condition').replace('3d10', '6d10'), 'Forgetting')).toMatchObject({ damage: 'always' })
    })
  })

  describe('a cast that only opens a menu of later actions (MYDND-478)', () => {
    const MENU = 'For the duration, you can use a Magic action to do one of the following.\n\n**Harm.** You prod the doll and deal 2d8 damage to the target.\n\n**Restrain.** The target has the [[Restrained]] condition until the end of your next turn.'

    it('asks the save, owes the damage and offers no condition of the menu', () => {
      expect(spellCastSpec(`A creature you touch makes a Constitution saving throw. On a failed save, its soul is bound to a doll. ${MENU}`, 'Doll')).toEqual({
        trigger: 'save',
        save: 'CON',
        halfOnSave: false,
        conditions: [],
        damage: 'later',
      })
    })

    it('keeps the condition the failed save itself imposes', () => {
      expect(spellCastSpec(`A creature you touch must succeed on a Constitution saving throw or have the [[Charmed]] condition. ${MENU}`, 'Doll')).toMatchObject({ conditions: ['charmed'], damage: 'later' })
    })

    it('leaves dice named above the menu on the cast', () => {
      expect(spellCastSpec(`A creature you touch makes a Constitution saving throw. On a failed save, it takes 4d6 Necrotic damage. ${MENU}`, 'Doll')?.damage).toBeUndefined()
    })
  })

  describe('what is and is not the cast\'s (MYDND-440)', () => {
    const SAVE = 'A creature must make a Dexterity saving throw, taking 10d6 damage on a failed save.'

    it('leaves a condition on a second save to that save', () => {
      expect(parseSpellConditions(`${SAVE} In addition, a Large or smaller creature that fails the save must succeed on a Strength saving throw or become [[restrained]] until the spell ends.`)).toBeNull()
      expect(parseSpellConditions(`${SAVE} In addition, the creature has the [[Prone]] condition.`)?.conditions).toEqual(['prone'])
    })

    it('reads a labelled bullet only where it says what the cast does', () => {
      const bullet = (when: string): string =>
        `You gain these benefits:\n\n- **Resistance:** You have Resistance to Fire damage.\n- **Pulse:** ${when} Each creature makes a Dexterity saving throw. On a failed save, a creature takes 2d6 damage and has the [[Prone]] condition.`
      expect(parseSpellConditions(bullet('When you cast this spell and at the start of each of your turns, you release a burst.'))).toMatchObject({ save: 'DEX', conditions: ['prone'] })
      expect(parseSpellConditions(bullet('The target falls.'))).toBeNull()
    })

    it('asks the one mind an illusion is in for its save, and owes the damage', () => {
      const phantasm = (seen: string): string =>
        `The target makes an Intelligence saving throw. On a failed save, you create a phantasmal object that is no larger than a 10-foot Cube and that is ${seen} for the duration. On each of your turns, such a phantasm can deal 2d8 Psychic damage to the target.`
      expect(spellCastSpec(phantasm('perceivable only to the target'), 'Phantasmal Force')).toEqual({ trigger: 'save', save: 'INT', halfOnSave: false, conditions: [], damage: 'later' })
      expect(spellCastSpec(phantasm('plain to everyone'), 'Phantasmal Force')).toBeNull()
    })
  })

  it('offers conditions listed as separate options one at a time (Eyebite, Divine Word, Reality Break)', () => {
    // Eyebite: bold option paragraphs.
    expect(
      parseSpellConditions(
        [
          'One creature of your choice must succeed on a Wisdom saving throw or be affected by one of the following effects of your choice.',
          '',
          '**Asleep.** The target has the [[Unconscious]] condition.',
          '',
          '**Panicked.** The target has the [[Frightened]] condition.',
          '',
          '**Sickened.** The target has the [[Poisoned]] condition.',
        ].join('\n'),
      ),
    ).toEqual({
      trigger: 'save',
      save: 'WIS',
      halfOnSave: false,
      conditions: ['unconscious', 'frightened', 'poisoned'],
      choices: ['unconscious', 'frightened', 'poisoned'],
    })

    // Divine Word: a table keyed on hit points; one row applies, so each is offered alone.
    expect(
      parseSpellConditions(
        [
          'Each creature of your choice in range makes a Charisma saving throw. On a failed save, a target suffers an effect based on its current Hit Points.',
          '',
          '| Hit Points | Effect |',
          '| --- | --- |',
          '| 31-40 | The target has the [[Blinded]] and [[Deafened]] conditions for 10 minutes. |',
          '| 41-50 | The target has the [[Deafened]] condition for 1 minute. |',
        ].join('\n'),
      ),
    ).toMatchObject({ conditions: ['blinded', 'deafened'], choices: ['blinded', 'deafened'] })

    expect(
      parseSpellConditions(
        'One creature must succeed on a Wisdom saving throw or have the [[Prone]] and [[Incapacitated]] conditions for the duration.',
      ),
    ).toEqual({ trigger: 'save', save: 'WIS', halfOnSave: false, conditions: ['prone', 'incapacitated'] })
  })
})

describe('parseSpellSave (MYDND-398)', () => {
  const INFLICT =
    'A creature you touch makes a Constitution saving throw, taking 2d10 Necrotic damage on a failed save or half as much damage on a successful one.'
  const RAY =
    'A beam of enervating energy shoots from you toward a creature within range. The target must make a Constitution saving throw. On a successful save, the target has Disadvantage on the next attack roll it makes until the start of your next turn.\n\nOn a failed save, the target has Disadvantage on Strength-based D20 Tests for the duration.'

  it('reads the save of a single-target spell that imposes no condition, and whether it halves', () => {
    expect(parseSpellConditions(INFLICT)).toBeNull()
    expect(parseSpellSave(INFLICT, 'Inflict Wounds')).toEqual({ trigger: 'save', save: 'CON', halfOnSave: true, conditions: [] })
    expect(parseSpellConditions(RAY)).toBeNull()
    expect(parseSpellSave(RAY, 'Ray of Enfeeblement')).toEqual({ trigger: 'save', save: 'CON', halfOnSave: false, conditions: [] })
  })

  it.each([
    ['Sacred Flame', 'The target must succeed on a Dexterity saving throw or take 1d8 Radiant damage.', 'DEX', false],
    ['Phantasmal Killer', 'The target makes a Wisdom saving throw. On a successful save, the target takes half as much damage, and the spell ends.', 'WIS', true],
    ['Lightning Lure', 'The target must succeed on a Strength saving throw or be pulled up to 10 feet in a straight line toward you.', 'STR', false],
  ])('knows %s by name, and reads its save from the note (MYDND-413)', (spell, note, save, halfOnSave) => {
    expect(parseSpellSave(note, spell)).toEqual({ trigger: 'save', save, halfOnSave, conditions: [] })
  })

  it('reads the bigger die a wounded target takes, and changes only the die (MYDND-413)', () => {
    const toll =
      'The target must succeed on a Wisdom saving throw or take 1d8 Necrotic damage. If the target is missing any of its Hit Points, it instead takes 1d12 Necrotic damage.'
    expect(parseSpellSave(toll, 'Toll the Dead')).toMatchObject({ save: 'WIS', halfOnSave: false, woundedDie: 12 })
    expect(woundedFormula('1d8', 12)).toBe('1d12')
    expect(woundedFormula('4d8+5', 12)).toBe('4d12+5')
  })

  it('takes no save from a spell outside its table, whose save may be a wall’s or a trap’s', () => {
    const wall =
      'When the wall appears, each creature in its area makes a Dexterity saving throw, taking 5d8 Fire damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellSave(wall, 'Wall of Fire')).toBeNull()
  })

  it('rolls no save for a 2014 note that makes a spell attack, nor for one that names none', () => {
    const legacy = 'Make a melee spell attack against a creature you can reach. On a hit, the target takes 3d10 necrotic damage.'
    expect(parseSpellSave(legacy, 'Inflict Wounds')).toBeNull()
    expect(parseSpellSave(`${legacy} It then makes a Constitution saving throw.`, 'Inflict Wounds')).toBeNull()
  })
})

describe('parseSpellArea with Square and conditions (MYDND-323)', () => {
  it('parses Entangle (20-foot square) and Grease (10-foot square) with their conditions', () => {
    const entangle = parseSpellArea(
      'Grasping plants sprout from the ground in a 20-foot square within range. Each creature (other than you) in the area must succeed on a Strength saving throw or have the [[Restrained]] condition until the spell ends.',
      '90 feet',
    )
    expect(entangle).toMatchObject({
      shape: 'square',
      kind: 'Square',
      sizeFeet: 20,
      origin: 'point',
      save: 'STR',
      conditions: ['restrained'],
    })

    const grease = parseSpellArea(
      'Nonflammable grease covers the ground in a 10-foot square centered on a point within range. Each creature standing in its area must succeed on a Dexterity saving throw or have the [[Prone]] condition.',
      '60 feet',
    )
    expect(grease).toMatchObject({
      shape: 'square',
      kind: 'Square',
      sizeFeet: 10,
      origin: 'point',
      save: 'DEX',
      conditions: ['prone'],
    })
  })
})

describe('conditionImmunitiesFrom & isCharacterNote (MYDND-323)', () => {
  it('reads condition_immunities from bestiary statblock notes', () => {
    const note = [
      '```statblock',
      'name: Air Elemental',
      'immunities: Poison',
      'condition_immunities: Exhaustion, Grappled, Paralyzed, Petrified, Poisoned, Prone, Restrained, Unconscious',
      '```',
    ].join('\n')
    const immunities = conditionImmunitiesFrom(note)
    expect(isImmuneToCondition('prone', immunities)).toBe(true)
    expect(isImmuneToCondition('Restrained', immunities)).toBe(true)
    expect(isImmuneToCondition('charmed', immunities)).toBe(false)
    expect(isCharacterNote(note)).toBe(false)
  })

  it('reads condition_immunity from PC vault-vitals and charsheet fences, ignoring damage immunities', () => {
    const pc = [
      '---',
      'vc_ddb_id: "local:gibbs"',
      '---',
      '```charsheet',
      'name: Gibbs',
      'defenses:',
      '  - type: immunity',
      '    value: poison',
      '  - type: condition_immunity',
      '    value: charmed',
      'worn_defenses:',
      '  - type: condition_immunity',
      '    value: frightened',
      '```',
      '```vault-vitals',
      'hp: { damage: 0, temp: 0 }',
      'defenses:',
      '  - type: condition_immunity',
      '    value: prone',
      '```',
    ].join('\n')
    const immunities = conditionImmunitiesFrom(pc)
    expect(immunities.sort()).toEqual(['charmed', 'frightened', 'prone'])
    expect(isImmuneToCondition('poisoned', immunities)).toBe(false)
    expect(isCharacterNote(pc)).toBe(true)
  })
})

describe('resolveAtlasConditionId & toppleDc (MYDND-323)', () => {
  it('matches active map definitions by name or id suffix, and falls back to dnd5e-<slug> only without collectionRules', () => {
    const defs = [
      { id: 'custom-prone-id', name: 'Prone' },
      { id: 'pf2e-frightened', name: 'Spooked' },
    ]
    expect(resolveAtlasConditionId('prone', defs)).toBe('custom-prone-id')
    expect(resolveAtlasConditionId('frightened', defs)).toBe('pf2e-frightened')
    expect(resolveAtlasConditionId('charmed', defs)).toBeNull()

    expect(resolveAtlasConditionId('restrained', null)).toBe('dnd5e-restrained')
    // A map in no game system: Atlas offers no conditions there, so nothing is guessed.
    expect(resolveAtlasConditionId('prone', [])).toBeNull()
    expect(resolveAtlasConditionId('not-a-condition', null)).toBeNull()
  })

  it('computes Topple DC as 8 + PB + attack ability modifier', () => {
    const abilities = [
      { label: 'STR', mod: 4 },
      { label: 'DEX', mod: 2 },
    ]
    expect(toppleDc(abilities, 3, 'STR')).toBe(15)
    expect(toppleDc(abilities, 3, 'DEX')).toBe(13)
    expect(toppleDc(abilities, 3)).toBe(15)
    expect(toppleDc(abilities, undefined, 'STR')).toBeNull()
  })
})

describe('fireShots & resolveAreaCast with condition riders (MYDND-323)', () => {
  it('applies direct on-hit conditions on a hit and skips on a miss', async () => {
    const inflicted: { id: string; conditions: readonly string[] }[] = []
    const volley = await fireShots({
      spell: 'Ray of Sickness',
      shots: [
        { id: 'g1', label: 'Goblin 1', ac: 13 },
        { id: 'g2', label: 'Goblin 2', ac: 13 },
      ],
      damage: [{ formula: '2d8', type: 'poison' }],
      attack: async label => (label.includes('Goblin 1') ? { total: 16, modifier: 5 } : { total: 9, modifier: 5 }),
      rollDamage: async () => ({ total: 9 }),
      play: () => {},
      hurt: perPart(async () => ({ dealt: 9, defence: null, current: 3, max: 12 })),
      condition: { conditions: ['poisoned'], save: null },
      inflict: async (id, conditions) => {
        inflicted.push({ id, conditions })
        return [{ condition: 'poisoned', status: 'applied', atlasId: 'dnd5e-poisoned', vitalsSynced: false }]
      },
    })
    expect(inflicted).toEqual([{ id: 'g1', conditions: ['poisoned'] }])
    expect(volleySummary('Ray of Sickness', volley)).toContain('Goblin 1: Poisoned')
  })

  it('rolls Topple CON save on a hit: applies Prone on fail, skips on save', async () => {
    const inflicted: string[] = []
    const failVolley = await fireShots({
      spell: 'Battleaxe',
      shots: [{ id: 'g1', label: 'Goblin', ac: 13 }],
      damage: [{ formula: '1d8+4', type: 'slashing' }],
      attack: async () => ({ total: 17, modifier: 7 }),
      rollDamage: async () => ({ total: 8 }),
      play: () => {},
      hurt: perPart(async () => ({ dealt: 8, defence: null, current: 4, max: 12 })),
      condition: { conditions: ['prone'], save: { ability: 'CON', dc: 15 }, source: 'Topple' },
      saveOf: async () => ({ saveMod: 1 }),
      rollSave: async () => ({ total: 11 }),
      inflict: async id => {
        inflicted.push(id)
        return [{ condition: 'prone', status: 'applied', atlasId: 'dnd5e-prone', vitalsSynced: false }]
      },
    })
    expect(inflicted).toEqual(['g1'])
    expect(volleySummary('Battleaxe', failVolley)).toContain('Goblin: Prone')

    const saveVolley = await fireShots({
      spell: 'Battleaxe',
      shots: [{ id: 'g1', label: 'Goblin', ac: 13 }],
      damage: [{ formula: '1d8+4', type: 'slashing' }],
      attack: async () => ({ total: 17, modifier: 7 }),
      rollDamage: async () => ({ total: 8 }),
      play: () => {},
      hurt: perPart(async () => ({ dealt: 8, defence: null, current: 4, max: 12 })),
      condition: { conditions: ['prone'], save: { ability: 'CON', dc: 15 }, source: 'Topple' },
      saveOf: async () => ({ saveMod: 1 }),
      rollSave: async () => ({ total: 15 }),
      inflict: async id => {
        inflicted.push(id)
        return []
      },
    })
    expect(inflicted).toEqual(['g1'])
    expect(volleySummary('Battleaxe', saveVolley)).toContain('Goblin saved vs Topple (15 vs DC 15)')
  })

  it("lands a hit's condition on a target its state fails outright, with no roll and no modifier (MYDND-403)", async () => {
    let rolled = 0
    const inflicted: string[] = []
    const volley = await fireShots({
      spell: 'Ensnaring Bolt',
      shots: [{ id: 'g1', label: 'Goblin', ac: 13 }],
      damage: [],
      attack: async () => ({ total: 17, modifier: 7 }),
      rollDamage: async () => null,
      play: () => {},
      hurt: perPart(async () => null),
      condition: { conditions: ['restrained'], save: { ability: 'STR', dc: 15 } },
      saveOf: async () => ({ saveMod: null, fails: 'Stunned' }),
      rollSave: async () => {
        rolled += 1
        return { total: 30 }
      },
      inflict: async id => {
        inflicted.push(id)
        return [{ condition: 'restrained', status: 'applied', atlasId: 'dnd5e-restrained', vitalsSynced: false }]
      },
    })
    expect(rolled).toBe(0)
    expect(inflicted).toEqual(['g1'])
    expect(volleySummary('Ensnaring Bolt', volley)).toContain('Goblin failed vs Ensnaring Bolt (Stunned)')
  })

  it('inflicts conditions on failed area saves and reports immunities cleanly', async () => {
    const result = await resolveAreaCast({
      spell: 'Entangle',
      area: { save: 'STR', halfOnSave: false },
      dc: 14,
      damage: null,
      targets: [
        { id: 'g1', label: 'Goblin', saveMod: -1 },
        { id: 'g2', label: 'Orc', saveMod: 3 },
        { id: 'e1', label: 'Air Elemental', saveMod: 2 },
      ],
      rollDamage: async () => null,
      rollSave: async target => ({ total: target.id === 'g2' ? 16 : 9 }),
      hurt: perPart(async () => null),
      conditions: ['restrained'],
      inflict: async id =>
        id === 'e1'
          ? [{ condition: 'restrained', status: 'immune' }]
          : [{ condition: 'restrained', status: 'applied', atlasId: 'dnd5e-restrained', vitalsSynced: false }],
    })
    const summary = areaCastSummary('Entangle', result)
    expect(summary).toContain('Goblin failed (9) → Restrained')
    expect(summary).toContain('Orc saved (16)')
    expect(summary).toContain('Air Elemental failed (9) → immune to Restrained')
    expect(formatConditionOutcomes([{ condition: 'prone', status: 'unsupported' }])).toEqual(['Prone not in map rules'])
  })
})
