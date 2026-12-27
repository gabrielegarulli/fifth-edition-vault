import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

import { mapMonster } from '../../'

/**
 * What a monster's statblock used to lose on import (MYDND-451): each shape
 * here is one 5etools' bestiary uses, on an invented creature.
 */

interface Entry { name: string; desc: string }

async function statblock(over: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { markdown } = await mapMonster({ name: 'Gloom Warden', source: 'ZZZ', cr: '5', type: 'fey', ac: [15], hp: { average: 90, formula: '12d8 + 36' }, ...over })
  const match = /```statblock\n([\s\S]*?)\n```/.exec(markdown)
  if (!match) throw new Error('no statblock fence')
  return parse(match[1]) as Record<string, unknown>
}

const action = (name: string) => ({ name, entries: [`${name} happens.`] })
const names = (list: unknown) => (list as Entry[] | undefined)?.map(entry => entry.name)

describe('spellcasting', () => {
  const casting = async (block: Record<string, unknown>) => {
    const fence = await statblock({ spellcasting: [{ name: 'Spellcasting', headerEntries: ['It casts:'], ...block }] })
    return (fence.actions as Entry[])[0].desc.split('\n').slice(1)
  }

  it('lists cantrips and every level of slots', async () => {
    expect(await casting({
      spells: {
        0: { spells: ['{@spell mend}'] },
        1: { slots: 4, spells: ['{@spell gleam}', '{@spell hush}'] },
        5: { slots: 1, spells: ['{@spell gale}'] },
      },
    })).toEqual([
      '- **Cantrips (at will):** [[spells/mend|mend]]',
      '- **Level 1 (4 slots):** [[spells/gleam|gleam]], [[spells/hush|hush]]',
      '- **Level 5 (1 slot):** [[spells/gale|gale]]',
    ])
  })

  it("says which level a warlock's slots are, and that a level with no slots is at will", async () => {
    expect(await casting({ spells: { 3: { slots: 2, lower: 1, spells: ['gleam'] } } })).toEqual(['- **Level 1–3 (2 level 3 slots):** gleam'])
    expect(await casting({ spells: { 2: { spells: ['gleam'] } } })).toEqual(['- **Level 2 (at will):** gleam'])
  })

  it('tells a shared daily pool from uses of each spell', async () => {
    expect(await casting({ daily: { 2: ['gleam', 'hush'], '1e': ['gale'] } })).toEqual(['- **2/Day:** gleam, hush', '- **1/Day Each:** gale'])
  })

  it.each([
    ['recharge', { 5: ['gale'] }, '- **Recharge 5–6:** gale'],
    ['recharge', { 6: ['gale'] }, '- **Recharge 6:** gale'],
    ['charges', { '2e': ['gale'] }, '- **2 Charges Each:** gale'],
    ['rest', { 1: ['gale'] }, '- **1/Short or Long Rest:** gale'],
    ['restLong', { 1: ['gale'] }, '- **1/Long Rest:** gale'],
    ['ritual', ['gale'], '- **Rituals:** gale'],
  ])('lists %s spells', async (key, value, line) => {
    expect(await casting({ [key]: value })).toEqual([line])
  })

  it('keeps the footer, apart from the last bullet', async () => {
    expect(await casting({ will: ['gleam'], footerEntries: ['*A new spell.'] })).toEqual(['- **At Will:** gleam', '', '*A new spell.'])
  })

  it('leaves out a spell the header already names', async () => {
    expect(await casting({ will: ['gleam', { entry: '{@spell hush}', hidden: true }, { entry: '{@spell gale}' }] })).toEqual([
      '- **At Will:** gleam, [[spells/gale|gale]]',
    ])
  })

  it('writes a legendary action that casts, whose header says it all', async () => {
    const fence = await statblock({
      legendary: [action('Pounce')],
      spellcasting: [{ name: 'Dread Gaze', headerEntries: ['It casts {@spell hush}.'], legendary: { 1: ['{@spell hush}'] }, displayAs: 'legendary', hidden: ['legendary'] }],
    })
    expect(names(fence.legendary_actions)).toEqual(['Pounce', 'Dread Gaze'])
    expect((fence.legendary_actions as Entry[])[1].desc).toBe('It casts [[spells/hush|hush]].')
  })
})

describe('defences', () => {
  it('writes vulnerabilities, with their condition', async () => {
    const fence = await statblock({ vulnerable: ['fire', { vulnerable: ['slashing'], note: '(Vine only)', cond: true }] })
    expect(fence.vulnerabilities).toBe('Fire; Slashing (Vine only)')
  })

  it('writes a group with a note, set apart by a semicolon', async () => {
    const fence = await statblock({ resist: ['cold', 'cold', 'fire', { resist: ['bludgeoning', 'piercing', 'slashing'], note: 'from nonmagical attacks', cond: true }] })
    expect(fence.resistances).toBe('Cold, Fire; Bludgeoning, Piercing, and Slashing from nonmagical attacks')
  })

  it('reads a pre-note, a group in a group, a special text, and a tag as plain text', async () => {
    const fence = await statblock({
      resist: [{ preNote: 'While masked:', resist: ['acid', { resist: ['piercing', 'slashing'], note: 'from nonmagical attacks' }] }],
      immune: [{ special: 'damage from spells' }],
      conditionImmune: [{ conditionImmune: ['charmed'], note: '(with {@spell Still Mind|ZZZ})' }],
    })
    expect(fence.resistances).toBe('While masked: Acid; Piercing and Slashing from nonmagical attacks')
    expect(fence.immunities).toBe('damage from spells')
    expect(fence.condition_immunities).toBe('Charmed (with Still Mind)')
  })
})

