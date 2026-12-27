import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { bodyHash, monsterInitiative } from '../../../../compendium'
import { DEFAULT_NOTE_FOLDERS, parseNote } from '../../../../platform'
import {
  importMonsters,
  mapMonster,
  preprocessMonsterTags,
  type MonsterVault,
} from '../../'

const lich = {
  name: 'Lich',
  source: 'XMM',
  srd52: true,
  basicRules2024: true,
  size: ['M'],
  type: { type: 'undead', tags: ['wizard'] },
  alignment: ['N', 'E'],
  ac: [20],
  hp: { average: 315, formula: '42d8 + 126' },
  speed: { walk: 30 },
  initiative: { proficiency: 2 },
  str: 11,
  dex: 16,
  con: 16,
  int: 21,
  wis: 14,
  cha: 16,
  save: { dex: '+10', con: '+10', int: '+12', wis: '+9' },
  skill: { arcana: '+19', history: '+12', insight: '+9', perception: '+9' },
  senses: ['Truesight 120 ft.'],
  passive: 19,
  resist: ['cold', 'lightning'],
  immune: ['necrotic', 'poison'],
  conditionImmune: ['charmed', 'exhaustion', 'frightened', 'paralyzed', 'poisoned'],
  languages: ['all'],
  cr: { cr: '21', xpLair: 41000 },
  gear: ['component pouch|xphb'],
  spellcasting: [
    {
      name: 'Spellcasting',
      headerEntries: ['The lich casts one of the following spells, using Intelligence as the spellcasting ability (spell save {@dc 20}):'],
      will: ['{@spell Detect Magic|XPHB}', '{@spell Detect Thoughts|XPHB}'],
      daily: { '2e': ['{@spell Animate Dead|XPHB}', '{@spell Dimension Door|XPHB}'], '1e': ['{@spell Chain Lightning|XPHB}'] },
      displayAs: 'action',
    },
    {
      name: 'Protective Magic',
      headerEntries: ['The lich casts {@spell Counterspell|XPHB} or {@spell Shield|XPHB} in response to the spell\'s trigger.'],
      will: ['{@spell Counterspell|XPHB}', '{@spell Shield|XPHB}'],
      displayAs: 'reaction',
      hidden: ['will'],
    },
  ],
  trait: [
    { name: 'Spirit Jar', entries: ['If destroyed, the lich reforms in {@dice 1d10} days if it has all its {@variantrule Hit Points|XPHB}.'] },
  ],
  action: [
    { name: 'Eldritch Burst', entries: ['{@atkr m,r} {@hit 12}, reach 5 ft. or range 120 ft. {@h}31 ({@damage 4d12 + 5}) Force damage.'] },
    { name: 'Paralyzing Touch', entries: ['{@atkr m} {@hit 12}. {@h}15 ({@damage 3d6 + 5}) Cold damage, and the target has the {@condition Paralyzed|XPHB} condition.'] },
  ],
  legendaryActionsLair: 4,
  legendary: [
    { name: 'Disrupt Life', entries: ['{@actSave con} {@dc 20}, in a 20-foot {@variantrule Emanation [Area of Effect]|XPHB|Emanation}. {@actSaveFail} 31 ({@damage 9d6}) Necrotic damage. {@actSaveSuccess} Half damage.'] },
  ],
}

/** The statblock fence, parsed as Fantasy Statblocks and the bestiary read it. */
function statblockOf(markdown: string): Record<string, unknown> {
  const match = /```statblock\n([\s\S]*?)\n```/.exec(markdown)
  if (!match) throw new Error('no statblock fence')
  return parse(match[1]) as Record<string, unknown>
}

