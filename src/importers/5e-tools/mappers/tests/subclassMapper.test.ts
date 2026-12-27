import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { noteProblems } from '../../../../derive/noteProblems.js'
import { subclassDicePool } from '../../../../derive/classTable.js'
import { mapSubclass } from '../subclassMapper'
import type { FiveEToolsRecord } from '../../types'

function extractFenceYaml(markdown: string): Record<string, unknown> {
  const match = markdown.match(/```vault-subclass\n([\s\S]*?)\n```/)
  expect(match).not.toBeNull()
  return parse(match![1]) as Record<string, unknown>
}

describe('subclassMapper', () => {
  it('maps a spellcasting Paladin subclass with prepared spells, refSubclassFeature, and vault-subclass fence', async () => {
    const classes: FiveEToolsRecord[] = [
      { name: 'Paladin', source: 'XPHB', subclassTitle: 'Paladin Subclass' },
    ]
    const subclassFeatures: FiveEToolsRecord[] = [
      {
        name: 'Oath of Devotion',
        source: 'XPHB',
        className: 'Paladin',
        classSource: 'XPHB',
        subclassShortName: 'Devotion',
        subclassSource: 'XPHB',
        level: 3,
        entries: [
          '{@i Uphold the Ideals of Justice and Order}',
          'The Oath of Devotion binds Paladins to the ideals of justice and order.',
          { type: 'refSubclassFeature', subclassFeature: 'Oath of Devotion Spells|Paladin|XPHB|Devotion|XPHB|3' },
          { type: 'refSubclassFeature', subclassFeature: 'Sacred Weapon|Paladin|XPHB|Devotion|XPHB|3' },
        ],
      },
      {
        name: 'Oath of Devotion Spells',
        source: 'XPHB',
        className: 'Paladin',
        classSource: 'XPHB',
        subclassShortName: 'Devotion',
        subclassSource: 'XPHB',
        level: 3,
        entries: [
          'The magic of your oath ensures you always have certain spells ready.',
          {
            type: 'table',
            caption: 'Oath of Devotion Spells',
            colLabels: ['Paladin Level', 'Spells'],
            rows: [
              ['3', '{@spell Protection from Evil and Good|XPHB}, {@spell Shield of Faith|XPHB}'],
            ],
          },
        ],
      },
      {
        name: 'Sacred Weapon',
        source: 'XPHB',
        className: 'Paladin',
        classSource: 'XPHB',
        subclassShortName: 'Devotion',
        subclassSource: 'XPHB',
        level: 3,
        entries: ['When you take the {@action Attack|XPHB} action, imbue one Melee weapon.'],
      },
      {
        name: 'Aura of Devotion',
        source: 'XPHB',
        className: 'Paladin',
        classSource: 'XPHB',
        subclassShortName: 'Devotion',
        subclassSource: 'XPHB',
        level: 7,
        entries: ['You and your allies have {@variantrule Immunity|XPHB} to the {@condition Charmed|XPHB} condition.'],
      },
    ]

    const subclass: FiveEToolsRecord = {
      name: 'Oath of Devotion',
      shortName: 'Devotion',
      source: 'XPHB',
      className: 'Paladin',
      classSource: 'XPHB',
      additionalSpells: [
        {
          prepared: {
            '3': ['protection from evil and good|xphb', 'shield of faith|xphb'],
            '5': ['aid|xphb', 'zone of truth|xphb'],
          },
        },
      ],
      subclassFeatures: [
        'Oath of Devotion|Paladin|XPHB|Devotion|XPHB|3',
        'Aura of Devotion|Paladin|XPHB|Devotion|XPHB|7',
      ],
    }

    const note = await mapSubclass(subclass, { classes, subclassFeatures })
    expect(note.kind).toBe('subclass')
    expect(note.name).toBe('Oath of Devotion')

    expect(note.markdown).toContain('class: "Paladin"')
    expect(note.markdown).toContain('type: "subclass"')
    expect(note.markdown).toContain('subclass_title: "Paladin Subclass"')
    expect(note.markdown).toContain('edition: "5.5e"')
    expect(note.markdown).toContain('*Subclass for [[paladin|Paladin]] (Paladin Subclass) | Source: XPHB*')
    expect(note.markdown).toContain('### 📜 Always-Prepared Spells')
    expect(note.markdown).toContain('| **3rd** | protection from evil and good, shield of faith |')
    expect(note.markdown).toContain('### Archetype Feature Milestones')
    expect(note.markdown).toContain('### Level 3: Oath of Devotion')
    expect(note.markdown).toContain('### Level 3: Oath of Devotion Spells')
    expect(note.markdown).toContain('### Level 3: Sacred Weapon')
    expect(note.markdown).toContain('You and your allies have Immunity to the [[conditions/charmed|Charmed]] condition.')

    const fence = extractFenceYaml(note.markdown)
    expect(fence.name).toBe('Oath of Devotion')
    expect(fence.short_name).toBe('Devotion')
    expect(fence.class_name).toBe('Paladin')
    expect(fence.class_source).toBe('XPHB')
    expect(fence.source).toBe('XPHB')
    expect((fence.data as Record<string, unknown>).additionalSpells).toEqual(subclass.additionalSpells)

    const features = fence.features as Array<{ name: string; level: number; description: string }>
    expect(features.map(f => `${f.level}:${f.name}`)).toEqual([
      '3:Oath of Devotion',
      '3:Oath of Devotion Spells',
      '3:Sacred Weapon',
      '7:Aura of Devotion',
    ])
    expect(features.find(f => f.name === 'Aura of Devotion')?.description).toBe(
      'You and your allies have Immunity to the Charmed condition.',
    )
  })

  it('preserves Monk Ki / Focus Point resourceName in additionalSpells', async () => {
    const classes: FiveEToolsRecord[] = [
      { name: 'Monk', source: 'PHB', subclassTitle: 'Monastic Tradition' },
    ]
    const subclassFeatures: FiveEToolsRecord[] = [
      {
        name: 'Way of Shadow',
        source: 'PHB',
        className: 'Monk',
        classSource: 'PHB',
        subclassShortName: 'Shadow',
        subclassSource: 'PHB',
        level: 3,
        entries: [
          'Monks of the Way of Shadow follow stealth.',
          { type: 'refSubclassFeature', subclassFeature: 'Shadow Arts|Monk||Shadow||3' },
        ],
      },
      {
        name: 'Shadow Arts',
        source: 'PHB',
        className: 'Monk',
        classSource: 'PHB',
        subclassShortName: 'Shadow',
        subclassSource: 'PHB',
        level: 3,
        consumes: { name: 'Ki', amount: 2 },
        entries: ['Spend 2 ki points to cast {@spell darkness}.'],
      },
    ]
    const subclass: FiveEToolsRecord = {
      name: 'Way of Shadow',
      shortName: 'Shadow',
      source: 'PHB',
      className: 'Monk',
      classSource: 'PHB',
      additionalSpells: [
        {
          known: { '3': ['minor illusion#c'] },
          innate: { '3': { resource: { '2': ['darkness', 'darkvision'] } } },
          resourceName: 'Ki',
          ability: 'wis',
        },
      ],
      subclassFeatures: ['Way of Shadow|Monk||Shadow||3'],
    }

    const note = await mapSubclass(subclass, { classes, subclassFeatures })
    expect(note.markdown).toContain('edition: "5.0e"')
    expect(note.markdown).not.toContain('Always-Prepared Spells')

    const fence = extractFenceYaml(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.additionalSpells).toEqual(subclass.additionalSpells)
    expect((fence.features as Array<{ name: string }>).map(f => f.name)).toEqual([
      'Shadow Arts',
      'Way of Shadow',
    ])
  })

  it('preserves 1/3 caster progression and spellcasting fields in vault-subclass data', async () => {
    const subclass: FiveEToolsRecord = {
      name: 'Warrior of the Mystic Arts',
      shortName: 'Mystic Arts',
      source: 'AU',
      className: 'Monk',
      classSource: 'XPHB',
      spellcastingAbility: 'wis',
      casterProgression: '1/3',
      preparedSpellsProgression: [0, 0, 3, 4, 4],
      cantripProgression: [0, 0, 2, 2, 2],
      preparedSpellsChange: 'level',
      additionalSpells: [
        {
          expanded: {
            '3': [{ all: 'level=0|class=Sorcerer' }],
          },
        },
      ],
      subclassFeatures: ['Warrior of the Mystic Arts|Monk|XPHB|Mystic Arts|AU|3|AU'],
    }

    const note = await mapSubclass(subclass, {
      classes: [{ name: 'Monk', source: 'XPHB', subclassTitle: 'Monk Subclass' }],
      subclassFeatures: [
        {
          name: 'Warrior of the Mystic Arts',
          source: 'AU',
          className: 'Monk',
          classSource: 'XPHB',
          subclassShortName: 'Mystic Arts',
          subclassSource: 'AU',
          level: 3,
          entries: ['Weave martial and mystic arts.'],
        },
      ],
    })

    const fence = extractFenceYaml(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBe('1/3')
    expect(data.spellcastingAbility).toBe('wis')
    expect(data.preparedSpellsProgression).toEqual([0, 0, 3, 4, 4])
    expect(data.cantripProgression).toEqual([0, 0, 2, 2, 2])
    expect(data.preparedSpellsChange).toBe('level')
    expect(data.spellList).toBe('Sorcerer')
    expect(data.additionalSpells).toEqual(subclass.additionalSpells)
    expect(noteProblems('subclass', fence)).toEqual([])
  })

  it('maps a non-caster subclass without Always-Prepared Spells section', async () => {
    const subclass: FiveEToolsRecord = {
      name: 'Way of the Long Death',
      shortName: 'Long Death',
      source: 'SCAG',
      className: 'Monk',
      classSource: 'PHB',
      subclassFeatures: ['Way of the Long Death|Monk||Long Death|SCAG|3'],
    }

    const note = await mapSubclass(subclass, {
      classes: [{ name: 'Monk', source: 'PHB', subclassTitle: 'Monastic Tradition' }],
      subclassFeatures: [
        {
          name: 'Way of the Long Death',
          source: 'SCAG',
          className: 'Monk',
          classSource: 'PHB',
          subclassShortName: 'Long Death',
          subclassSource: 'SCAG',
          level: 3,
          entries: ['Obsessed with the mechanics of dying.'],
        },
      ],
    })

    expect(note.markdown).not.toContain('Always-Prepared Spells')
    expect(note.markdown).toContain('### Level 3: Way of the Long Death')
    const fence = extractFenceYaml(note.markdown)
    expect((fence.data as Record<string, unknown>).additionalSpells).toBeUndefined()
  })

  it('passes through spellsKnownProgression and derives spellList for PHB third-casters with no noteProblems', async () => {
    const subclass: FiveEToolsRecord = {
      name: 'Eldritch Knight',
      shortName: 'Eldritch Knight',
      source: 'PHB',
      className: 'Fighter',
      classSource: 'PHB',
      casterProgression: '1/3',
      spellcastingAbility: 'int',
      cantripProgression: [0, 0, 2, 2, 2],
      spellsKnownProgression: [0, 0, 3, 4, 4],
      additionalSpells: [
        {
          expanded: {
            '3': [{ all: 'level=1|class=Wizard' }],
          },
        },
      ],
    }

    const note = await mapSubclass(subclass, {
      classes: [{ name: 'Fighter', source: 'PHB', subclassTitle: 'Martial Archetype' }],
    })

    const fence = extractFenceYaml(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBe('1/3')
    expect(data.spellcastingAbility).toBe('int')
    expect(data.spellsKnownProgression).toEqual([0, 0, 3, 4, 4])
    expect(data.spellList).toBe('Wizard')
    expect(noteProblems('subclass', fence)).toEqual([])
  })

  // The Soulknife's own table: `subclassDicePool` reads the pool off it.
  it('leaves no tag in a subclass table, and its dice pool still reads (MYDND-472)', async () => {
    const parents = { className: 'Rogue', classSource: 'XPHB', subclassShortName: 'Soulknife', subclassSource: 'XPHB' }
    const note = await mapSubclass(
      {
        name: 'Soulknife',
        shortName: 'Soulknife',
        source: 'XPHB',
        className: 'Rogue',
        classSource: 'XPHB',
        subclassFeatures: ['Psionic Power|Rogue|XPHB|Soulknife|XPHB|3'],
        subclassTableGroups: [{
          colLabels: ['{@tip Die Size|Soulknife Energy Die Size}', '{@tip Number|Soulknife Energy Die Number}'],
          rows: [[0, 0], [0, 0], ['{@dice D6}', 4]],
        }],
      },
      {
        subclassFeatures: [{
          name: 'Psionic Power',
          source: 'XPHB',
          ...parents,
          level: 3,
          entries: ['It is represented by your Psionic Energy Dice. You regain one of them when you finish a Short Rest.'],
        }],
      },
    )
    expect(note.markdown).not.toContain('{@')
    const fence = extractFenceYaml(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.subclassTableGroups).toEqual([{ colLabels: ['Die Size', 'Number'], rows: [[0, 0], [0, 0], ['D6', 4]] }])
    const features = fence.features as Array<{ name: string; description: string }>
    expect(subclassDicePool(data, features, 3)).toMatchObject({ name: 'Psionic Energy Dice', uses: 4, die: 6, shortRestRegain: 1 })
  })
})
