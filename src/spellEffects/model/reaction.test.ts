import { describe, expect, it } from 'vitest'

import {
  PARRY_DEFAULT_LOOK,
  SHIELD_DEFAULT_LOOK,
  acReactionsFrom,
  applicableReactions,
  reactionArea,
  spellAttackKind,
  strikeAttackKind,
} from './reaction'

const ARCHMAGE = [
  '---',
  'title: Archmage',
  'ac: 17',
  '---',
  '```statblock',
  'name: Archmage',
  'ac: 17',
  'reactions:',
  '  - name: "Protective Magic (3/Day)"',
  '    desc: "The archmage casts [[Counterspell]] or [[Shield]] in response to the spell\'s trigger."',
  '```',
].join('\n')

const MAGE_2014 = [
  '```statblock',
  'name: Apprentice Mage',
  'ac: 12',
  'traits:',
  '  - name: "Spellcasting"',
  '    desc: "1st level (4 slots): [[Mage Armor]], [[Magic Missile]], [[Shield]]"',
  '```',
].join('\n')

const KNIGHT = [
  '```statblock',
  'name: Knight',
  'ac: 18',
  'reactions:',
  '  - name: "Parry"',
  '    desc: "*Trigger:* The knight is hit by a melee attack roll while holding a weapon. *Response:* The knight adds 2 to its AC against that attack, possibly causing it to miss."',
  '```',
].join('\n')

const PIRATE_ADMIRAL = [
  '```statblock',
  'name: Pirate Admiral',
  'ac: 17',
  'reactions:',
  '  - name: "Defensive Stance"',
  '    desc: "*Trigger:* The pirate is hit by a melee attack roll while holding a weapon. *Response:* The pirate adds 4 to its AC against melee attack rolls (including the triggering attack) until the start of its next turn."',
  '```',
].join('\n')

const VESSEL_SHARD = [
  '```statblock',
  'name: Vessel Shard',
  'ac: 15',
  'reactions:',
  '  - name: "Arcane Shield ((Recharge 6))"',
  '    desc: "*Trigger:* The shard is hit by an attack roll. *Response:* The shard adds 5 to its AC against that attack, possibly causing it to miss."',
  '```',
].join('\n')

const ZUWAI = [
  '```statblock',
  'name: Zuwai',
  'ac: 19',
  'reactions:',
  '  - name: "Drowning Shield"',
  '    desc: "*Trigger:* A creature targets the zuwai with an attack. *Response:* It gains a +5 bonus to AC until the start of its next turn."',
  '```',
].join('\n')

const SHIELD_GUARDIAN = [
  '```statblock',
  'name: Shield Guardian',
  'ac: 17',
  'reactions:',
  '  - name: "Protection"',
  '    desc: "*Trigger:* An attack roll hits the wearer of the guardian\'s amulet while the wearer is within 5 feet of the guardian. *Response:* The wearer gains a +5 bonus to AC, including against the triggering attack and possibly causing it to miss, until the start of the guardian\'s next turn."',
  '```',
].join('\n')

const KUO_TOA = [
  '```statblock',
  'name: Kuo-toa',
  'ac: 13',
  'reactions:',
  '  - name: "Sticky Shield"',
  '    desc: "*Trigger:* A creature misses the kuo-toa with a melee attack roll using a weapon. *Response:* Strength Saving Throw: DC 11."',
  '```',
].join('\n')

const PC_WITH_SHIELD = [
  '```charsheet',
  'name: "Gabriela Santana"',
  'proficiency_bonus: 5',
  'spell_slots:',
  '  "1": 4',
  '  "2": 2',
  'spells:',
  '  - level: 1',
  '    spells:',
  '      - "Shield"',
  '      - "Magic Missile"',
  'feats:',
  '  - "Defensive Duelist"',
  '```',
  '```vault-vitals',
  'spell_slots_used:',
  '  "1": 3',
  '  "2": 2',
  '```',
  '```vault-character',
  'scene_effects:',
  '  "spell:Shield":',
  '    delivery: "on-target"',
  '    look: "frost"',
  '    color: "#38bdf8"',
  '```',
].join('\n')

const PC_NO_SLOTS = [
  '```charsheet',
  'name: "Tapped Wizard"',
  'proficiency_bonus: 3',
  'spell_slots:',
  '  "1": 2',
  'spells:',
  '  - level: 1',
  '    spells:',
  '      - "Shield"',
  '```',
  '```vault-vitals',
  'spell_slots_used:',
  '  "1": 2',
  '```',
].join('\n')

