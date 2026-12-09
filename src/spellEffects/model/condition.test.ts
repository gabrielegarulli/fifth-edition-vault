import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { fireShots, volleySummary } from './attack'
import {
  conditionImmunitiesFrom,
  formatConditionOutcomes,
  isCharacterNote,
  isImmuneToCondition,
  parseSpellConditions,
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
    ).toMatchObject({ trigger: 'save', save: 'CON', conditions: ['stunned'] })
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

describe('parseSpellArea with Square and conditions (MYDND-323)', () => {
  it('parses Entangle (20-foot square) and Grease (10-foot square) with their conditions', () => {
    const entangle = parseSpellArea(
      'Grasping plants sprout from the ground in a 20-foot square within range. Each creature (other than you) in the area must succeed on a Strength saving throw or have the [[Restrained]] condition until the spell ends.',
      'Entangle',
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
      'Grease',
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
      hurt: async () => ({ dealt: 9, defence: null, current: 3, max: 12 }),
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
      hurt: async () => ({ dealt: 8, defence: null, current: 4, max: 12 }),
      condition: { conditions: ['prone'], save: { ability: 'CON', dc: 15 }, source: 'Topple' },
      saveModOf: async () => 1,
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
      hurt: async () => ({ dealt: 8, defence: null, current: 4, max: 12 }),
      condition: { conditions: ['prone'], save: { ability: 'CON', dc: 15 }, source: 'Topple' },
      saveModOf: async () => 1,
      rollSave: async () => ({ total: 15 }),
      inflict: async id => {
        inflicted.push(id)
        return []
      },
    })
    expect(inflicted).toEqual(['g1'])
    expect(volleySummary('Battleaxe', saveVolley)).toContain('Goblin saved vs Topple (15 vs DC 15)')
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
      hurt: async () => null,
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
