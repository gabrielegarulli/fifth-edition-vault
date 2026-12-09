import { describe, expect, it } from 'vitest'
import { noteProblems } from '@vault/derive/noteProblems.js'
import {
  cleanMagicItemInlineTags,
  importItems,
  mapItem,
  mapMagicItemRecord,
  type ItemVault,
} from '../../'
import { DEFAULT_NOTE_FOLDERS, parseNote } from '../../../../platform'
import { FiveEToolsImportCoordinator } from '../../importCoordinator'

/** Imports one file through the loader, as the plugin's Import does. */
async function importFolder(vault: ItemVault, file: string) {
  const adapter: ItemVault = { ...vault, exists: async path => path === file || vault.exists(path) }
  return new FiveEToolsImportCoordinator(adapter).import(file)
}

const bagOfHolding = {
  name: 'Bag of Holding',
  source: 'XDMG',
  srd52: true,
  basicRules2024: true,
  rarity: 'uncommon',
  wondrous: true,
  weight: 15,
  entries: ['This bag has an extradimensional space.'],
}

const staffOfPower = {
  name: 'Staff of Power',
  source: 'XDMG',
  srd52: true,
  basicRules2024: true,
  type: 'M|XPHB',
  rarity: 'very rare',
  reqAttune: 'by a sorcerer, warlock, or wizard',
  reqAttuneTags: [
    { class: 'sorcerer' },
    { class: 'warlock' },
    { class: 'wizard' },
  ],
  weight: 4,
  weaponCategory: 'simple',
  dmg1: '1d6',
  dmgType: 'B',
  dmg2: '1d8',
  bonusWeapon: '+2',
  bonusSpellAttack: '+2',
  bonusAc: '+2',
  bonusSavingThrow: '+2',
  recharge: 'dawn',
  rechargeAmount: '{@dice 2d8 + 4}',
  charges: 20,
  staff: true,
  entries: [
    'This staff has 20 charges and grants a +2 bonus to {@variantrule Armor Class|XPHB}.',
    {
      type: 'entries',
      name: 'Spells',
      entries: ['Cast {@spell Fireball|XPHB} using {@dc 17} or spend {@chance 50} chance.'],
    },
  ],
  attachedSpells: {
    charges: {
      1: ['magic missile|xphb', 'ray of enfeeblement|xphb'],
      5: ['fireball|xphb', 'cone of cold|xphb'],
    },
  },
}

const beltOfGiantStrength = {
  name: 'Belt of Giant Strength',
  source: 'XDMG',
  srd52: true,
  basicRules2024: true,
  rarity: 'varies',
  reqAttune: true,
  wondrous: true,
  entries: [{
    type: 'table',
    colLabels: ['Belt', 'Str.', 'Rarity'],
    colStyles: ['col-8', 'col-2 text-center', 'col-2'],
    rows: [
      ['{@item Belt of Hill Giant Strength|XDMG}', '21', 'Rare'],
      ['{@item Belt of Frost Giant Strength|XDMG}', '23', 'Very Rare'],
    ],
  }],
  items: [
    'Belt of Cloud Giant Strength|XDMG',
    'Belt of Fire Giant Strength|XDMG',
  ],
  itemsHidden: true,
}

