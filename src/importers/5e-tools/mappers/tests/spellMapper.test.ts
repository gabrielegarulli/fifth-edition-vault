import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTE_FOLDERS } from '../../../../platform'
import { importSpells, mapSpell, type SpellVault } from '../../'

const acidArrow = {
  name: "Acid Arrow",
  source: 'XPHB',
  srd52: 'Acid Arrow',
  basicRules2024: true,
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 90 } },
  components: { v: true, s: true, m: 'powdered rhubarb leaf' },
  duration: [{ type: 'instant' }],
  entries: [
    'A shimmering green arrow streaks toward a target within range and bursts in a spray of acid. Make a ranged spell attack against the target. On a hit, the target takes {@damage 4d4} Acid damage and {@damage 2d4} Acid damage at the end of its next turn.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'Using a Higher-Level Spell Slot',
      entries: ['The damage increases by {@scaledamage 4d4;2d4|2-9|1d4} for each spell slot level above 2.'],
    },
  ],
  damageInflict: ['acid'],
  classes: { from: [{ name: 'Wizard', source: 'XPHB' }] },
}

describe('spell mapper', () => {
  it('renders the requested metadata and preprocesses damage tags', async () => {
    const markdown = (await mapSpell(acidArrow)).markdown

    expect(markdown).toContain('title: "Acid Arrow"')
    expect(markdown).toContain('source: "XPHB"')
    expect(markdown).not.toContain('srd-5-2-1')
    expect(markdown).toContain('school: "Evocation"')
    expect(markdown).toContain('range: "90 feet"')
    expect(markdown).toContain('components: "V, S, M (powdered rhubarb leaf)"')
    expect(markdown).toContain('duration: "Instantaneous"')
    expect(markdown).toContain('- "Wizard"')
    expect(markdown).toContain('damage_dice: "4d4"')
    expect(markdown).toContain('takes 4d4 Acid damage')
    expect(markdown).toContain('increases by 1d4')
    expect(markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })

  it('renders conditioned reaction casting time in frontmatter and body', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      name: 'Shield',
      srd52: 'Shield',
      level: 1,
      time: [
        {
          number: 1,
          unit: 'reaction',
          condition: 'which you take when a {@condition humanoid} you can see within 60 feet of you dies',
        },
      ],
    })).markdown

    const castingTime = '1 reaction, which you take when a humanoid you can see within 60 feet of you dies'
    expect(markdown).toContain(`casting_time: ${JSON.stringify(castingTime)}`)
    expect(markdown).toContain(`- **Casting Time:** ${castingTime}`)
    expect(markdown).not.toContain('{@condition')
  })

  it('unwraps timed durations and pluralizes their units', async () => {
    const singular = (await mapSpell({ ...acidArrow, duration: [{ type: 'timed', duration: { type: 'round', amount: 1 } }] })).markdown
    const plural = (await mapSpell({ ...acidArrow, duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 } }] })).markdown

    expect(singular).toContain('duration: "1 round"')
    expect(singular).toContain('- **Duration:** 1 round')
    expect(plural).toContain('duration: "10 minutes"')
    expect(plural).toContain('- **Duration:** 10 minutes')
  })

  it('formats timed concentration duration and preserves the frontmatter flag', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      duration: [{ type: 'timed', duration: { type: 'hour', amount: 1 }, concentration: true }],
    })).markdown

    expect(markdown).toContain('duration: "Concentration, up to 1 hour"')
    expect(markdown).toContain('- **Duration:** Concentration, up to 1 hour')
    expect(markdown).toContain('concentration: true')
  })

  it('joins multiple duration options and detects concentration on any option', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      duration: [
        { type: 'instant' },
        { type: 'timed', duration: { type: 'hour', amount: 1 } },
        { type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true },
      ],
    })).markdown

    expect(markdown).toContain('duration: "Instantaneous or 1 hour or Concentration, up to 10 minutes"')
    expect(markdown).toContain('- **Duration:** Instantaneous or 1 hour or Concentration, up to 10 minutes')
    expect(markdown).toContain('concentration: true')
  })

  it('reads ritual status from nested metadata and uses the vault ritual tag convention', async () => {
    const ritualMarkdown = (await mapSpell({ ...acidArrow, meta: { ritual: true } })).markdown
    const nonRitualMarkdown = (await mapSpell(acidArrow)).markdown

    expect(ritualMarkdown).toContain('ritual: true')
    expect(ritualMarkdown).toContain('- "ritual"')
    expect(nonRitualMarkdown).toContain('ritual: false')
    expect(nonRitualMarkdown).not.toContain('- "ritual"')
  })

  it('renders sorted cantrip scaling dice and higher-level entries', async () => {
    const markdown = (await mapSpell({
      name: 'Acid Splash',
      source: 'XPHB',
      srd52: 'Acid Splash',
      basicRules2024: true,
      level: 0,
      school: 'C',
      time: [{ number: 1, unit: 'action' }],
      range: { type: 'point', distance: { type: 'feet', amount: 60 } },
      components: { v: true, s: true },
      duration: [{ type: 'instant' }],
      entries: ['You create an acidic bubble that deals {@damage 1d6} Acid damage in a {@variantrule Sphere [Area of Effect]|XPHB|Sphere}.'],
      entriesHigherLevel: [
        {
          type: 'entries',
          name: 'Cantrip Upgrade',
          entries: ['The damage increases by {@damage 1d6} when you reach levels 5 ({@damage 2d6}), 11 ({@damage 3d6}), and 17 ({@damage 4d6}).'],
        },
      ],
      scalingLevelDice: {
        label: 'Acid damage',
        scaling: { '11': '3d6', '1': '1d6', '17': '4d6', '5': '2d6' },
      },
    })).markdown

    expect(markdown).toContain('cantrip_dice:')
    expect(markdown).toContain('  - "1d6"\n  - "2d6"\n  - "3d6"\n  - "4d6"')
    expect(markdown).toContain('- "spell/cantrip"')
    expect(markdown).toContain('Cantrip Upgrade. The damage increases by 1d6 when you reach levels 5 (2d6), 11 (3d6), and 17 (4d6).')
    expect(markdown).toContain('in a Sphere')
  })

  // MYDND-292: the dice keys as dnd-rules-engine's spellDice.ts writes them.
  const cantrip = {
    name: 'True Strike',
    source: 'XPHB',
    level: 0,
    school: 'D',
    time: [{ number: 1, unit: 'action' }],
    range: { type: 'point', distance: { type: 'self' } },
    components: { s: true, m: 'a weapon' },
    duration: [{ type: 'instant' }],
  }

  it('keeps cantrip_dice positional, with "" for a tier that adds nothing', async () => {
    const markdown = (await mapSpell({
      ...cantrip,
      entries: ['You make one attack with the weapon.'],
      scalingLevelDice: [{ label: 'extra Radiant damage', scaling: { '5': '1d6', '11': '2d6', '17': '3d6' } }],
    })).markdown

    expect(markdown).toContain('cantrip_dice:\n  - ""\n  - "1d6"\n  - "2d6"\n  - "3d6"')
  })

  it('reads the first of two scalings, as Toll the Dead, without dropping a repeated die', async () => {
    const markdown = (await mapSpell({
      ...cantrip,
      name: 'Toll the Dead',
      entries: ['The target takes {@damage 1d8} Necrotic damage, or {@damage 1d12} if it is missing Hit Points.'],
      scalingLevelDice: [
        { label: 'Necrotic damage', scaling: { '1': '1d8', '5': '2d8', '11': '3d8', '17': '4d8' } },
        { label: 'Necrotic damage to wounded creature', scaling: { '1': '1d12', '5': '2d12', '11': '3d12', '17': '4d12' } },
      ],
    })).markdown

    expect(markdown).toContain('cantrip_dice:\n  - "1d8"\n  - "2d8"\n  - "3d8"\n  - "4d8"\n')
    expect(markdown).toContain('damage_dice: "1d8"')
  })

  it('takes damage_dice from a {@damage} tag, never the first dice in the prose', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      name: 'Delayed Blast',
      entries: ['For {@dice 1d4} rounds nothing happens. Then each creature takes {@damage 12d6} Fire damage.'],
      entriesHigherLevel: [],
    })).markdown

    expect(markdown).toContain('damage_dice: "12d6"')
    expect(markdown).not.toContain('damage_dice: "1d4"')
  })

  it('writes a heal with its modifier and upcast, as Cure Wounds', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      name: 'Cure Wounds',
      level: 1,
      entries: ['A creature you touch regains a number of {@variantrule Hit Points|XPHB} equal to {@dice 2d8} plus your spellcasting ability modifier.'],
      entriesHigherLevel: [{ type: 'entries', name: 'Using a Higher-Level Spell Slot', entries: ['The healing increases by {@scaledice 2d8|1-9|2d8} for each spell slot level above 1.'] }],
      damageInflict: undefined,
    })).markdown

    expect(markdown).toContain('heal_dice: "2d8"')
    expect(markdown).toContain('heal_mod: true')
    expect(markdown).toContain('upcast_dice: "2d8"')
    expect(markdown).not.toContain('damage_dice')
    expect(markdown).not.toContain('upcast_every')
  })

  it('writes upcast_every when the ranks skip, as Spirit Shroud', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      name: 'Spirit Shroud',
      level: 3,
      entries: ['Your attacks deal an extra {@damage 1d8} Radiant damage.'],
      entriesHigherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['The damage increases by {@scaledamage 1d8|3,5,7,9|1d8} for every two slot levels above 3rd.'] }],
    })).markdown

    expect(markdown).toContain('damage_dice: "1d8"')
    expect(markdown).toContain('upcast_dice: "1d8"')
    expect(markdown).toContain('upcast_every: 2')
  })

  // MYDND-441: dnd-rules-engine's tests/spellDice.test.ts has the same cases.
  it.each([
    ['both kinds grow', 'The Fire damage and the Radiant damage increase by {@scaledamage 5d6|5-9|1d6} for each slot level above 5.', ['upcast_dice: "1d6"', 'extra_upcast_dice: "1d6"'], []],
    ['only the first', 'The Fire damage increases by {@scaledamage 4d6|5-9|1d6} for each slot level above 5.', ['\nupcast_dice: "1d6"'], ['extra_upcast_dice']],
    ['only the second, from plain dice', 'The Radiant damage increases by {@damage 1d6} for each slot level above 5.', ['extra_upcast_dice: "1d6"'], ['\nupcast_dice']],
    ['the caster chooses', 'The fire damage or the radiant damage (your choice) increases by {@scaledamage 5d6|5-9|1d6} for each slot level above 5th.', ['\nupcast_dice: "1d6"'], ['extra_upcast_dice']],
  ])('writes the dice of a second kind of damage: %s', async (_, higher, has, hasNot) => {
    const markdown = (await mapSpell({
      ...acidArrow,
      name: 'Flame Strike',
      level: 5,
      entries: ['It takes {@damage 5d6} Fire damage and {@damage 5d6} Radiant damage on a failed save.'],
      entriesHigherLevel: [{ type: 'entries', name: 'Using a Higher-Level Spell Slot', entries: [higher] }],
      damageInflict: ['radiant', 'fire'],
    })).markdown

    expect(markdown).toContain('damage_types:\n  - "fire"\n  - "radiant"')
    expect(markdown).toContain('extra_damage_dice: "5d6"\nextra_damage_types:\n  - "radiant"')
    for (const key of has) expect(markdown).toContain(key)
    for (const key of hasNot) expect(markdown).not.toContain(key)
  })

  it('writes no second kind for damage that comes later, as Acid Arrow', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      entries: ['It takes {@damage 4d4} Acid damage and {@damage 2d4} Acid damage at the end of its next turn.'],
    })).markdown
    expect(markdown).not.toContain('extra_damage')
    const later = (await mapSpell({
      ...acidArrow,
      entries: ['It takes {@damage 4d4} Acid damage and {@damage 2d4} Fire damage at the end of its next turn.'],
    })).markdown
    expect(later).not.toContain('extra_damage')
  })

  it('reads classes from classes.fromClassList (MYDND-291)', async () => {
    const markdown = (await mapSpell({
      ...acidArrow,
      classes: { fromClassList: [{ name: 'Sorcerer', source: 'PHB' }, { name: 'Wizard', source: 'PHB' }] },
    })).markdown

    expect(markdown).toContain('classes:\n  - "Sorcerer"\n  - "Wizard"')
  })

  it('writes current spells into the configured spells folder and skips existing notes', async () => {
    const created: string[] = []
    const vault: SpellVault = {
      exists: async path => path.endsWith('acid-arrow.md'),
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({ spell: [acidArrow] }),
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }

    await expect(importSpells(vault, 'spells.json', DEFAULT_NOTE_FOLDERS)).resolves.toEqual({ imported: 0, updated: 0, skipped: 1, reprinted: 0 })
    expect(created).toEqual([])
  })
})