describe('initiative (MYDND-404)', () => {
  // `initiative: undefined` is a record with no such field.
  const initiativeOf = async (over: Record<string, unknown>) =>
    statblockOf((await mapMonster({ ...lich, initiative: undefined, dex: 15, cr: '3', ...over })).markdown).initiative

  it.each([
    ['Dexterity alone, with no field', {}, '+2 (12)'],
    ['the Proficiency Bonus, by its multiplier', { initiative: { proficiency: 2 } }, '+6 (16)'],
    ['a bare number, zero included (Homunculus Servant)', { initiative: 0 }, '+0 (10)'],
    ['a fixed modifier over the proficiency', { initiative: { initiative: -1, proficiency: 2 } }, '-1 (9)'],
    ['Advantage, on the passive score only', { initiative: { advantageMode: 'adv' } }, '+2 (17)'],
    ['Disadvantage, with proficiency', { initiative: { proficiency: 1, advantageMode: 'dis' } }, '+4 (9)'],
  ])('writes %s', async (_what, over, expected) => {
    expect(await initiativeOf(over)).toBe(expected)
  })

  it('writes Advantage in the form the encounter reads back', async () => {
    const fence = { initiative: String(await initiativeOf({ initiative: { advantageMode: 'adv' } })) }
    expect(monsterInitiative(fence)).toEqual({ mod: 2, mode: 'advantage' })
  })
})

describe('type, subtypes, alignment prefix and XP (MYDND-471)', () => {
  const read = async (over: Record<string, unknown>) => {
    const { markdown } = await mapMonster({ ...lich, cr: '5', ...over })
    return { fm: parseNote(markdown).frontmatter, fence: statblockOf(markdown) }
  }

  it.each([
    ['one', ['wizard'], 'wizard', ['wizard']],
    ['every plain one', ['human', 'paladin'], 'human, paladin', ['human', 'paladin']],
    ['a printed prefix', ['ranger', { tag: 'genasi', prefix: 'Water' }], 'ranger, Water genasi', ['ranger', 'genasi', 'water-genasi']],
    ['a hidden prefix, kept as a tag', [{ tag: 'elf', prefix: 'Drow', prefixHidden: true }], 'elf', ['elf', 'drow-elf']],
    ['an object with no prefix', [{ tag: 'elf' }], 'elf', ['elf']],
    ['one of two words, tagged without the space', ['any race'], 'any race', ['any-race']],
  ])('writes %s', async (_what, tags, subtype, noteTags) => {
    const { fm, fence } = await read({ type: { type: 'humanoid', tags } })
    expect(fm.type).toBe('humanoid')
    expect(fm.subtype).toBe(subtype)
    expect(fence.subtype).toBe(subtype)
    expect(fm.tags).toEqual(['monster', 'humanoid', ...noteTags, 'cr5', 'xmm'])
  })

  it('writes no subtype where the record has none', async () => {
    const { fm, fence } = await read({ type: 'beast' })
    expect(fm).not.toHaveProperty('subtype')
    expect(fence).not.toHaveProperty('subtype')
    expect(fm.tags).toEqual(['monster', 'beast', 'cr5', 'xmm'])
  })

  it('writes a choice of types, tagged with each (Empyrean)', async () => {
    const { fm, fence } = await read({ type: { type: { choose: ['celestial', 'fiend'] }, tags: ['titan'] } })
    expect(fm.type).toBe('celestial or fiend')
    expect(fence.type).toBe('celestial or fiend')
    expect(fm.tags).toEqual(['monster', 'celestial', 'fiend', 'titan', 'cr5', 'xmm'])
  })

  it.each([
    ['typically ', ['N', 'E'], 'Typically Neutral Evil'],
    ['Typically ', ['N', 'E'], 'Typically Neutral Evil'],
    [undefined, ['N', 'E'], 'Neutral Evil'],
    ['typically ', undefined, undefined],
  ])('opens the alignment with the prefix %j', async (alignmentPrefix, alignment, expected) => {
    expect((await read({ alignmentPrefix, alignment })).fence.alignment).toBe(expected)
  })

  it.each([
    ['its own', { cr: '5', xp: 450 }, 450],
    ['its own zero (Frog)', { cr: '0', xp: 0 }, 0],
    ['the standard award', { cr: '5' }, 1800],
    ['the standard award of a bare rating', '5', 1800],
  ])('writes %s XP', async (_what, cr, xp) => {
    expect((await read({ cr })).fm.xp).toBe(xp)
  })
})