describe('sections', () => {
  it('keeps bonus actions apart from actions, a cast one included', async () => {
    const fence = await statblock({ action: [action('Claw')], bonus: [action('Shadow Step')], spellcasting: [{ name: 'Quick Hex', will: ['hush'], displayAs: 'bonus' }] })
    expect(names(fence.actions)).toEqual(['Claw'])
    expect(names(fence.bonus_actions)).toEqual(['Shadow Step', 'Quick Hex'])
  })

  it('writes mythic actions with their own introduction', async () => {
    const fence = await statblock({ mythic: [action('Eclipse')], mythicHeader: ['If {@i Nightfall} has activated, it can use these.'] })
    expect(names(fence.mythic_actions)).toEqual(['Eclipse'])
    expect(fence.mythic_description).toBe('If *Nightfall* has activated, it can use these.')
  })

  it('reads a mythic entry with no name as the introduction', async () => {
    const fence = await statblock({ mythic: [{ name: '', entries: ['Once the Void has torn:'] }, action('Eclipse')] })
    expect(names(fence.mythic_actions)).toEqual(['Eclipse'])
    expect(fence.mythic_description).toBe('Once the Void has torn:')
  })

  it('writes a reaction introduction only above reactions', async () => {
    const reactionHeader = ['It can take three reactions per round.']
    expect((await statblock({ reaction: [action('Parry')], reactionHeader })).reaction_description).toBe(reactionHeader[0])
    expect(await statblock({ reactionHeader })).not.toHaveProperty('reaction_description')
  })

  it('counts its own legendary uses, and 3 when it says nothing', async () => {
    const uses = async (over: Record<string, unknown>) => String((await statblock({ legendary: [action('Pounce')], ...over })).legendary_description)
    expect(await uses({})).toContain('Legendary Action Uses: 3. Immediately after')
    expect(await uses({ legendaryActions: 2 })).toContain('Legendary Action Uses: 2. Immediately after')
    expect(await uses({ legendaryActions: 4, legendaryActionsLair: 5 })).toContain('Legendary Action Uses: 4 (5 in Lair). Immediately after')
  })

  it("prints a creature's own legendary introduction, the uses still first", async () => {
    const fence = await statblock({ legendary: [action('Pounce')], legendaryActions: 2, legendaryHeader: ['While masked, it can take up to two.'] })
    expect(fence.legendary_description).toBe('<span class="legendary-uses">Legendary Action Uses: 2. While masked, it can take up to two.</span>')
  })

  it('says the uses once when that introduction opens with them (MYDND-470)', async () => {
    const legendaryHeader = ['Legendary Action Uses: 3 (4 in Lair). The probe can expend a use.']
    const fence = await statblock({ legendary: [action('Pounce')], legendaryActions: 3, legendaryActionsLair: 4, legendaryHeader })
    expect(fence.legendary_description).toBe('<span class="legendary-uses">Legendary Action Uses: 3 (4 in Lair). The probe can expend a use.</span>')
  })
})

describe('alignment', () => {
  it.each([
    [['L', 'E'], 'Lawful Evil'],
    [['U'], 'Unaligned'],
    [['A'], 'Any Alignment'],
    [['C', 'G', 'NY', 'E'], 'Any Chaotic Alignment'],
    [['L', 'NX', 'C', 'E'], 'Any Evil Alignment'],
    [['L', 'NX', 'C', 'NY', 'E'], 'Any Non-Good Alignment'],
    [['NX', 'C', 'G', 'NY', 'E'], 'Any Non-Lawful Alignment'],
    [['NX', 'NY', 'N'], 'Any Neutral Alignment'],
    [[{ alignment: ['N', 'G'], chance: 50 }, { alignment: ['N', 'E'], chance: 50 }], 'Neutral Good (50%) or Neutral Evil (50%)'],
    [[{ alignment: ['C', 'G'], note: 'evil when possessed' }], 'Chaotic Good (evil when possessed)'],
    [[{ special: "as its summoner's" }], "as its summoner's"],
  ])('reads %j', async (alignment, text) => {
    expect((await statblock({ alignment })).alignment).toBe(text)
  })
})

describe('gear, and an armor class or hit points with no number', () => {
  it('counts gear, and keeps a name of its own', async () => {
    const fence = await statblock({ gear: ['long spear|zzz', { item: 'dagger|zzz', quantity: 6 }, { item: 'shield|zzz', displayName: 'Shield (a metal sign)' }, { item: 'sword|zzz', quantity: 2, displayName: 'Swords (Warblades)' }] })
    expect(fence.gear).toBe('Long Spear, 6 Daggers, Shield (a metal sign), 2 Swords (Warblades)')
  })

  it("prints a summon's formulas in the statblock, and leaves the flat numbers out", async () => {
    const record = { name: 'Echo', source: 'ZZZ', ac: [{ special: "11 + the spell's level" }], hp: { special: '50 + 10 for each level above 5' } }
    const fence = await statblock(record)
    expect(fence.ac).toBe("11 + the spell's level")
    expect(fence.hp).toBe('50 + 10 for each level above 5')
    const [frontmatter] = (await mapMonster(record)).markdown.split('```statblock')
    expect(frontmatter).not.toMatch(/^(ac|hp):/m)
  })

  it('reads special hit points that are only a number as one', async () => {
    expect((await statblock({ hp: { special: '58' } })).hp).toBe(58)
  })
})