const PC_FREE_CAST = [
  '```charsheet',
  'name: "Magic Initiate"',
  'proficiency_bonus: 2',
  'spell_slots:',
  '  "1": 1',
  'free_cast_spells:',
  '  - key: "feat:magic-initiate:shield"',
  '    name: "Shield"',
  '    uses: 1',
  '```',
  '```vault-vitals',
  'spell_slots_used:',
  '  "1": 1',
  '```',
].join('\n')

/** At will: `uses: null` (`SheetFreeCast`), never spent, even with every slot gone. */
const PC_AT_WILL = PC_FREE_CAST.replace('    uses: 1', '    uses: null')

/**
 * A D&D Beyond note projected before MYDND-36: no `spell_slots`, so its slots
 * come from its classes on read (`slotTable`). A 1st-level Wizard has two, both spent.
 */
const DDB_NO_SLOT_KEY = [
  '```charsheet',
  'name: "Old Import"',
  'ddb_id: 12345',
  'proficiency_bonus: 2',
  'hit_dice:',
  '  - label: "Wizard"',
  '    formula: "1d6"',
  'spells:',
  '  - level: 1',
  '    spells:',
  '      - "Shield"',
  '```',
  '```vault-vitals',
  'spell_slots_used:',
  '  "1": 2',
  '```',
].join('\n')

describe('acReactionsFrom (MYDND-324)', () => {
  it('detects Shield in monster reactions with usage detail', () => {
    expect(acReactionsFrom(ARCHMAGE)).toEqual([
      {
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: '3/Day',
        look: SHIELD_DEFAULT_LOOK,
      },
    ])
  })

  it('detects Shield in older Spellcasting traits', () => {
    expect(acReactionsFrom(MAGE_2014)).toEqual([
      {
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: null,
        look: SHIELD_DEFAULT_LOOK,
      },
    ])
  })

  it('parses melee-only single-attack Parry and until-next-turn Defensive Stance', () => {
    expect(acReactionsFrom(KNIGHT)).toEqual([
      {
        name: 'Parry',
        bonus: 2,
        meleeOnly: true,
        untilNextTurn: false,
        detail: null,
        look: PARRY_DEFAULT_LOOK,
      },
    ])
    expect(acReactionsFrom(PIRATE_ADMIRAL)).toEqual([
      {
        name: 'Defensive Stance',
        bonus: 4,
        meleeOnly: true,
        untilNextTurn: true,
        detail: null,
        look: PARRY_DEFAULT_LOOK,
      },
    ])
  })

  it('strips Recharge detail and uses Shield look for Arcane Shield and Drowning Shield', () => {
    expect(acReactionsFrom(VESSEL_SHARD)).toEqual([
      {
        name: 'Arcane Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: false,
        detail: 'Recharge 6',
        look: SHIELD_DEFAULT_LOOK,
      },
    ])
    expect(acReactionsFrom(ZUWAI)).toEqual([
      {
        name: 'Drowning Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: null,
        look: SHIELD_DEFAULT_LOOK,
      },
    ])
  })

  it('ignores ally-only reactions (Shield Guardian Protection) and non-AC shield reactions (Sticky Shield)', () => {
    expect(acReactionsFrom(SHIELD_GUARDIAN)).toEqual([])
    expect(acReactionsFrom(KUO_TOA)).toEqual([])
  })

  it('reads PC Shield with remaining slots, custom scene_effects look, and Defensive Duelist', () => {
    expect(acReactionsFrom(PC_WITH_SHIELD)).toEqual([
      {
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: '1 slot left',
        look: { look: 'frost', color: '#38bdf8' },
      },
      {
        name: 'Defensive Duelist',
        bonus: 5,
        meleeOnly: true,
        untilNextTurn: true,
        detail: 'melee',
        look: PARRY_DEFAULT_LOOK,
      },
    ])
  })

  // MYDND-401: pact slots are spent on a counter of their own.
  it('counts a Warlock’s pact slots for PC Shield', () => {
    const pact = (used: number) =>
      PC_NO_SLOTS.replace('  "1": 2\nspells:', '  "1": 2\n  "2": 2\npact_slots:\n  "2": 2\nspells:').replace(
        'spell_slots_used:',
        `pact_slots_used: ${used}\nspell_slots_used:`,
      )
    expect(acReactionsFrom(pact(1)).map(r => r.detail)).toEqual(['1 slot left'])
    expect(acReactionsFrom(pact(2))).toEqual([])
  })

  it('skips PC Shield when all spell slots are spent and no free cast remains', () => {
    expect(acReactionsFrom(PC_NO_SLOTS)).toEqual([])
  })

  it('allows PC Shield via an unspent free cast even when spell slots are empty', () => {
    expect(acReactionsFrom(PC_FREE_CAST)).toEqual([
      {
        name: 'Shield',
        bonus: 5,
        meleeOnly: false,
        untilNextTurn: true,
        detail: '1 free',
        look: SHIELD_DEFAULT_LOOK,
      },
    ])
  })

  it('offers an at-will free cast of Shield however many slots are spent', () => {
    expect(acReactionsFrom(PC_AT_WILL)).toMatchObject([{ name: 'Shield', detail: 'at will' }])
  })

  it('counts the slots a note without spell_slots has from its classes', () => {
    expect(acReactionsFrom(DDB_NO_SLOT_KEY)).toEqual([])
    const oneSpent = DDB_NO_SLOT_KEY.replace('  "1": 2', '  "1": 1')
    expect(acReactionsFrom(oneSpent)).toMatchObject([{ name: 'Shield', detail: '1 slot left' }])
  })
})

