import { describe, expect, it } from 'vitest'
import { mapFeat } from '../../'
import { noteProblems } from '@vault/derive/noteProblems.js'
import { parseNote } from '../../../../platform'

/** The vault-feat fence, parsed as the catalog parses it. */
function fenceOf(markdown: string): { benefits: Array<Record<string, unknown>> } {
  const match = /```vault-feat\n([\s\S]*?)\n```/.exec(markdown)
  if (!match) throw new Error('no vault-feat fence')
  const parsed = parseNote(`---\n${match[1]}\n---\n`).frontmatter
  const benefits: unknown = parsed.benefits
  return { benefits: Array.isArray(benefits) ? benefits.filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object') : [] }
}

describe('feat mapper', () => {
  it('maps metadata, prerequisites, tags, and nested benefits', async () => {
    const note = await mapFeat({
      name: 'Ability Score Improvement',
      source: 'XPHB',
      srd52: true,
      category: 'G',
      prerequisite: [{ level: 4 }],
      entries: [
        "Increase one ability score of your choice by 2, or increase two ability scores of your choice by 1.",
        { type: 'entries', name: 'Repeatable', entries: ['You can take this feat more than once.'] },
      ],
    })

    expect(note.kind).toBe('feat')
    expect(note.markdown).toContain('source: "XPHB"')
    expect(note.markdown).toContain('kind: "general"')
    expect(note.markdown).toContain('prerequisite: "Level 4+"')
    expect(note.markdown).toContain('  - "feat/general"')
    expect(note.markdown).not.toContain('srd-5-2-1')
    expect(note.markdown).toContain('**Repeatable.** You can take this feat more than once.')
    expect(fenceOf(note.markdown).benefits.map(b => b.key)).toContain('repeatable')
    expect(note.markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })

  it('creates a stable overview benefit for plain text entries and falls back to unknown source', async () => {
    const markdown = (await mapFeat({ name: 'Alert', category: 'O', entries: ['You notice danger.'] })).markdown
    expect(markdown).toContain('source: "unknown"')
    expect(fenceOf(markdown).benefits).toEqual([{ key: 'overview', text: 'You notice danger.' }])
    expect(markdown).toContain('benefit_count: 1')
  })

  it('maps ability increases and compound prerequisites', async () => {
    const markdown = (await mapFeat({
      name: 'Actor',
      category: 'G',
      prerequisite: [{ level: 4, ability: [{ cha: 13 }] }, { feature: ['Spellcasting', 'Pact Magic'] }, { race: ['Human'] }],
      ability: [{ cha: 1 }],
      entries: ['You gain the following benefits.'],
    })).markdown

    expect(markdown).toContain('prerequisite: "Level 4+, Charisma 13+; or Spellcasting or Pact Magic feature; or Human"')
    expect(markdown).toContain('abilities:')
    expect(markdown).toContain('  - "cha"')
    expect(fenceOf(markdown).benefits[0]).toEqual({
      key: 'ability_score_increase',
      name: 'Ability Score Increase',
      text: 'Increase Charisma score by 1, to a maximum of 20.',
      effects: [{ type: 'ability_score_choice', options: ['cha'], amount: 1, max: 20 }],
    })
  })

  // MYDND-351: 5etools reads each entry, and each ability inside one, as an
  // alternative; dnd-rules-engine's joinPrerequisiteAlternatives is the original.
  it.each([
    ['one entry, two abilities', [{ ability: [{ str: 13 }, { dex: 13 }] }], 'Strength or Dexterity 13+'],
    ['one ability object, two keys', [{ ability: [{ str: 13, dex: 13 }] }], 'Strength or Dexterity 13+'],
    ['abilities whose scores differ', [{ ability: [{ str: 13 }, { dex: 15 }] }], 'Strength 13+ or Dexterity 15+'],
    ['three abilities', [{ ability: [{ int: 13 }, { wis: 13 }, { cha: 13 }] }], 'Intelligence, Wisdom, or Charisma 13+'],
    ['Athlete: the shared level comes out first', [{ level: 4, ability: [{ str: 13 }] }, { level: 4, ability: [{ dex: 13 }] }], 'Level 4+, Strength or Dexterity 13+'],
    ['single parts that differ', [{ level: 4, race: ['Elf'] }, { level: 4, race: ['Half-Elf'] }], 'Level 4+, Elf or Half-Elf'],
    ['an alternative asking nothing past the shared part', [{ level: 4 }, { level: 4, race: ['Elf'] }], 'Level 4+'],
    ['Spellfire Adept: a feat or a feature', [{ level: 4, feat: ['spellfire spark|frhof'] }, { level: 4, feature: ['Spellcasting', 'Pact Magic'] }], 'Level 4+, Spellfire spark feat or Spellcasting or Pact Magic feature'],
    // An alternative with a key the importer does not read never drops the
    // others: "Level 4+" alone would be easier than the book's.
    ['an alternative with a key left unread', [{ level: 4, featCategory: ['D'] }, { level: 4, race: ['Elf'] }], 'Level 4+, Elf'],
    // MYDND-354: a campaign is read, and says nothing, so it collapses the line.
    ['an alternative whose only other key is a campaign', [{ level: 4, campaign: ['Dragonlance'] }, { level: 4, race: ['Elf'] }], 'Level 4+'],
  ])('reads %s as alternatives', async (_case, prerequisite, expected) => {
    const markdown = (await mapFeat({ name: 'Probe', category: 'G', prerequisite, entries: ['Text.'] })).markdown
    expect(markdown).toContain(`prerequisite: "${expected}"`)
  })

  // MYDND-354: each key in the words of dnd-rules-engine's featPrerequisiteParts,
  // the data the real record holds.
  it.each([
    ['proficiency: armor (Heavily Armored)', [{ proficiency: [{ armor: 'medium' }] }], 'Proficiency with medium armor'],
    ['proficiency: shields (Shield Master)', [{ level: 4, proficiency: [{ armor: 'shield' }] }], 'Level 4+, Proficiency with shields'],
    ['proficiency: a weapon group (Strike of the Giants)', [{ proficiency: [{ weaponGroup: 'martial' }] }], 'Proficiency with martial weapons'],
    ['proficiency: a skill', [{ proficiency: [{ skill: ['sleight of hand'] }] }], 'Proficiency in Sleight Of Hand'],
    ['proficiency: three tools as alternatives (Inscription Adept)', [{ level: 4, proficiency: [{ tool: ["calligrapher's supplies"] }, { tool: ["cartographer's tools"] }, { tool: ["painter's supplies"] }] }], "Level 4+, Proficiency with calligrapher's supplies, cartographer's tools, or painter's supplies"],
    ['proficiency: mixed kinds as alternatives', [{ proficiency: [{ armor: 'light' }, { weaponGroup: 'martial' }] }], 'Proficiency with light armor or Proficiency with martial weapons'],
    ['proficiency: multi-key object as required together', [{ proficiency: [{ armor: 'light', weaponGroup: 'martial' }] }], 'Proficiency with light armor and Proficiency with martial weapons'],
    ['level as an object, with a class (Initiate of High Sorcery)', [{ campaign: ['Dragonlance'], level: { level: 1, class: { name: 'Sorcerer', visible: true } } }, { campaign: ['Dragonlance'], level: { level: 1, class: { name: 'Wizard' } } }], 'Level 1 Sorcerer or Level 1 Wizard'],
    ['level as an object, without a class', [{ level: { level: 4 } }], 'Level 4+'],
    ['other (Aberrant Dragonmark)', [{ other: 'No other dragonmark' }], 'No other dragonmark'],
    ['otherSummary (Blessed Warrior)', [{ otherSummary: { entry: 'When Gaining the Level 2 Paladin Fighting Style Feature', entrySummary: 'Special' } }], 'When Gaining the Level 2 Paladin Fighting Style Feature'],
    ['spellcasting2020 (Spell Sniper, XPHB)', [{ level: 4, spellcasting2020: true }], 'Level 4+, Spellcasting or Pact Magic feature'],
    ['spellcastingFeature (Cartomancer)', [{ level: 4, spellcastingFeature: true }], 'Level 4+, Spellcasting or Pact Magic feature'],
    ['spellcasting (War Caster, PHB)', [{ spellcasting: true }], 'The ability to cast at least one spell'],
    ['race: capitalised, joined with commas (Prodigy)', [{ race: [{ name: 'half-elf' }, { name: 'half-orc' }, { name: 'human' }] }], 'Half-elf, Half-orc, or Human'],
    ['race: its displayEntry kept verbatim (Squat Nimbleness)', [{ race: [{ name: 'dwarf' }, { name: 'small race', displayEntry: 'a Small race' }] }], 'Dwarf or a Small race'],
    ['race: its subrace parenthesised (Drow High Magic)', [{ race: [{ name: 'elf', subrace: 'drow' }] }], 'Elf (drow)'],
    ['background (Rune Shaper)', [{ spellcastingFeature: true }, { background: [{ name: 'Rune Carver', displayEntry: '{@background Rune Carver|BGG}' }] }], 'Spellcasting or Pact Magic feature or Rune Carver background'],
    ['a campaign alone', [{ campaign: ['Eberron'] }], ''],
  ])('reads %s', async (_case, prerequisite, expected) => {
    const markdown = (await mapFeat({ name: 'Probe', category: 'G', prerequisite, entries: ['Text.'] })).markdown
    if (expected) expect(markdown).toContain(`prerequisite: "${expected}"`)
    else expect(markdown).not.toMatch(/^prerequisite:/m)
  })

  it('maps the 5etools fighting style category', async () => {
    const markdown = (await mapFeat({
      name: 'Archery',
      category: 'FS',
      prerequisite: [{ feature: 'Fighting Style' }],
      entries: ['You gain a +2 bonus to attack rolls you make with Ranged weapons.'],
    })).markdown

    expect(markdown).toContain('kind: "fighting_style"')
    expect(markdown).toContain('  - "feat/fighting_style"')
    expect(markdown).toContain('prerequisite: "Fighting Style feature"')
  })

  it('renders list entry items in the overview benefit', async () => {
    const markdown = (await mapFeat({
      name: 'Athletic',
      category: 'G',
      entries: [
        'You have undergone extensive physical training to gain the following benefits:',
        {
          type: 'list',
          items: ['Standing up uses only 5 feet of movement.', "Climbing doesn't cost extra movement."],
        },
      ],
    })).markdown

    expect(markdown).toContain('- Standing up uses only 5 feet of movement.')
    expect(markdown).toContain("- Climbing doesn't cost extra movement.")
    expect(fenceOf(markdown).benefits[0].text).toBe(
      "You have undergone extensive physical training to gain the following benefits:\n\n- Standing up uses only 5 feet of movement.\n- Climbing doesn't cost extra movement.",
    )
  })

  it('converts feat inline reference and dice tags', async () => {
    const markdown = (await mapFeat({
      name: 'Tagged Test Feat',
      category: 'G',
      entries: [
        'Gain {@item Shield|XBHP}, cast {@spell Fireball|XPHB|a fireball}, and learn {@variantrule Proficiency|XPHB}.',
        'Roll {@dice 1d10} or {@dice 2d6 + 3}.',
        {
          type: 'entries',
          name: 'Emanation Benefit',
          entries: [
            'Use {@itemProperty T|XPHB|Thrown}.',
            { type: 'list', items: ['Carry {@item Shield|XPHB|a shield}.'] },
          ],
        },
      ],
    })).markdown

    expect(markdown).toContain('[[shield|Shield]]')
    expect(markdown).toContain('[[spells/fireball|a fireball]]')
    expect(markdown).toContain('[[variant-rules/proficiency|Proficiency]]')
    expect(markdown).toContain('Roll 1d10 or 2d6 + 3.')
    expect(markdown).toContain('Thrown')
    expect(markdown).toContain('- Carry [[shield|a shield]].')
  })

  it('resolves multi-word and foldered wiki links and strips unknown tags to plain text', async () => {
    const markdown = (await mapFeat({
      name: 'Link Coverage',
      category: 'G',
      entries: [
        'Cast {@spell cure wounds} or {@spell Shield|XPHB|a shield}.',
        'Avoid {@condition Grappled}, carry {@item bag of holding}, fight {@creature Adult Red Dragon|XMM}, take {@feat Tough|XPHB}.',
        'Ask your {@class Wizard|XPHB} about {@skill Perception|XPHB}.',
      ],
    })).markdown

    expect(markdown).toContain('[[spells/cure-wounds|cure wounds]]')
    expect(markdown).toContain('[[spells/shield|a shield]]')
    expect(markdown).toContain('[[conditions/grappled|Grappled]]')
    expect(markdown).toContain('[[bag-of-holding|bag of holding]]')
    expect(markdown).toContain('[[bestiary/adult-red-dragon|Adult Red Dragon]]')
    expect(markdown).toContain('[[feats/tough|Tough]]')
    expect(markdown).toContain('Ask your Wizard about Perception.')
  })

  it('emits structured effects for resistances, immunities, senses, proficiencies, and numeric bonuses', async () => {
    const note = await mapFeat({
      name: 'Boon of the Stormborn',
      source: 'FRHoF',
      category: 'EB',
      prerequisite: [{ level: 19 }],
      ability: [{ choose: { from: ['int', 'wis', 'cha'] }, max: 30 }],
      resist: ['lightning'],
      immune: ['poison'],
      conditionImmune: ['frightened'],
      senses: [{ blindsight: 15 }],
      bonusSenses: [{ darkvision: 60 }],
      skillProficiencies: [{ perception: true }],
      expertise: [{ perception: true }],
      armorProficiencies: [{ light: true, shield: true }],
      weaponProficiencies: [{ martial: true }],
      toolProficiencies: [{ "cook's utensils": true }],
      entries: [
        'You gain the following benefits.',
        { type: 'entries', name: 'Storm Resistance', entries: ['You have Resistance to Lightning damage.'] },
        { type: 'entries', name: 'Antitoxic', entries: ['You have Immunity to Poison damage and the Frightened condition.'] },
        { type: 'entries', name: 'Senses', entries: ['You gain Blindsight 15 feet and Darkvision 60 feet.'] },
        { type: 'entries', name: 'Training', entries: ['You gain proficiency in Perception, Expertise in Perception, Light armor, Shields, Martial weapons, and Cook\'s Utensils.'] },
        { type: 'entries', name: 'Quickness', entries: ['Your Speed increases by 30 feet. You gain a +5 bonus to initiative.'] },
      ],
    })

    expect(note.markdown).toContain('max: 30')
    expect(note.markdown).toContain('type: "resistance"')
    expect(note.markdown).toContain('value: "lightning"')
    expect(note.markdown).toContain('type: "immunity"')
    expect(note.markdown).toContain('value: "poison"')
    expect(note.markdown).toContain('type: "condition_immunity"')
    expect(note.markdown).toContain('value: "frightened"')
    expect(note.markdown).toContain('type: "sense"')
    expect(note.markdown).toContain('sense: "blindsight"')
    expect(note.markdown).toContain('extends: 60')
    expect(note.markdown).toContain('type: "skill_proficiency"')
    expect(note.markdown).toContain('type: "expertise"')
    expect(note.markdown).toContain('type: "armor_training"')
    expect(note.markdown).toContain('type: "weapon_proficiency"')
    expect(note.markdown).toContain('type: "tool_proficiency"')
    expect(note.markdown).toContain('tool: "cooks-utensils"')
    expect(note.markdown).toContain('type: "speed"')
    expect(note.markdown).toContain('add: true')
    expect(note.markdown).toContain('type: "initiative_bonus"')
    expect(note.markdown).toContain('modelled_count: 6')
  })

  it('emits hp_bonus_per_level for Tough and passive_bonus for Observant', async () => {
    const tough = (await mapFeat({
      name: 'Tough',
      source: 'XPHB',
      category: 'O',
      entries: ['Your Hit Point maximum increases by an amount equal to twice your character level when you gain this feat.'],
    })).markdown
    expect(tough).toContain('type: "hp_bonus_per_level"')
    expect(tough).toContain('amount: 2')
    expect(tough).toContain('modelled_count: 1')

    const observant = (await mapFeat({
      name: 'Observant',
      source: 'PHB',
      entries: [
        {
          type: 'list',
          items: ['You have a +5 bonus to your passive Wisdom ({@skill Perception}) and passive Intelligence ({@skill Investigation}) scores.'],
        },
      ],
    })).markdown
    expect(observant).toContain('type: "passive_bonus"')
    expect(observant).toContain('skill: "perception"')
    expect(observant).toContain('skill: "investigation"')
    expect(observant).toContain('amount: 5')
  })

  // MYDND-333: the prose is matched with its links taken out, and a Speed
  // increase only as a sentence of its own.
  it('reads Tough through its Hit Point link, and not Charger\'s Dash as a Speed', async () => {
    const tough = (await mapFeat({
      name: 'Tough',
      source: 'XPHB',
      category: 'O',
      entries: ['Your {@variantrule Hit Points|XPHB|Hit Point} maximum increases by an amount equal to twice your character level when you gain this feat.'],
    })).markdown
    expect(tough).toContain('[[')
    expect(tough).toContain('type: "hp_bonus_per_level"')

    const charger = (await mapFeat({
      name: 'Charger',
      source: 'XPHB',
      category: 'G',
      entries: [{ type: 'entries', name: 'Improved Dash', entries: ['When you take the {@action Dash|XPHB} action, your Speed increases by 10 feet for that action.'] }],
    })).markdown
    expect(charger).not.toContain('type: "speed"')

    const speedy = (await mapFeat({
      name: 'Speedy',
      source: 'XPHB',
      category: 'G',
      entries: [{ type: 'entries', name: 'Speed Increase', entries: ['Your {@variantrule Speed|XPHB} increases by 10 feet.'] }],
    })).markdown
    expect(speedy).toContain('type: "speed"')
    expect(speedy).toContain('amount: 10')
  })
})

// MYDND-292: the structured grants as effects, and the derived frontmatter.
describe('feat mapper: grants', () => {
  const tough = {
    name: 'Elemental Adept Plus',
    source: 'XPHB',
    category: 'G',
    ability: [{ choose: { from: ['int', 'wis', 'cha'], amount: 1 } }],
    skillProficiencies: [{ 'sleight of hand': true, athletics: true }],
    toolProficiencies: [{ "thieves' tools": true }],
    weaponProficiencies: [{ martial: true }],
    armorProficiencies: [{ light: true, shield: true }],
    languageProficiencies: [{ any: 1 }],
    senses: [{ blindsight: 10 }],
    resist: ['fire', { choose: { from: ['cold', 'acid'] } }],
    additionalSpells: [{ innate: { _: { daily: { '1': ['misty step|xphb'] } } }, known: { _: ['mage hand|xphb#c', { choose: 'level=0|class=Wizard' }] } }],
    entries: [
      'You gain the following benefits.',
      { type: 'entries', name: 'Training', entries: ['You gain proficiency in Athletics, Sleight of Hand, light armor and shields.'] },
      { type: 'entries', name: 'Fey Step', entries: ['You learn Misty Step and the Mage Hand cantrip.'] },
      { type: 'entries', name: 'Hardened', entries: ['You have Resistance to Fire damage.'] },
    ],
  }

  it('writes each fixed grant as an effect on the benefit that names it', async () => {
    const benefits = fenceOf((await mapFeat(tough)).markdown).benefits
    const effectsOf = (key: string) => (benefits.find(b => b.key === key)?.effects ?? []) as Array<Record<string, unknown>>

    expect(effectsOf('training')).toEqual(expect.arrayContaining([
      { type: 'skill_proficiency', skill: 'sleight_of_hand' },
      { type: 'skill_proficiency', skill: 'athletics' },
      { type: 'armor_training', category: 'light' },
      { type: 'armor_training', category: 'shield' },
    ]))
    expect(effectsOf('hardened')).toEqual([{ type: 'resistance', value: 'fire' }])
    expect(effectsOf('fey_step')).toEqual(expect.arrayContaining([
      { type: 'spell_grant', mode: 'cantrip', spell: 'Mage Hand', spellId: null },
      { type: 'spell_grant', mode: 'prepared', spell: 'Misty Step', spellId: null },
      expect.objectContaining({ type: 'feature_resource', uses: 1, resets: 'long_rest' }),
    ]))
    // Named nowhere: the first benefit that is not the ability increase.
    expect(effectsOf('training')).toEqual(expect.arrayContaining([
      { type: 'tool_proficiency', tool: 'thieves-tools' },
      { type: 'weapon_proficiency', category: 'martial' },
      { type: 'sense', sense: 'blindsight', range: 10 },
    ]))
  })

  it('leaves the player\'s choices out: a language, a chosen resistance, a chosen spell', async () => {
    const all = fenceOf((await mapFeat(tough)).markdown).benefits.flatMap(b => (b.effects ?? []) as Array<Record<string, unknown>>)

    expect(all.filter(e => e.type === 'resistance')).toHaveLength(1)
    expect(all.filter(e => e.type === 'spell_grant').map(e => e.spell).sort()).toEqual(['Mage Hand', 'Misty Step'])
    expect(JSON.stringify(all)).not.toMatch(/language/i)
  })

  it("writes a fixed language as language_proficiency, on the benefit that names it (MYDND-332)", async () => {
    const benefits = fenceOf((await mapFeat({
      name: 'Fey Teleportation',
      source: 'XGE',
      category: 'G',
      languageProficiencies: [{ sylvan: true }],
      entries: [
        { type: 'entries', name: 'Fey Speech', entries: ['You learn to speak, read, and write Sylvan.'] },
        { type: 'entries', name: 'Fey Step', entries: ['You learn the Misty Step spell.'] },
      ],
    })).markdown).benefits
    expect(benefits.find(b => b.key === 'fey_speech')?.effects).toEqual([{ type: 'language_proficiency', language: 'Sylvan' }])
  })

  it("writes Resilient's save as the ability its increase raised, and Confidence's as nothing (MYDND-397)", async () => {
    const all = ['str', 'dex', 'con', 'int', 'wis', 'cha']
    const choose = (from: string[]) => [{ choose: { from, amount: 1 } }]
    const benefitsFor = async (record: { name: string } & Record<string, unknown>) =>
      fenceOf((await mapFeat({ source: 'XPHB', category: 'G', ...record })).markdown).benefits
    const save = { type: 'saving_throw_proficiency', ability: 'feat_choice' }

    const resilient = await benefitsFor({
      name: 'Resilient',
      ability: choose(all),
      savingThrowProficiencies: choose(all),
      entries: [
        'You gain the following benefits.',
        { type: 'entries', name: 'Saving Throw Proficiency', entries: ['You gain saving throw proficiency with the chosen ability.'] },
      ],
    })
    expect(resilient.find(b => b.key === 'saving_throw_proficiency')?.effects).toEqual([save])

    // The same three scores on both lists, and still two questions.
    const confidence = await benefitsFor({
      name: 'Confidence',
      source: 'TLotRR',
      ability: choose(['int', 'wis', 'cha']),
      savingThrowProficiencies: choose(['int', 'wis', 'cha']),
      entries: [{ type: 'list', items: ['You gain proficiency in saving throws using Intelligence, Wisdom, or Charisma (your choice).'] }],
    })
    expect(JSON.stringify(confidence)).not.toContain('saving_throw_proficiency')
  })

  it('writes nothing for a spell block with alternatives, as Magic Initiate', async () => {
    const markdown = (await mapFeat({
      name: 'Magic Initiate',
      source: 'XPHB',
      category: 'O',
      additionalSpells: [
        { name: 'Cleric Spells', known: { _: ['guidance|xphb#c'] } },
        { name: 'Wizard Spells', known: { _: ['light|xphb#c'] } },
      ],
      entries: ['You gain the following benefits.'],
    })).markdown

    expect(markdown).not.toContain('spell_grant')
  })

  it('counts what the reader counts, and passes derive\'s own note check', async () => {
    const note = parseNote((await mapFeat(tough)).markdown)
    const fence = fenceOf((await mapFeat(tough)).markdown)

    expect(note.frontmatter.abilities).toEqual(['cha', 'int', 'wis'])
    expect(note.frontmatter.benefit_count).toBe(4)
    expect(note.frontmatter.modelled_count).toBe(4)
    expect(noteProblems('feat', fence)).toEqual([])
  })

  it('files a replacement fighting style under fighting_style, with its class', async () => {
    const note = parseNote((await mapFeat({
      name: 'Void Warrior',
      source: 'WoW',
      category: 'FS:P',
      prerequisite: [{ otherSummary: { entry: 'When Gaining the Level 2 Demon Hunter "Fighting Style" Feature', entrySummary: 'Special' } }],
      entries: ['You learn two cantrips.'],
    })).markdown)

    expect(note.frontmatter.kind).toBe('fighting_style')
    expect(note.frontmatter.prerequisite_class).toBe('Demon Hunter')
  })

  it('writes no prerequisite_class for an ordinary feat with a class prerequisite', async () => {
    const markdown = (await mapFeat({
      name: 'Initiate of High Sorcery',
      source: 'DSotDQ',
      category: 'G',
      prerequisite: [{ level: { level: 1, class: { name: 'Sorcerer' } } }],
      entries: ['Magic.'],
    })).markdown

    expect(markdown).not.toContain('prerequisite_class')
  })
})
