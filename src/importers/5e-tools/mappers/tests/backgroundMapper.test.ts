import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { mapBackground } from '../../'

describe('background mapper — 2024 edition (Acolyte / XPHB)', () => {
  it('maps frontmatter, tags, subtitle, body, vault-background fence, and export_hash', async () => {
    const note = await mapBackground({
      name: 'Acolyte',
      source: 'XPHB',
      srd52: true,
      ability: [
        { choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [2, 1] } } },
        { choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [1, 1, 1] } } },
      ],
      feats: [{ 'magic initiate; cleric|xphb': true }],
      skillProficiencies: [{ insight: true, religion: true }],
      toolProficiencies: [{ "calligrapher's supplies": true }],
      startingEquipment: [
        {
          A: [
            { item: 'book|xphb', displayName: 'Book (Prayers)' },
            { item: "calligrapher's supplies|xphb" },
            { item: 'holy symbol|xphb' },
            { item: 'parchment|xphb', quantity: 10 },
            { item: 'robe|xphb' },
            { value: 800 },
          ],
          B: [{ value: 5000 }],
        },
      ],
      entries: [
        {
          type: 'list',
          style: 'list-hang-notitle',
          items: [
            { type: 'item', name: 'Ability Scores:', entry: 'Intelligence, Wisdom, Charisma' },
            { type: 'item', name: 'Feat:', entry: '{@feat Magic Initiate|XPHB} (Cleric)' },
            { type: 'item', name: 'Skill Proficiencies:', entry: '{@skill Insight|XPHB}, {@skill Religion|XPHB}' },
            { type: 'item', name: 'Tool Proficiency:', entry: "{@item Calligrapher's Supplies|XPHB}" },
            {
              type: 'item',
              name: 'Equipment:',
              entry: "Choose A or B: (A) {@item Calligrapher's Supplies|XPHB}, Book (prayers), 8 GP; or (B) 50 GP",
            },
          ],
        },
      ],
    })

    expect(note.kind).toBe('background')
    expect(note.name).toBe('Acolyte')

    // Edition derived from source XPHB
    expect(note.markdown).toContain('source: "XPHB"')
    expect(note.markdown).toContain('edition: "5.5e"')

    // Origin feat
    expect(note.markdown).toContain('origin_feat: "Magic Initiate (Cleric)"')

    // Abilities (sorted alphabetically: cha, int, wis)
    expect(note.markdown).toContain('abilities:')
    expect(note.markdown).toContain('  - "cha"')
    expect(note.markdown).toContain('  - "int"')
    expect(note.markdown).toContain('  - "wis"')

    // Skill proficiencies in frontmatter
    expect(note.markdown).toContain('skill_proficiencies:')
    expect(note.markdown).toContain('  - "insight"')
    expect(note.markdown).toContain('  - "religion"')

    // Tags
    expect(note.markdown).toContain('  - "background"')
    expect(note.markdown).toContain('  - "ability/cha"')
    expect(note.markdown).toContain('  - "ability/int"')
    expect(note.markdown).toContain('  - "ability/wis"')
    expect(note.markdown).toContain('  - "feat/magic-initiate-cleric"')

    // Subtitle in body heading — abilities sorted alphabetically: cha, int, wis
    expect(note.markdown).toContain('Charisma/Intelligence/Wisdom · Magic Initiate (Cleric) | Source: XPHB')

    // Overview bullet in body — feat references become wiki links
    expect(note.markdown).toContain('- **Ability Scores:** Intelligence, Wisdom, Charisma')
    expect(note.markdown).toContain('- **Feat:**')
    expect(note.markdown).toContain('Magic Initiate')
    expect(note.markdown).toContain('- **Skill Proficiencies:** Insight, Religion')

    // vault-background fence
    expect(note.markdown).toContain('```vault-background')
    expect(note.markdown).toContain('  - key: "overview"')
    expect(note.markdown).toContain('ability_options:')
    expect(note.markdown).toContain('skill_proficiencies:')
    expect(note.markdown).toContain('tool_proficiencies:')
    expect(note.markdown).toContain('starting_equipment:')

    // Export hash
    expect(note.markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })

  it('handles feat key with semicolon-subtype: "magic initiate; cleric|xphb" → "Magic Initiate (Cleric)"', async () => {
    const note = await mapBackground({
      name: 'Test Background',
      source: 'XPHB',
      feats: [{ 'magic initiate; cleric|xphb': true }],
      entries: [],
    })
    expect(note.markdown).toContain('origin_feat: "Magic Initiate (Cleric)"')
    expect(note.markdown).toContain('  - "feat/magic-initiate-cleric"')
  })

  it('handles simple feat key without subtype: "aberrant dragonmark|efa" → "Aberrant Dragonmark"', async () => {
    const note = await mapBackground({
      name: 'Aberrant Heir',
      source: 'EFA',
      feats: [{ 'aberrant dragonmark|efa': true }],
      entries: [],
    })
    expect(note.markdown).toContain('origin_feat: "Aberrant Dragonmark"')
  })
})