describe('magic item mapper', () => {
  it('maps standard magic items with frontmatter and vault-magic-item metadata', async () => {
    const mapped = await mapItem(bagOfHolding)
    const markdown = mapped.markdown
    expect(mapped.kind).toBe('magicItem')
    expect(markdown).toContain('title: "Bag of Holding"')
    expect(markdown).toContain('source: "XDMG"')
    expect(markdown).toContain('item_type: "Wondrous Item"')
    expect(markdown).toContain('rarity: "uncommon"')
    expect(markdown).toContain('requires_attunement: false')
    expect(markdown).toContain('wondrous: true')
    expect(markdown).toContain('weight: 15')
    expect(markdown).toContain('  - "magic-item"')
    expect(markdown).not.toContain('  - "item"\n')
    expect(markdown).not.toContain('item/magic')
    expect(markdown).not.toContain('srd-5-2-1')
    expect(markdown).toContain('*Uncommon | Source: XDMG*')
    expect(markdown).toContain('This bag has an extradimensional space.')
    expect(markdown).toContain('```vault-magic-item\nweight: 15\n```')
    expect(markdown).toMatch(/export_hash: "sha256-[0-9a-f]{12}"/)
  })

  it('maps Staff of Power charges, restrictions, bonuses, spells, and inline tags', async () => {
    const markdown = (await mapMagicItemRecord(staffOfPower)).markdown
    expect(markdown).toContain('rarity: "very rare"')
    expect(markdown).toContain('requires_attunement: true')
    expect(markdown).toContain('attunement_restriction:')
    expect(markdown).toContain('charges: 20')
    expect(markdown).toContain('recharge: "dawn"')
    expect(markdown).toContain('recharge_amount: "2d8 + 4"')
    expect(markdown).toContain('bonus_ac: "+2"')
    expect(markdown).toContain('bonus_weapon: "+2"')
    expect(markdown).toContain('bonus_saving_throw: "+2"')
    expect(markdown).toContain('bonus_spell_attack: "+2"')
    expect(markdown).toContain('staff: true')
    expect(markdown).toContain('casts:')
    expect(markdown).toContain('  - "Magic Missile (1 charge)"')
    expect(markdown).toContain('  - "Fireball (5 charges)"')
    expect(markdown).toContain('```vault-magic-item')
    // The flat bonuses stay frontmatter, which the sheet states itself; as
    // fence effects they would apply always (MYDND-292, MYDND-333).
    expect(markdown).not.toContain('type: "ac_bonus"')
    expect(markdown).not.toContain('type: "weapon_attack_bonus"')
    expect(markdown).toContain('| Spell | Charge Cost |')
    expect(markdown).toContain('| Magic Missile | 1 |')
    expect(markdown).toContain('| Cone Of Cold | 5 |')
    expect(markdown).toContain('Armor Class')
    expect(markdown).toContain('DC 17')
    expect(markdown).toContain('50% chance')
    expect(markdown).not.toContain('{@')
  })

  it('maps variable-rarity item groups and table variants', async () => {
    const markdown = (await mapMagicItemRecord(beltOfGiantStrength)).markdown
    expect(markdown).toContain('item_type: "Item Group"')
    expect(markdown).toContain('rarity: "varies"')
    expect(markdown).toContain('requires_attunement: true')
    expect(markdown).toContain('| Belt | Str. | Rarity |')
    expect(markdown).toContain('| Belt of Hill Giant Strength | 21 | Rare |')
    expect(markdown).toContain('Belt of Cloud Giant Strength')
  })

  it('imports magic items into the configured magic-items folder', async () => {
    const created: string[] = []
    const vault: ItemVault = {
      exists: async () => false,
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({
        item: [
          { ...bagOfHolding, srd52: undefined },
          { ...bagOfHolding, name: 'Skipped SRD Item', srd52: true },
        ],
      }),
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }
    await expect(importItems(vault, 'items.json', DEFAULT_NOTE_FOLDERS)).resolves.toEqual({ imported: 1, updated: 0, skipped: 1, reprinted: 0 })
    expect(created).toEqual(['Homebrew/5etools/magic-items/bag-of-holding.md'])
  })

  it('cleans inline tags and accepts direct builder use', () => {
    expect(cleanMagicItemInlineTags('{@variantrule Armor Class|XPHB}')).toBe('Armor Class')
    expect(cleanMagicItemInlineTags('{@dice 2d8 + 4}')).toBe('2d8 + 4')
  })

  it('recursively renders Very Cool Tattoo named entries and nested lists', async () => {
    const tattoo = {
      name: 'Very Cool Tattoo',
      source: 'XDMG',
      rarity: 'legendary',
      wondrous: true,
      entries: [{
        type: 'entries',
        name: 'Impresive Strikes',
        entries: [
          'Once on each of your turns, you can deal extra damage.',
          {
            type: 'list',
            items: [
              'The attack deals {@damage 4d6} extra damage.',
              'The tattoo sheds bright light.',
            ],
          },
        ],
      }],
    }

    const markdown = (await mapMagicItemRecord(tattoo)).markdown

    expect(markdown).toContain('**Impresive Strikes.**')
    expect(markdown).toContain('Once on each of your turns, you can deal extra damage.')
    expect(markdown).toContain('- The attack deals 4d6 extra damage.')
    expect(markdown).toContain('- The tattoo sheds bright light.')
  })

  it('maps Great Goggles curse true with charges and recharge metadata', async () => {
    const goggles = {
      name: 'Great Goggles',
      source: 'XDMG',
      rarity: 'rare',
      curse: true,
      wondrous: true,
      charges: 3,
      recharge: 'dawn',
      rechargeAmount: '{@dice 1d3}',
      entries: ['A curse consumes the wearers sight.'],
    }

    const markdown = (await mapMagicItemRecord(goggles)).markdown

    expect(markdown).toContain('cursed: true')
    expect(markdown).toContain('  - "cursed"')
    expect(markdown).toContain('charges: 3')
    expect(markdown).toContain('recharge: "dawn"')
    expect(markdown).toContain('recharge_amount: "1d3"')
  })

  it('distinguishes magic items from wondrous items', async () => {
    const ring = await mapMagicItemRecord({
      name: 'Ring of Protection',
      source: 'DMG',
      type: 'RG',
      rarity: 'rare',
      reqAttune: true,
      bonusAc: '+1',
      bonusSavingThrow: '+1',
      entries: ['You gain a +1 bonus to AC and saving throws while wearing this ring.'],
    })
    expect(ring.markdown).toContain('item_type: "Ring"')
    expect(ring.markdown).not.toContain('wondrous: true')
    expect(ring.markdown).toContain('*Rare | Source: DMG*')
    expect(ring.markdown).toContain('bonus_ac: "+1"')
    expect(ring.markdown).not.toContain('type: "ac_bonus"')

    const genericMagic = await mapMagicItemRecord({
      name: 'Mystery Relic',
      source: 'DMG',
      rarity: 'uncommon',
      entries: ['A mysterious relic.'],
    })
    expect(genericMagic.markdown).toContain('item_type: "Magic Item"')
    expect(genericMagic.markdown).not.toContain('wondrous: true')
  })

  it('imports magicvariants.json with inherits flattening, _copy resolution, and SRD/reprint filtering', async () => {
    const created: Record<string, string> = {}
    const vault: ItemVault = {
      exists: async path => path in created,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({
        magicvariant: [
          {
            name: '+1 Weapon',
            type: 'GV|DMG',
            requires: [{ weapon: true }],
            inherits: {
              namePrefix: '+1 ',
              source: 'DMG',
              reprintedAs: ['+1 Weapon|XDMG'],
              rarity: 'uncommon',
              bonusWeapon: '+1',
              entries: ['You have a {=bonusWeapon} bonus to attack and damage rolls made with this magic weapon.'],
            },
          },
          {
            name: '+1 Weapon',
            type: 'GV|XDMG',
            requires: [{ weapon: true }],
            inherits: {
              namePrefix: '+1 ',
              source: 'XDMG',
              srd52: true,
              rarity: 'uncommon',
              bonusWeapon: '+1',
              entries: ['You have a {=bonusWeapon} bonus to attack and damage rolls made with this magic weapon.'],
            },
          },
          {
            name: 'Acheron Blade',
            type: 'GV|DMG',
            requires: [{ sword: true }],
            inherits: {
              namePrefix: 'Acheron Blade ',
              source: 'EGW',
              rarity: 'rare',
              reqAttune: true,
              bonusWeapon: '+1',
              entries: ['You gain a {=bonusWeapon} bonus to attack and damage rolls made with this magic weapon.'],
            },
          },
          {
            name: 'Base Guardian Blade',
            type: 'GV|XDMG',
            requires: [{ sword: true }],
            inherits: {
              source: 'AU',
              rarity: 'uncommon',
              reqAttune: true,
              entries: ['Base guardian property.'],
            },
          },
          {
            name: 'Studious Guardian Blade',
            source: 'AU',
            _copy: {
              name: 'Base Guardian Blade',
              source: 'AU',
              _mod: {
                'inherits.entries': {
                  mode: 'appendArr',
                  items: { type: 'entries', name: 'Studious', entries: ['Evolved studious property.'] },
                },
                'inherits.rarity': { mode: 'setProp', value: 'rare' },
              },
            },
          },
        ],
      }),
      create: async (path, content) => {
        created[path] = content
      },
    }

    // Variants are flattened, and their copies resolved, by the loader: a
    // folder import, as the plugin runs it (MYDND-333).
    const report = await importFolder(vault, 'magicvariants.json')
    expect(report).toMatchObject({ imported: 3, skipped: 1, reprinted: 1, unresolved: 0 })
    expect(Object.keys(created).sort()).toEqual([
      'Homebrew/5etools/magic-items/acheron-blade.md',
      'Homebrew/5etools/magic-items/base-guardian-blade.md',
      'Homebrew/5etools/magic-items/studious-guardian-blade.md',
    ])

    const acheron = created['Homebrew/5etools/magic-items/acheron-blade.md']
    expect(acheron).toContain('item_type: "Weapon"')
    expect(acheron).not.toContain('wondrous: true')
    expect(acheron).toContain('You gain a +1 bonus to attack and damage rolls made with this magic weapon.')
    expect(acheron).toContain('bonus_weapon: "+1"')
    expect(acheron).not.toContain('type: "weapon_attack_bonus"')

    const studious = created['Homebrew/5etools/magic-items/studious-guardian-blade.md']
    expect(studious).toContain('rarity: "rare"')
    expect(studious).toContain('Base guardian property.')
    expect(studious).toContain('**Studious.** Evolved studious property.')
  })

  it('resolves {#itemEntry ...} references from itemGroup with and without explicit source', async () => {
    const created: Record<string, string> = {}
    const vault: ItemVault = {
      exists: async path => path in created,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({
        item: [
          {
            name: 'Acid Absorbing Tattoo',
            source: 'TCE',
            resist: ['acid'],
            rarity: 'very rare',
            reqAttune: true,
            wondrous: true,
            entries: ['{#itemEntry Absorbing Tattoo|TCE}'],
          },
          {
            name: 'Potion of Fire Resistance',
            source: 'DMG',
            type: 'P',
            rarity: 'uncommon',
            entries: ['{#itemEntry Potion of Resistance}'],
          },
        ],
        itemGroup: [
          {
            name: 'Absorbing Tattoo',
            source: 'TCE',
            entries: [
              'Produced by a special needle, this magic tattoo features designs that emphasize one color.',
              {
                type: 'entries',
                name: 'Tattoo Attunement',
                entries: ['To attune to this item, you hold the needle to your skin.'],
              },
              {
                type: 'entries',
                name: 'Damage Absorption',
                entries: ['When you take damage of the chosen type, you can use your reaction to gain immunity.'],
              },
            ],
          },
          {
            name: 'Potion of Resistance',
            source: 'DMG',
            entries: ['When you drink this potion, you gain resistance to one type of damage for 1 hour.'],
          },
        ],
      }),
      create: async (path, content) => {
        created[path] = content
      },
    }

    // The two item groups are written too, as variant groups (MYDND-292).
    const report = await importFolder(vault, 'items.json')
    expect(report).toMatchObject({ imported: 4, skipped: 0 })

    const tattoo = created['Homebrew/5etools/magic-items/acid-absorbing-tattoo.md']
    expect(tattoo).toContain('Produced by a special needle, this magic tattoo features designs that emphasize one color.')
    expect(tattoo).toContain('**Tattoo Attunement.** To attune to this item, you hold the needle to your skin.')
    expect(tattoo).toContain('**Damage Absorption.** When you take damage of the chosen type, you can use your reaction to gain immunity.')
    expect(tattoo).not.toContain('{#itemEntry')

    const potion = created['Homebrew/5etools/magic-items/potion-of-fire-resistance.md']
    expect(potion).toContain('item_type: "Potion"')
    expect(potion).toContain('When you drink this potion, you gain resistance to one type of damage for 1 hour.')
  })
})