describe('what a statblock cannot hold as a number, and spells said once (MYDND-487)', () => {
  const fenceOf = async (over: Record<string, unknown>) => statblockOf((await mapMonster({ ...lich, trait: [], ...over })).markdown)
  const shield = '{@spell Shield|XPHB}'
  const casting = async (block: Record<string, unknown>) => {
    const fence = await fenceOf({ action: [], spellcasting: [{ name: 'Ward', ...block }] })
    return (fence.actions as { desc: string }[])[0].desc
  }

  it.each([
    ['at will', { will: [shield], hidden: ['will'] }],
    ['by the day', { daily: { '1e': [shield] }, hidden: ['daily'] }],
    ['by slots', { spells: { 1: { slots: 2, spells: [shield] } }, hidden: ['spells'] }],
  ])('says a spell once when the introduction names it: %s', async (_what, lists) => {
    expect(await casting({ headerEntries: [`It casts ${shield}.`], ...lists })).toBe('It casts [[spells/shield|Shield]].')
  })

  it('takes "any cleric spell" as naming a list (Quenthel Baenre)', async () => {
    const headerEntries = ['She can cast any {@filter cleric spell|spells|class=cleric} at will.']
    expect(await casting({ headerEntries, will: ['aid', 'bless'], hidden: ['will'] })).toBe('She can cast any cleric spell at will.')
  })

  it('keeps a hidden list the introduction does not name', async () => {
    expect(await casting({ headerEntries: ['It casts a spell.'], will: [shield], hidden: ['will'] })).toContain('- **At Will:** [[spells/shield|Shield]]')
    const spells = { 1: { slots: 2, spells: [shield] } }
    expect(await casting({ headerEntries: ['It casts a spell.'], spells, hidden: ['spells'] })).toContain('- **Level 1 (2 slots):** [[spells/shield|Shield]]')
  })

  it('says scores written as text in a trait, with no made-up numbers (Bear Form)', async () => {
    const same = { special: 'Your Strength and Dexterity scores equal your Wisdom score.' }
    const fence = await fenceOf({ str: same, dex: same, con: 14, int: undefined, wis: undefined, cha: undefined })
    expect(fence.traits).toEqual([{ name: 'Ability Scores', desc: 'Constitution 14. Your Strength and Dexterity scores equal your Wisdom score.' }])
    expect(fence).not.toHaveProperty('stats')
    expect(fence).not.toHaveProperty('initiative')
  })

  it('says a skill written as text in a trait, beside the numbers (Witch Owl)', async () => {
    const fence = await fenceOf({ skill: { stealth: '+3', special: '({@skillCheck stealth 5} while flying)' } })
    expect(fence.traits).toEqual([{ name: 'Skills', desc: 'Stealth +5 while flying' }])
    expect(fence.skillsaves).toEqual([{ stealth: 3 }])
    expect(fence.stats).toEqual([11, 16, 16, 21, 14, 16])
  })
})