describe('applicableReactions', () => {
  const shield = acReactionsFrom(ARCHMAGE)[0]
  const parry = acReactionsFrom(KNIGHT)[0]

  it('matches the half-open margin [ac, ac + bonus) and excludes totals outside it', () => {
    expect(applicableReactions([shield], 16, 17, 'ranged')).toEqual([])
    expect(applicableReactions([shield], 17, 17, 'ranged')).toEqual([shield])
    expect(applicableReactions([shield], 21, 17, 'ranged')).toEqual([shield])
    expect(applicableReactions([shield], 22, 17, 'ranged')).toEqual([])
  })

  it('respects meleeOnly triggers and sorts highest bonus first', () => {
    expect(applicableReactions([parry], 18, 18, 'ranged')).toEqual([])
    expect(applicableReactions([parry], 18, 18, 'melee')).toEqual([parry])
    expect(applicableReactions([parry, shield], 18, 18, 'melee').map(r => r.name)).toEqual(['Shield', 'Parry'])
  })
})

describe('attack kind helpers and reactionArea', () => {
  it('classifies melee vs ranged spells and strikes', () => {
    expect(spellAttackKind('Fire Bolt', '120 feet')).toBe('ranged')
    expect(spellAttackKind('Thorn Whip', '30 feet')).toBe('melee')
    expect(spellAttackKind('Vampiric Touch', 'self')).toBe('melee')
    // Cast on yourself, then hurled 60 feet: "Make a ranged spell attack" (MYDND-398).
    expect(spellAttackKind('Produce Flame', 'self')).toBe('ranged')
    expect(spellAttackKind('Chill Touch', 'Touch')).toBe('melee')
    // A swing's weapon as `swingOf` builds it: `category` is simple/martial, `itemType` the split.
    const longbow = { weapon: { itemType: 'Ranged Weapon', category: 'martial' } }
    const dagger = { weapon: { itemType: 'Melee Weapon', category: 'simple' } }
    expect(strikeAttackKind(longbow, '150/600 ft')).toBe('ranged')
    expect(strikeAttackKind(dagger, 'melee or 20/60 ft')).toBe('melee')
    // No swing: the line's range, as `weaponRange` writes it.
    expect(strikeAttackKind(null, '80/320 ft')).toBe('ranged')
    expect(strikeAttackKind(null, 'ranged')).toBe('ranged')
    expect(strikeAttackKind(null, 'melee or 20/60 ft')).toBe('melee')
    expect(strikeAttackKind(null, 'melee, reach 10 ft')).toBe('melee')
    expect(strikeAttackKind(null, 'melee')).toBe('melee')
  })

  it('builds a circle around the target slightly wider than its footprint', () => {
    const circle = reactionArea({
      bolt: SHIELD_DEFAULT_LOOK,
      at: { x: 200, y: 100 },
      radius: 35,
      scale: { cell: 70, feetPerCell: 5 },
      level: 'ground',
      hidden: true,
    })
    expect(circle).toEqual({
      shape: 'circle',
      points: [
        { x: 200, y: 100 },
        { x: 200 + 35 * 1.15, y: 100 },
      ],
      color: SHIELD_DEFAULT_LOOK.color,
      effect: SHIELD_DEFAULT_LOOK.look,
      walls: false,
      level: 'ground',
      hidden: true,
    })
  })
})
