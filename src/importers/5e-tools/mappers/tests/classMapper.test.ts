import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { noteProblems } from '../../../../derive/noteProblems.js'
import { mapClass } from '../classMapper'

function extractVaultClassFence(markdown: string): Record<string, unknown> {
  const match = markdown.match(/```vault-class\n([\s\S]*?)\n```/)
  expect(match).not.toBeNull()
  return parse(match![1]) as Record<string, unknown>
}

describe('mapClass', () => {
  it('maps a spellcasting class (Artificer EFA) with progression table, starting equipment, and vault-class fence', async () => {
    const note = await mapClass(
      {
        name: 'Artificer',
        source: 'EFA',
        edition: 'one',
        primaryAbility: [{ int: true }],
        hd: { number: 1, faces: 8 },
        proficiency: ['con', 'int'],
        spellcastingAbility: 'int',
        casterProgression: 'artificer',
        preparedSpellsProgression: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15],
        preparedSpellsChange: 'restLong',
        cantripProgression: [2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4],
        startingProficiencies: {
          skills: [{ choose: { from: ['arcana', 'history', 'investigation'], count: 2 } }],
          weapons: ['simple'],
          tools: ["{@item Thieves' Tools|XPHB}", "{@item Tinker's Tools|XPHB}"],
          armor: ['light', 'medium', 'shield'],
        },
        startingEquipment: {
          defaultData: [
            {
              A: [{ item: 'studded leather armor|xphb' }, { item: 'dagger|xphb' }, { value: 1600 }],
              B: [{ value: 15000 }],
            },
          ],
          entries: ['{@i Choose A or B:} (A) {@item Studded Leather Armor|XPHB}, {@item Dagger|XPHB}, and 16 GP; or (B) 150 GP'],
        },
        multiclassing: {
          proficienciesGained: {
            skills: [{ choose: { from: ['arcana', 'history'], count: 1 } }],
            tools: ["{@item Tinker's Tools|XPHB}"],
            armor: ['light', 'medium', 'shield'],
          },
        },
        classTableGroups: [
          {
            colLabels: ['Plans Known', '{@filter Cantrips|spells|level=0|class=artificer}'],
            rows: [
              ['—', 2],
              [4, 2],
            ],
          },
          {
            title: 'Spell Slots per Spell Level',
            colLabels: ['{@filter 1|spells|level=1|class=artificer}', '{@filter 2|spells|level=2|class=artificer}'],
            rowsSpellProgression: [
              [2, 0],
              [2, 0],
            ],
          },
        ],
        classFeatures: [
          'Spellcasting|Artificer|EFA|1|EFA',
          'Ability Score Improvement|Artificer|EFA|4|EFA',
          'Epic Boon|Artificer|EFA|19|EFA',
        ],
        subclassTitle: 'Artificer Subclass',
      },
      {
        classFeatures: [
          {
            name: 'Spellcasting',
            source: 'EFA',
            className: 'Artificer',
            classSource: 'EFA',
            level: 1,
            entries: ['You channel magical energy through objects.'],
          },
          {
            name: 'Ability Score Improvement',
            source: 'EFA',
            className: 'Artificer',
            classSource: 'EFA',
            level: 4,
            entries: ['You gain the {@feat Ability Score Improvement|XPHB} feat.'],
          },
          {
            name: 'Epic Boon',
            source: 'EFA',
            className: 'Artificer',
            classSource: 'EFA',
            level: 19,
            entries: ['You gain an Epic Boon feat.'],
          },
        ],
      },
    )

    expect(note.kind).toBe('class')
    expect(note.name).toBe('Artificer')
    expect(note.slug).toBeUndefined()

    expect(note.markdown).toContain('title: "Artificer"')
    expect(note.markdown).toContain('edition: "5.5e"')
    expect(note.markdown).toContain('type: "class"')
    expect(note.markdown).toContain('hit_die: "d8"')
    expect(note.markdown).toContain('primary_ability: "INT"')
    expect(note.markdown).toContain('spellcasting_ability: "INT"')
    expect(note.markdown).toContain('| Level | PB | Features | Plans Known | Cantrips | 1 | 2 |')
    expect(note.markdown).toContain('| 1st | +2 | Spellcasting | — | 2 | 2 | — |')
    expect(note.markdown).toContain('### Level 1: Spellcasting')

    const fence = extractVaultClassFence(note.markdown)
    expect(fence.name).toBe('Artificer')
    expect(fence.hit_die).toBe(8)
    expect(fence.spellcasting_ability).toBe('int')

    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBe('artificer')
    expect((data.classTableGroups as Array<{ colLabels: string[] }>)[0].colLabels).toEqual([
      'Plans Known',
      'Cantrips',
    ])
    expect((data.classTableGroups as Array<{ colLabels: string[] }>)[1].colLabels).toEqual(['1', '2'])
    expect(noteProblems('class', fence)).toEqual([])
    expect(data.saveProficiencies).toEqual(['con', 'int'])
    expect(data.skillChoices).toEqual({ count: 2, options: ['arcana', 'history', 'investigation'] })
    expect(data.startingEquipment).toEqual({
      a: [{ item: 'studded leather armor' }, { item: 'dagger' }, { value: 16 }],
      b: [{ value: 150 }],
    })
    expect(data.multiclassProficiencies).toEqual({
      armor: ['light', 'medium', 'shield'],
      tools: ["Tinker's Tools"],
      skills: { count: 1, options: ['arcana', 'history'] },
    })

    const features = fence.features as Array<Record<string, unknown>>
    expect(features.find(f => f.name === 'Ability Score Improvement')?.choices).toEqual({ type: 'asi' })
    expect(features.find(f => f.name === 'Epic Boon')?.choices).toEqual({ type: 'boon' })
  })

  it('maps a non-caster Monk with Ki Points, Martial Arts dice, Unarmored Movement, and nested refClassFeature', async () => {
    const note = await mapClass(
      {
        name: 'Monk',
        source: 'PHB',
        edition: 'classic',
        hd: { number: 1, faces: 8 },
        proficiency: ['str', 'dex'],
        startingProficiencies: {
          skills: [{ choose: { from: ['acrobatics', 'stealth'], count: 2 } }],
          weapons: ['simple', '{@item shortsword|phb|shortswords}'],
        },
        multiclassing: {
          requirements: { dex: 13, wis: 13 },
          proficienciesGained: { weapons: ['simple', '{@item shortsword|phb|shortswords}'] },
        },
        classTableGroups: [
          {
            colLabels: ['Martial Arts', 'Ki Points', 'Unarmored Movement'],
            rows: [
              [{ type: 'dice', toRoll: [{ number: 1, faces: 4 }], rollable: true }, 0, { type: 'bonusSpeed', value: 0 }],
              [{ type: 'dice', toRoll: [{ number: 1, faces: 4 }], rollable: true }, 2, { type: 'bonusSpeed', value: 10 }],
            ],
          },
        ],
        classFeatures: ['Ki|Monk||2'],
        subclassTitle: 'Monastic Tradition',
      },
      {
        classFeatures: [
          {
            name: 'Ki',
            source: 'PHB',
            className: 'Monk',
            classSource: 'PHB',
            level: 2,
            entries: [
              'Your training allows you to harness the mystic energy of ki.',
              { type: 'entries', entries: [{ type: 'refClassFeature', classFeature: 'Flurry of Blows|Monk||2' }] },
            ],
          },
          {
            name: 'Flurry of Blows',
            source: 'PHB',
            className: 'Monk',
            classSource: 'PHB',
            level: 2,
            entries: ['Spend 1 ki point to make two unarmed strikes as a bonus action.'],
          },
        ],
      },
    )

    expect(note.markdown).not.toContain('spellcasting_ability:')
    expect(note.markdown).toContain('| Level | PB | Features | Martial Arts | Ki Points | Unarmored Movement |')
    expect(note.markdown).toContain('| 1st | +2 | — | 1d4 | — | — |')
    expect(note.markdown).toContain('| 2nd | +2 | Flurry of Blows, Ki | 1d4 | 2 | +10 ft. |')
    expect(note.markdown).toContain('*See Class Feature: **Flurry of Blows***')
    expect(note.markdown).toContain('### Level 2: Flurry of Blows')

    const fence = extractVaultClassFence(note.markdown)
    expect(fence.spellcasting_ability).toBeUndefined()
    expect(fence.edition).toBe('5.0e')
    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBeUndefined()
    expect(Array.isArray(data.classTableGroups)).toBe(true)
  })

  it('maps Fighting Style choices and multiclassProficiencies { none: true } when absent', async () => {
    const note = await mapClass(
      {
        name: 'Paladin',
        source: 'XPHB',
        primaryAbility: [{ str: true, cha: true }],
        hd: { number: 1, faces: 10 },
        proficiency: ['wis', 'cha'],
        spellcastingAbility: 'cha',
        casterProgression: 'artificer',
        multiclassing: {},
        classFeatures: ['Fighting Style|Paladin|XPHB|2'],
      },
      {
        classFeatures: [
          {
            name: 'Fighting Style',
            source: 'XPHB',
            className: 'Paladin',
            classSource: 'XPHB',
            level: 2,
            entries: ['You gain a Fighting Style feat of your choice.'],
          },
        ],
      },
    )

    const fence = extractVaultClassFence(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBe('1/2-2024')
    expect(noteProblems('class', fence)).toEqual([])
    expect(data.multiclassProficiencies).toEqual({ none: true })
    const features = fence.features as Array<Record<string, unknown>>
    expect(features[0]?.choices).toEqual({ type: 'fighting_style' })
  })

  it('normalizes multiword skills only in vault class skill choices', async () => {
    const note = await mapClass({
      name: 'Skill Test',
      source: 'PHB',
      hd: { number: 1, faces: 8 },
      startingProficiencies: {
        skills: [{ choose: { from: ['sleight of hand', 'animal handling', 'arcana'], count: 1 } }],
      },
      multiclassing: {
        proficienciesGained: {
          skills: [{ choose: { from: ['sleight of hand', 'animal handling', 'stealth'], count: 1 } }],
        },
      },
    })
    const fence = extractVaultClassFence(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.skillChoices).toEqual({ count: 1, options: ['sleight_of_hand', 'animal_handling', 'arcana'] })
    expect(data.multiclassProficiencies).toEqual({
      skills: { count: 1, options: ['sleight_of_hand', 'animal_handling', 'stealth'] },
    })
    expect(note.markdown).toContain('**Skills:** Choose 1 from sleight of hand, animal handling, arcana')
    expect(note.markdown).toContain(
      '**Multiclassing Proficiencies Gained:** Skills (Choose 1 from sleight of hand, animal handling, stealth)',
    )
  })

  it('normalizes full casterProgression to "1", passes through spellsKnownProgression, and reports no noteProblems', async () => {
    const note = await mapClass({
      name: 'Bard',
      source: 'PHB',
      hd: { number: 1, faces: 8 },
      spellcastingAbility: 'cha',
      casterProgression: 'full',
      spellsKnownProgression: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
      cantripProgression: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      classTableGroups: [
        {
          colLabels: ['{@filter Cantrips Known|spells|level=0|class=Bard}', 'Spells Known'],
          rows: [[2, 4]],
        },
      ],
    })

    const fence = extractVaultClassFence(note.markdown)
    const data = fence.data as Record<string, unknown>
    expect(data.casterProgression).toBe('1')
    expect(data.spellsKnownProgression).toEqual([
      4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22,
    ])
    expect((data.classTableGroups as Array<{ colLabels: string[] }>)[0].colLabels).toEqual([
      'Cantrips Known',
      'Spells Known',
    ])
    expect(noteProblems('class', fence)).toEqual([])
  })

  it('distinguishes 1/2-2024 (Spellcasting at level 1) from 1/2 (Spellcasting at level 2)', async () => {
    const halfLevel1 = await mapClass({
      name: 'Lanternkeeper',
      source: 'HB',
      hd: { number: 1, faces: 8 },
      spellcastingAbility: 'wis',
      casterProgression: '1/2',
      classFeatures: ['Spellcasting|Lanternkeeper|HB|1'],
    })
    const halfLevel2 = await mapClass({
      name: 'Paladin',
      source: 'PHB',
      hd: { number: 1, faces: 10 },
      spellcastingAbility: 'cha',
      casterProgression: '1/2',
      classFeatures: ['Spellcasting|Paladin|PHB|2'],
    })

    const fence1 = extractVaultClassFence(halfLevel1.markdown)
    const fence2 = extractVaultClassFence(halfLevel2.markdown)
    expect((fence1.data as Record<string, unknown>).casterProgression).toBe('1/2-2024')
    expect((fence2.data as Record<string, unknown>).casterProgression).toBe('1/2')
    expect(noteProblems('class', fence1)).toEqual([])
    expect(noteProblems('class', fence2)).toEqual([])
  })

  it('leaves no tag in the fence: table headings and cells, multiclassing, equipment (MYDND-472)', async () => {
    const note = await mapClass({
      name: 'Warlock',
      source: 'HB',
      hd: { number: 1, faces: 8 },
      multiclassing: { proficienciesGained: { tools: ["{@item Thieves' Tools|XPHB}"] } },
      startingEquipment: {
        defaultData: [{ A: [{ item: '{@item Dagger|XPHB}', quantity: 2 }, '{@item Book|XPHB}', { item: 'rope|xphb' }, { value: 1500 }] }],
      },
      classTableGroups: [{
        colLabels: ['{@filter Invocations|optionalfeatures|feature type=ei}', 'Slot Level', 'Die'],
        rows: [[1, '{@filter 1st|spells|level=1|class=Warlock}', '{@dice 1d6}']],
      }],
    })
    expect(note.markdown).not.toContain('{@')
    const data = extractVaultClassFence(note.markdown).data as Record<string, unknown>
    expect(data.classTableGroups).toEqual([{ colLabels: ['Invocations', 'Slot Level', 'Die'], rows: [[1, '1st', '1d6']] }])
    expect(data.multiclassing).toEqual({ proficienciesGained: { tools: ["Thieves' Tools"] } })
    expect(data.startingEquipment).toEqual({ a: [{ item: 'Dagger', quantity: 2 }, { item: 'Book' }, { item: 'rope' }, { value: 15 }] })
  })
})