describe('background mapper — older edition (Acolyte / PHB)', () => {
  it('omits origin_feat, abilities, and ability_options when absent; still maps skills, features, tables', async () => {
    const note = await mapBackground({
      name: 'Acolyte',
      source: 'PHB',
      reprintedAs: ['Acolyte|XPHB'],
      skillProficiencies: [{ insight: true, religion: true }],
      startingEquipment: [
        {
          _: [
            { item: 'holy symbol|phb', displayName: 'holy symbol (gift)' },
            { special: 'sticks of incense', quantity: 5 },
          ],
        },
      ],
      entries: [
        {
          type: 'list',
          style: 'list-hang-notitle',
          items: [
            { type: 'item', name: 'Skill Proficiencies:', entry: '{@skill Insight}, {@skill Religion}' },
            { type: 'item', name: 'Languages:', entry: 'Two of your choice' },
          ],
        },
        {
          type: 'entries',
          name: 'Feature: Shelter of the Faithful',
          entries: ['As an acolyte, you command the respect of those who share your faith.'],
          data: { isFeature: true },
        },
      ],
    })

    // older edition derives 5.0e
    expect(note.markdown).toContain('source: "PHB"')
    expect(note.markdown).toContain('edition: "5.0e"')

    // These fields must be absent
    expect(note.markdown).not.toContain('origin_feat:')
    expect(note.markdown).not.toContain('abilities:')

    // Skills still present
    expect(note.markdown).toContain('skill_proficiencies:')
    expect(note.markdown).toContain('  - "insight"')

    // Tags — no ability/ or feat/ tags
    expect(note.markdown).not.toContain('ability/')
    expect(note.markdown).not.toContain('feat/')

    // Subtitle uses just "Background"
    expect(note.markdown).toContain('*Background | Source: PHB*')

    // Overview bullet
    expect(note.markdown).toContain('- **Skill Proficiencies:** Insight, Religion')
    expect(note.markdown).toContain('- **Languages:** Two of your choice')

    // Named feature section in fence traits
    expect(note.markdown).toContain('"feature-shelter-of-the-faithful"')
    expect(note.markdown).toContain('Feature: Shelter of the Faithful')
    expect(note.markdown).toContain('As an acolyte, you command the respect')

    // vault-background fence present without ability_options
    expect(note.markdown).toContain('```vault-background')
    expect(note.markdown).not.toContain('ability_options:')
    expect(note.markdown).toContain('starting_equipment:')
    expect(note.markdown).toContain('  - A:')
    expect(note.markdown).not.toContain('  - _:')

    expect(note.markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })
})


describe('background mapper — edge cases', () => {
  it('normalizes multiword skills only in the vault skill data', async () => {
    const note = await mapBackground({
      name: 'Skill Test',
      source: 'PHB',
      skillProficiencies: [
        { 'Sleight of Hand': true, 'Animal Handling': true },
        { choose: { from: ['sleight of hand', 'animal handling', 'stealth'], count: 2 } },
      ],
      entries: [],
    })
    const frontmatter = note.markdown.match(/^---\n([\s\S]*?)\n---/)?.[1]
    const fence = note.markdown.match(/```vault-background\n([\s\S]*?)\n```/)?.[1]
    expect(frontmatter).toBeDefined()
    expect(fence).toBeDefined()
    expect(parse(frontmatter!).skill_proficiencies).toEqual(['animal handling', 'sleight of hand'])
    expect(parse(fence!).skill_proficiencies).toEqual([
      { sleight_of_hand: true, animal_handling: true },
      { choose: { from: ['sleight_of_hand', 'animal_handling', 'stealth'], count: 2 } },
    ])
  })

  it('falls back to unknown source when source is absent', async () => {
    const note = await mapBackground({ name: 'Mystery Background', entries: [] })
    expect(note.markdown).toContain('source: "unknown"')
  })

  it('skips anyFromCategory feat entries — no origin_feat', async () => {
    const note = await mapBackground({
      name: 'No Fixed Feat',
      source: 'XYZ',
      feats: [{ anyFromCategory: true }],
      entries: [],
    })
    expect(note.markdown).not.toContain('origin_feat:')
  })

  it('renders tables inside named sections', async () => {
    const note = await mapBackground({
      name: 'Anthropologist',
      source: 'ToA',
      skillProficiencies: [{ insight: true, religion: true }],
      entries: [
        {
          type: 'list',
          style: 'list-hang-notitle',
          items: [{ type: 'item', name: 'Skill Proficiencies:', entry: 'Insight, Religion' }],
        },
        {
          type: 'entries',
          name: 'Cultural Chameleon',
          entries: [
            'Some intro with {@spell Fireball|XPHB|Fireball}.',
            {
              type: 'table',
              colLabels: ['d8', 'Culture'],
              colStyles: ['col-1', 'col-11'],
              rows: [
                ['1', 'Aarakocra'],
                ['2', 'Dwarf'],
                ['3', '{@spell Fireball|XPHB|Fireball}'],
              ],
            },
          ],
        },
      ],
    })

    expect(note.markdown).toContain('Cultural Chameleon')
    expect(note.markdown).toContain('Some intro with [[spells/fireball|Fireball]].')
    expect(note.markdown).toContain('| d8 | Culture |')
    expect(note.markdown).toContain('| 1 | Aarakocra |')
    expect(note.markdown).toContain('| 2 | Dwarf |')
    expect(note.markdown).toContain('| 3 | [[spells/fireball\\|Fireball]] |')
  })

  it('sorts and deduplicates abilities from weighted choices', async () => {
    const note = await mapBackground({
      name: 'Multi-ability',
      source: 'XYZ',
      ability: [
        { choose: { weighted: { from: ['cha', 'str', 'dex'], weights: [2, 1] } } },
        { choose: { weighted: { from: ['cha', 'str', 'dex'], weights: [1, 1, 1] } } },
      ],
      entries: [],
    })
    // Sorted alphabetically and deduplicated
    const abilitiesBlock = note.markdown.match(/abilities:\n((?:\s+-\s+"[a-z]+"\n)*)/)?.[1] ?? ''
    const keys = [...abilitiesBlock.matchAll(/"([a-z]+)"/g)].map(m => m[1])
    expect(keys).toEqual([...keys].sort())
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('background mapper — tags in the starting equipment (Investigator / VRGR, MYDND-489)', () => {
  it('writes a displayName as plain text, and leaves an item reference as it is', async () => {
    const note = await mapBackground({
      name: 'Investigator',
      source: 'VRGR',
      startingEquipment: [
        {
          _: [
            'magnifying glass|phb',
            {
              item: 'trinket|phb',
              displayName:
                'evidence from a past case (choose one or roll for a trinket from the {@item Horror Trinket|VRGR|Horror Trinkets})',
            },
          ],
        },
      ],
      entries: [],
    })

    const fence = /```vault-background\r?\n([\s\S]*?)```/.exec(note.markdown)?.[1] ?? ''
    expect((parse(fence) as { starting_equipment: unknown }).starting_equipment).toEqual([
      {
        A: [
          'magnifying glass|phb',
          {
            item: 'trinket|phb',
            displayName: 'evidence from a past case (choose one or roll for a trinket from the Horror Trinkets)',
          },
        ],
      },
    ])
  })
})
