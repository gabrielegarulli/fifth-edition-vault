import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { lineageOptions } from '@vault/derive/speciesChoices.js'
import { mapSpecies } from '../../'

function extractVaultSpeciesFence(markdown: string): Record<string, unknown> {
  const match = markdown.match(/```vault-species\n([\s\S]*?)\n```/)
  expect(match).not.toBeNull()
  return parse(match![1]) as Record<string, unknown>
}

describe('species mapper — 2024 edition (Dragonborn / XPHB)', () => {
  it('maps frontmatter, tags, subtitle, body, vault-species fence, and export_hash', async () => {
    const note = await mapSpecies({
      name: 'Dragonborn',
      source: 'XPHB',
      srd52: true,
      creatureTypes: ['humanoid'],
      size: ['M'],
      speed: 30,
      darkvision: 60,
      entries: [
        {
          type: 'entries',
          name: 'Draconic Ancestry',
          entries: [
            'Your lineage stems from a dragon progenitor.',
            {
              type: 'table',
              caption: 'Draconic Ancestors',
              colLabels: ['Dragon', 'Damage Type'],
              colStyles: ['col-6', 'col-6'],
              rows: [
                ['Black', 'Acid'],
                ['Blue', 'Lightning'],
              ],
            },
          ],
        },
        {
          type: 'entries',
          name: 'Breath Weapon',
          entries: [
            'When you take the {@action Attack|XPHB} action, you can exhale energy. You can use this Breath Weapon a number of times equal to your {@variantrule Proficiency|XPHB|Proficiency Bonus}.',
          ],
        },
        {
          type: 'entries',
          name: 'Draconic Flight',
          entries: [
            'When you reach character level 5, you can channel draconic magic to give yourself temporary flight.',
          ],
        },
      ],
    })

    expect(note.kind).toBe('species')
    expect(note.name).toBe('Dragonborn')

    // Frontmatter — edition from XPHB
    expect(note.markdown).toContain('source: "XPHB"')
    expect(note.markdown).toContain('edition: "5.5e"')
    expect(note.markdown).toContain('size: "Medium"')
    expect(note.markdown).toContain('speed: "30 ft."')
    expect(note.markdown).toContain('creature_type: "humanoid"')
    expect(note.markdown).toContain('darkvision: 60')

    // Tags
    expect(note.markdown).toContain('  - "species"')
    expect(note.markdown).toContain('  - "size/medium"')

    // Aliases
    expect(note.markdown).toContain('aliases:')
    expect(note.markdown).toContain('  - "Dragonborn"')

    // Subtitle in body heading
    expect(note.markdown).toContain('*Medium, 30 ft. | Source: XPHB*')

    // Trait prose in body
    expect(note.markdown).toContain('**Draconic Ancestry.** Your lineage stems from a dragon progenitor.')

    // Draconic Flight with level
    expect(note.markdown).toContain('**Draconic Flight.**')
    expect(note.markdown).toContain('character level 5')

    // vault-species fence
    expect(note.markdown).toContain('```vault-species')
    expect(note.markdown).toContain('traits:')
    expect(note.markdown).toContain('  - key: "draconic_ancestry"')
    expect(note.markdown).toContain('    name: "Draconic Ancestry"')
    expect(note.markdown).toContain('  - key: "breath_weapon"')
    expect(note.markdown).toContain('    name: "Breath Weapon"')
    expect(note.markdown).toContain('  - key: "draconic_flight"')
    expect(note.markdown).toContain('    level: 5')

    // Export hash
    expect(note.markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })
})

describe('species mapper — older edition (ability field ignored)', () => {
  it('ignores the ability field entirely — no str/dex/con/int/wis/cha anywhere in output', async () => {
    const note = await mapSpecies({
      name: 'Dwarf',
      source: 'PHB',
      size: ['M'],
      speed: 25,
      // Older-edition ability scores — MUST be ignored
      ability: [{ con: 2 }],
      entries: [
        {
          type: 'entries',
          name: 'Darkvision',
          entries: ['Accustomed to life underground, you have superior vision in dark and dim conditions.'],
        },
        {
          type: 'entries',
          name: 'Dwarven Resilience',
          entries: ['You have advantage on saving throws against poison.'],
        },
      ],
    })

    // The ability field must not appear anywhere in the output
    expect(note.markdown).not.toContain('ability')
    expect(note.markdown).not.toContain('"str"')
    expect(note.markdown).not.toContain('"dex"')
    expect(note.markdown).not.toContain('"con"')
    expect(note.markdown).not.toContain('"int"')
    expect(note.markdown).not.toContain('"wis"')
    expect(note.markdown).not.toContain('"cha"')

    // Normal output still present
    expect(note.markdown).toContain('source: "PHB"')
    expect(note.markdown).toContain('edition: "5.0e"')
    expect(note.markdown).toContain('size: "Medium"')
    expect(note.markdown).toContain('speed: "25 ft."')
    expect(note.markdown).toContain('  - key: "darkvision"')
    expect(note.markdown).toContain('  - key: "dwarven_resilience"')
  })
})

describe('species mapper — multi-size species', () => {
  it('maps Small or Medium species with two size tags', async () => {
    const note = await mapSpecies({
      name: 'Halfling',
      source: 'PHB',
      size: ['S', 'M'],
      speed: 30,
      entries: [
        {
          type: 'entries',
          name: 'Lucky',
          entries: ['When you roll a 1 on the d20 for an attack roll, ability check, or saving throw, you can reroll.'],
        },
      ],
    })

    expect(note.markdown).toContain('size: "Small or Medium"')
    expect(note.markdown).toContain('  - "size/small"')
    expect(note.markdown).toContain('  - "size/medium"')
    expect(note.markdown).toContain('*Small or Medium, 30 ft. | Source: PHB*')
  })
})

describe('species mapper — complex speed', () => {
  it('formats walk + fly speed correctly', async () => {
    const note = await mapSpecies({
      name: 'Aarakocra',
      source: 'DMG',
      size: ['M'],
      speed: { walk: 20, fly: 50 },
      entries: [],
    })

    expect(note.markdown).toContain('speed: "20 ft., Fly 50 ft."')
    expect(note.markdown).toContain('*Medium, 20 ft., Fly 50 ft. | Source: DMG*')
  })

  it('formats walk + swim speed correctly', async () => {
    const note = await mapSpecies({
      name: 'Triton',
      source: 'VGM',
      size: ['M'],
      speed: { walk: 30, swim: 30 },
      entries: [],
    })

    expect(note.markdown).toContain('speed: "30 ft., Swim 30 ft."')
  })
})

describe('species mapper — darkvision', () => {
  it('includes darkvision when present', async () => {
    const note = await mapSpecies({
      name: 'Tiefling',
      source: 'PHB',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      entries: [
        {
          type: 'entries',
          name: 'Darkvision',
          entries: ['Thanks to your infernal heritage, you have superior vision in dark and dim conditions.'],
        },
      ],
    })

    expect(note.markdown).toContain('darkvision: 60')
  })

  it('omits darkvision when absent', async () => {
    const note = await mapSpecies({
      name: 'Human',
      source: 'PHB',
      size: ['M'],
      speed: 30,
      entries: [],
    })

    expect(note.markdown).not.toContain('darkvision')
  })
})

describe('species mapper — table with wiki links in trait text', () => {
  it('escapes pipe inside wiki links in table cells with backslash', async () => {
    const note = await mapSpecies({
      name: 'Test Species',
      source: 'XPHB',
      size: ['M'],
      speed: 30,
      entries: [
        {
          type: 'entries',
          name: 'Special Trait',
          entries: [
            'Some intro.',
            {
              type: 'table',
              colLabels: ['Type', 'Effect'],
              rows: [
                ['Fire', '{@condition Burning|XPHB|Burning}'],
                ['Cold', '{@spell Ray of Frost|PHB|Ray of Frost}'],
              ],
            },
          ],
        },
      ],
    })

    // Inside the table, pipes in wiki links must be escaped
    expect(note.markdown).toContain('[[conditions/burning\\|Burning]]')
    expect(note.markdown).toContain('[[spells/ray-of-frost\\|Ray of Frost]]')
    // But outside the table (in prose) pipes should NOT be escaped
    expect(note.markdown).toContain('Some intro.')
  })
})

describe('species mapper — no creature_type for older editions', () => {
  it('omits creature_type when creatureTypes is absent', async () => {
    const note = await mapSpecies({
      name: 'Gnome',
      source: 'PHB',
      size: ['S'],
      speed: 25,
      entries: [],
    })

    expect(note.markdown).not.toContain('creature_type')
    expect(note.markdown).not.toContain('speciesSpellcasting:')
  })
})

describe('species mapper — speciesSpellcasting', () => {
  it('emits speciesSpellcasting ability choice when spells are present in trait text', async () => {
    const note = await mapSpecies({
      name: 'Tiefling',
      source: 'XPHB',
      size: ['M'],
      speed: 30,
      entries: [
        {
          type: 'entries',
          name: 'Fiendish Legacy',
          entries: ['You know the {@spell Thaumaturgy|XPHB} cantrip.'],
        },
      ],
    })

    expect(note.markdown).toContain('speciesSpellcasting:')
    expect(note.markdown).toContain('  trait: "Fiendish Legacy"')
    expect(note.markdown).toContain('  ability:')
    expect(note.markdown).toContain('    choose:')
    expect(note.markdown).toContain('      - "int"')
    expect(note.markdown).toContain('      - "wis"')
    expect(note.markdown).toContain('      - "cha"')
    expect(note.markdown).toContain('    - id: "thaumaturgy"')
    expect(note.markdown).toContain('      name: "Thaumaturgy"')
  })

  it('extracts 2024 lineages and cantripChoice from Elven Lineages table', async () => {
    const note = await mapSpecies({
      name: 'Elf',
      source: 'XPHB',
      size: ['M'],
      speed: 30,
      entries: [
        {
          type: 'entries',
          name: 'Elven Lineage',
          entries: [
            'Choose a lineage from the Elven Lineages table.',
            {
              type: 'table',
              caption: 'Elven Lineages',
              colLabels: ['Lineage', 'Level 1', 'Level 3', 'Level 5'],
              rows: [
                [
                  'Drow',
                  'The range of your {@sense Darkvision|XPHB} increases to 120 feet. You also know the {@spell Dancing Lights|XPHB} cantrip.',
                  '{@spell Faerie Fire|XPHB}',
                  '{@spell Darkness|XPHB}',
                ],
                [
                  'High Elf',
                  'You know the {@spell Prestidigitation|XPHB} cantrip. Whenever you finish a {@variantrule Long Rest|XPHB}, you can replace that cantrip with a different {@filter cantrip from the Wizard spell list|spells|level=0|class=Wizard}.',
                  '{@spell Detect Magic|XPHB}',
                  '{@spell Misty Step|XPHB}',
                ],
                [
                  'Wood Elf',
                  'Your {@variantrule Speed|XPHB} increases to 35 feet. You also know the {@spell Druidcraft|XPHB} cantrip.',
                  '{@spell Longstrider|XPHB}',
                  '{@spell Pass without Trace|XPHB}',
                ],
              ],
            },
          ],
        },
      ],
    })

    const fence = extractVaultSpeciesFence(note.markdown)
    const sc = fence.speciesSpellcasting as Record<string, unknown>
    expect(sc.trait).toBe('Elven Lineage')
    expect(sc.spells).toBeUndefined()
    const lineages = sc.lineages as Array<Record<string, unknown>>
    expect(lineages).toHaveLength(3)
    expect(lineages[0]).toMatchObject({
      name: 'Drow',
      spells: [
        { id: 'dancing-lights', name: 'Dancing Lights', level: 1, cantrip: true, kind: 'known' },
        { id: 'faerie-fire', name: 'Faerie Fire', level: 3, cantrip: false, kind: 'innate', uses: 1 },
        { id: 'darkness', name: 'Darkness', level: 5, cantrip: false, kind: 'innate', uses: 1 },
      ],
    })
    expect(lineages[1]).toMatchObject({
      name: 'High Elf',
      cantripChoice: { spellList: 'Wizard', level: 0, count: 1, replaces: 'Prestidigitation' },
    })
  })

  it('extracts both Fiendish Legacies and base Thaumaturgy spell for XPHB Tiefling', async () => {
    const note = await mapSpecies({
      name: 'Tiefling',
      source: 'XPHB',
      size: ['S', 'M'],
      speed: 30,
      additionalSpells: [
        {
          name: 'Abyssal',
          ability: { choose: ['int', 'wis', 'cha'] },
          known: { '1': ['thaumaturgy|xphb#c', 'poison spray|xphb#c'] },
          innate: { '3': { daily: { '1': ['ray of sickness|xphb'] } }, '5': { daily: { '1': ['hold person|xphb'] } } },
        },
      ],
      entries: [
        {
          type: 'entries',
          name: 'Fiendish Legacy',
          entries: [
            {
              type: 'table',
              caption: 'Fiendish Legacies',
              colLabels: ['Legacy', 'Level 1', 'Level 3', 'Level 5'],
              rows: [
                [
                  'Abyssal',
                  'You have {@variantrule Resistance|XPHB} to Poison damage. You also know the {@spell Poison Spray|XPHB} cantrip.',
                  '{@spell Ray of Sickness|XPHB}',
                  '{@spell Hold Person|XPHB}',
                ],
              ],
            },
          ],
        },
        {
          type: 'entries',
          name: 'Otherworldly Presence',
          entries: ['You know the {@spell Thaumaturgy|XPHB} cantrip.'],
        },
      ],
    })

    const fence = extractVaultSpeciesFence(note.markdown)
    const sc = fence.speciesSpellcasting as Record<string, unknown>
    expect(sc.spells).toEqual([
      { id: 'thaumaturgy', name: 'Thaumaturgy', level: 1, cantrip: true, kind: 'known' },
    ])
    expect((sc.lineages as Array<Record<string, unknown>>)).toHaveLength(1)
  })
})

// MYDND-333: 5etools keeps a subrace apart from its species; it lands as a
// lineage in the species' fence, in the shape derive's lineageOptions reads.
describe('species mapper: subraces as lineages', () => {
  const elf = {
    name: 'Elf',
    source: 'PHB',
    size: ['M'],
    speed: 30,
    entries: [{ type: 'entries', name: 'Keen Senses', entries: ['You have proficiency in the {@skill Perception} skill.'] }],
  }
  const subraces = [
    { name: 'Wood', source: 'PHB', raceName: 'Elf', raceSource: 'PHB', entries: [{ type: 'entries', name: 'Fleet of Foot', entries: ['Your base walking speed increases to 35 feet.'] }] },
    { name: 'High', source: 'PHB', raceName: 'Elf', raceSource: 'PHB', entries: [{ type: 'entries', name: 'Cantrip', entries: ['You know one cantrip of your choice from the wizard spell list.'] }] },
    { name: '', source: 'PHB', raceName: 'Elf', raceSource: 'PHB', entries: [] },
    { name: 'Wood', source: 'MPMM', raceName: 'Elf', raceSource: 'MPMM', entries: [] },
    { name: 'Hill', source: 'PHB', raceName: 'Dwarf', raceSource: 'PHB', entries: [] },
  ]

  it("offers this species' named subraces, by name, and lineageOptions reads them", async () => {
    const fence = extractVaultSpeciesFence((await mapSpecies(elf, { subraces })).markdown)
    const options = lineageOptions({ data: fence })
    expect(options.map(option => option.name)).toEqual(['High', 'Wood'])
    expect(options[1].traits).toEqual([expect.objectContaining({ name: 'Fleet of Foot', text: 'Your base walking speed increases to 35 feet.' })])
  })

  it('writes no subraces key for a species with none', async () => {
    const fence = extractVaultSpeciesFence((await mapSpecies(elf)).markdown)
    expect(fence).not.toHaveProperty('subraces')
  })
})