describe('monster mapper', () => {
  it('reads the XP in a lair from the number, or from the lair\'s challenge rating', async () => {
    const lairLine = async (cr: unknown) => /^xp_lair: .*$/m.exec((await mapMonster({ ...lich, cr })).markdown)?.[0]

    expect(await lairLine({ cr: '21', lair: '22' })).toBe('xp_lair: 41000')
    expect(await lairLine({ cr: '21', lair: '22', xpLair: 40000 })).toBe('xp_lair: 40000')
    for (const cr of ['21', { cr: '21' }, { cr: '21', lair: '' }, { cr: '21', lair: 'special' }]) {
      expect(await lairLine(cr)).toBeUndefined()
    }
  })

  it('renders Lich frontmatter and core statblock fields', async () => {
    const markdown = (await mapMonster(lich)).markdown

    expect(markdown).toContain('title: "Lich"')
    expect(markdown).toContain('source: "XMM"')
    expect(markdown).not.toContain('srd-5-2-1')
    expect(markdown).toContain('cr: 21')
    expect(markdown).toContain('xp: 33000')
    expect(markdown).toContain('xp_lair: 41000')
    expect(markdown).toContain('type: "undead"')
    expect(markdown).toContain('subtype: "wizard"')
    expect(markdown).toContain('size: "Medium"')
    expect(markdown).toContain('alignment: "Neutral Evil"')
    expect(markdown).toContain('initiative: "+17 (27)"')
    expect(markdown).toContain('gear: "Component Pouch"')
    expect(markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
    expect(statblockOf(markdown)).toMatchObject({
      stats: [11, 16, 16, 21, 14, 16],
      saves: [{ dexterity: 10 }, { constitution: 10 }, { intelligence: 12 }, { wisdom: 9 }],
      resistances: 'Cold, Lightning',
      cr: '21',
    })
  })

  // MYDND-293: the statblock is written by the `yaml` package. The hand-built
  // lines left `senses` unquoted, so Severin's (ROT) broke the whole fence.
  it('quotes a statblock value holding a colon, as the whole bestiary needs', async () => {
    const senses = 'While wearing the Mask of the Dragon Queen: Darkvision 60 ft.'
    const markdown = (await mapMonster({ ...lich, senses: [senses] })).markdown
    expect(statblockOf(markdown).senses).toBe(senses)
  })

  // MYDND-292: the bestiary's movement pips read `moves`.
  it('writes moves and every speed, as the engine does for an Adult Red Dragon', async () => {
    const note = parseNote((await mapMonster({
      ...lich,
      name: 'Adult Red Dragon',
      speed: { walk: 40, climb: 40, fly: { number: 80, condition: '(in flight)' }, swim: 0, canHover: true },
    })).markdown)

    expect(note.frontmatter.speed).toBe(40)
    expect(note.frontmatter.moves).toEqual(['fly', 'climb'])
    expect(note.body).toContain('speed: "40 ft., Climb 40 ft., Fly 80 ft. (in flight) (hover), Swim 0 ft."')
  })

  it('counts every mode a speed choice offers, and reads a walk with a condition', async () => {
    const note = parseNote((await mapMonster({
      ...lich,
      name: 'Shapeshifter',
      speed: { walk: { number: 30, condition: '(20 ft. in bear form)' }, choose: { from: ['fly', 'swim'], amount: 30, note: '(bat form)' } },
    })).markdown)

    expect(note.frontmatter.speed).toBe(30)
    expect(note.frontmatter.moves).toEqual(['fly', 'swim'])
    expect(note.body).toContain('speed: "30 ft. (20 ft. in bear form), Fly or Swim 30 ft. (bat form)"')
  })

  it('writes no moves for a walker', async () => {
    expect((await mapMonster(lich)).markdown).not.toContain('moves:')
  })

  it('preprocesses tags and distributes spellcasting', async () => {
    const markdown = (await mapMonster(lich)).markdown

    expect(markdown).toContain('*Melee or Ranged Attack Roll:*')
    expect(markdown).toContain('*Melee Attack Roll:*')
    expect(markdown).toContain('*Hit:*')
    expect(markdown).toContain('1d10')
    expect(markdown).toContain('4d12 + 5')
    expect(markdown).toContain('[[conditions/paralyzed|Paralyzed]]')
    expect(markdown).toContain('*Constitution Saving Throw:* DC 20')
    expect(markdown).toContain('*Failure:*')
    expect(markdown).toContain('*Success:*')
    expect(markdown).toContain('[[variant-rules/emanation-area-of-effect|Emanation]]')
    expect(markdown).toContain('- **At Will:**')
    expect(markdown).toContain('[[spells/detect-magic|Detect Magic]], [[spells/detect-thoughts|Detect Thoughts]]')
    expect(markdown).toContain('- **2/Day Each:**')
    expect(markdown).toContain('- **1/Day Each:**')
    expect(markdown).toContain('name: "Protective Magic"')
  })

  it('preprocesses legacy atk tags and recharge tags while preserving atkr tags', () => {
    expect(preprocessMonsterTags('{@atk mw} {@hit 12}')).toBe('*Melee Attack Roll:* +12')
    expect(preprocessMonsterTags('{@atk rw} {@hit 12}')).toBe('*Ranged Attack Roll:* +12')
    expect(preprocessMonsterTags('{@atk mw,rw}')).toBe('*Melee or Ranged Attack Roll:*')
    expect(preprocessMonsterTags('{@atk ms}')).toBe('*Melee Attack Roll:*')
    expect(preprocessMonsterTags('{@atk rs}')).toBe('*Ranged Attack Roll:*')
    expect(preprocessMonsterTags('{@atk ms,rs}')).toBe('*Melee or Ranged Attack Roll:*')
    expect(preprocessMonsterTags('{@recharge 6}')).toBe('(Recharge 6)')
    expect(preprocessMonsterTags('{@recharge 5}')).toBe('(Recharge 5–6)')
    expect(preprocessMonsterTags('{@recharge}')).toBe('(Recharge 6)')
    expect(preprocessMonsterTags('{@atkr m} {@hit 12}')).toBe('*Melee Attack Roll:* +12')
    expect(preprocessMonsterTags('{@atkr r} {@hit 12}')).toBe('*Ranged Attack Roll:* +12')
    expect(preprocessMonsterTags('{@atkr m,r}')).toBe('*Melee or Ranged Attack Roll:*')
    expect(preprocessMonsterTags('{@spell cure wounds}')).toBe('[[spells/cure-wounds|cure wounds]]')
    expect(preprocessMonsterTags('{@spell Shield|XPHB|a shield}')).toBe('[[spells/shield|a shield]]')
    expect(preprocessMonsterTags('{@condition Grappled}')).toBe('[[conditions/grappled|Grappled]]')
    expect(preprocessMonsterTags('{@item bag of holding}')).toBe('[[bag-of-holding|bag of holding]]')
  })

  it('preprocesses recharge tags in trait and action names', async () => {
    const markdown = (await mapMonster({
      ...lich,
      trait: [{ name: 'Elemental Ward {@recharge}', entries: ['The ward restores at dawn.'] }],
      action: [{ name: 'Arcane Breath {@recharge 5}', entries: ['The creature breathes magic.'] }],
    })).markdown

    expect(markdown).toContain('name: "Elemental Ward (Recharge 6)"')
    expect(markdown).toContain('name: "Arcane Breath (Recharge 5–6)"')
  })

  it('renders standard monster reactions', async () => {
    const markdown = (await mapMonster({
      ...lich,
      spellcasting: undefined,
      reaction: [
        {
          name: 'Charm Galore',
          entries: [
            'When a creature within 60 feet makes an attack roll, it makes a {@dc 19} Wisdom saving throw.',
          ],
        },
      ],
    })).markdown

    expect(markdown).toContain('reactions:')
    expect(markdown).toContain('name: "Charm Galore"')
    expect(markdown).toContain('it makes a DC 19 Wisdom saving throw.')
  })

  it('renders spellcasting reactions', async () => {
    const markdown = (await mapMonster({
      ...lich,
      reaction: undefined,
    })).markdown

    expect(markdown).toContain('reactions:')
    expect(markdown).toContain('name: "Protective Magic"')
  })

  it('renders standard and spellcasting reactions together', async () => {
    const markdown = (await mapMonster({
      ...lich,
      reaction: [
        {
          name: 'Charm Galore',
          entries: ['The attacker makes a {@dc 19} Wisdom saving throw.'],
        },
      ],
    })).markdown

    expect(markdown).toContain('reactions:')
    expect(markdown).toContain('name: "Charm Galore"')
    expect(markdown).toContain('name: "Protective Magic"')
  })

  it('maps top-level bonus actions alongside regular actions', async () => {
    const markdown = (await mapMonster({
      ...lich,
      bonus: [
        {
          name: 'Shadow Walk',
          entries: ['The creature teleports up to 30 feet.'],
        },
      ],
    })).markdown

    expect(markdown).toContain('name: "Shadow Walk"')
  })

  it('writes monsters to the configured bestiary folder and skips existing notes', async () => {
    const created: string[] = []
    const vault: MonsterVault = {
      exists: async path => path.endsWith('lich.md'),
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({ monster: [lich] }),
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }

    await expect(importMonsters(vault, 'bestiary.json', DEFAULT_NOTE_FOLDERS)).resolves.toEqual({ imported: 0, updated: 0, skipped: 1, reprinted: 0 })
    expect(created).toEqual([])
  })

  it('quotes ambiguous YAML scalars and computes export_hash with compendium bodyHash', async () => {
    const markdown = (await mapMonster({
      ...lich,
      name: 'Yes',
      source: 'No',
      cr: '1/4',
    })).markdown

    const parsed = parseNote(markdown)
    expect(parsed.frontmatter.title).toBe('Yes')
    expect(parsed.frontmatter.source).toBe('No')
    expect(parsed.frontmatter.cr).toBe('1/4')
    expect(parsed.frontmatter.export_hash).toBe(await bodyHash(parsed.body))
    expect(await bodyHash('abc')).toMatch(/^sha256-ba7816bf/)
  })
})