// MYDND-292: the fence the catalog reads, and what it carries.
describe('magic item mapper: effects, casts and flags', () => {
  const fenceOf = (markdown: string): Record<string, unknown> => {
    const match = /```vault-magic-item\n([\s\S]*?)\n```/.exec(markdown)
    if (!match) throw new Error('no vault-magic-item fence')
    return parseNote(`---\n${match[1]}\n---\n`).frontmatter
  }

  it('writes structured effects into the vault-magic-item fence, and leaves the flat bonuses to frontmatter', async () => {
    const markdown = (await mapMagicItemRecord({
      name: 'Robe of the Archmagi',
      source: 'XDMG',
      rarity: 'legendary',
      wondrous: true,
      reqAttune: 'by a sorcerer, warlock, or wizard',
      bonusAc: '+2',
      bonusSavingThrow: '+2',
      bonusSpellSaveDc: '+2',
      bonusSpellAttack: '+2',
      ability: { static: { int: 19 }, con: 2 },
      resist: ['fire', { special: 'damage from traps' }],
      conditionImmune: ['charmed'],
      modifySpeed: { static: { fly: 60 }, equal: { climb: 'walk' } },
      entries: ['A robe.'],
    })).markdown

    expect(markdown).not.toContain('```vault-item')
    expect(fenceOf(markdown).effects).toEqual([
      { type: 'ability_score_set', ability: 'int', score: 19 },
      { type: 'ability_score_bonus', ability: 'con', amount: 2, max: 20 },
      { type: 'resistance', value: 'fire' },
      { type: 'condition_immunity', value: 'charmed' },
      { type: 'spell_save_dc_bonus', amount: 2 },
      { type: 'speed', mode: 'fly', amount: 60 },
      { type: 'speed', mode: 'climb', equalsWalk: true },
    ])
    expect(parseNote(markdown).frontmatter.bonus_ac).toBe('+2')
    expect(noteProblems('magic-item', fenceOf(markdown))).toEqual([])
  })

  it('writes no effects for a potion, or for a manual that raises a score once', async () => {
    const potion = (await mapMagicItemRecord({ name: 'Potion of Hill Giant Strength', source: 'XDMG', type: 'P|XDMG', rarity: 'uncommon', ability: { static: { str: 21 } }, entries: ['Drink it.'] })).markdown
    const manual = (await mapMagicItemRecord({ name: 'Manual of Bodily Health', source: 'XDMG', rarity: 'very rare', wondrous: true, ability: { con: 2 }, entries: ['Read it.'] })).markdown

    expect(potion).not.toContain('effects:')
    expect(manual).not.toContain('effects:')
  })

  it('writes casts as parseCast reads them, the flags, the value, and the base item', async () => {
    const note = parseNote((await mapMagicItemRecord(staffOfPower)).markdown)

    expect(note.frontmatter.casts).toEqual([
      'Magic Missile (1 charge)',
      'Ray of Enfeeblement (1 charge)',
      'Fireball (5 charges)',
      'Cone of Cold (5 charges)',
    ])
    expect(note.frontmatter.staff).toBe(true)
    expect(note.frontmatter.sentient).toBeUndefined()
    expect(fenceOf(note.body ?? '').base_item).toBe('quarterstaff')

    const sentient = parseNote((await mapMagicItemRecord({
      name: 'Blackrazor',
      source: 'DMG',
      type: 'M',
      rarity: 'legendary',
      sentient: true,
      value: 5000000,
      baseItem: 'greatsword|phb',
      attachedSpells: { will: ['haste|phb'], daily: { '1e': ['fly|phb'] }, other: ['speak with dead'] },
      entries: ['A sword.'],
    })).markdown)
    expect(sentient.frontmatter.sentient).toBe(true)
    expect(sentient.frontmatter.value_cp).toBe(5000000)
    expect(sentient.frontmatter.casts).toEqual(['Haste (at will)', 'Fly (1/day)', 'Speak with Dead'])
    expect(fenceOf(sentient.body ?? '').base_item).toBe('greatsword')
  })
})
