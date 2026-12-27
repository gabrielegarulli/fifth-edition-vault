import { describe, expect, it } from 'vitest'

import type { Sheet } from '../../characterModel'
import type { StatblockFence } from '../../compendium'
import { checkParty, monsterFromFence, pcFromSheet } from './partyCheck'
import { castsFromSlots, classLevel, healingCheck, healKit } from './partyCheckHeal'

/**
 * The healing half of the Party check. Every source here is SRD 5.2.1's; the
 * stat block is the SRD's Troll (CC-BY-4.0), written as the bestiary fences it.
 */

function sheet(over: Partial<Sheet>): Sheet {
  return {
    name: 'PC',
    level: 5,
    classes: 'Fighter 5',
    proficiency_bonus: 3,
    ac: 16,
    hp: { current: 40, max: 40, temp: 0 },
    abilities: [],
    saves: [],
    attacks: [],
    spells: [],
    spellcasting: null,
    subclasses: [],
    race: 'Human',
    ...over,
  } as unknown as Sheet
}

const LONGSWORD = { name: 'Longsword', source: 'item', equipped: true, range: null, activation: 'action', attack: 7, damage: '1d8+4', damageType: 'Slashing', properties: [] }
const MACE = { name: 'Mace', source: 'item', equipped: true, range: null, activation: 'action', attack: 5, damage: '1d6+2', damageType: 'Bludgeoning', properties: [] }

const FIGHTER = sheet({
  name: 'Fighter',
  classes: 'Fighter 5',
  ac: 18,
  hp: { current: 44, max: 44, temp: 0 },
  attacks: [LONGSWORD] as Sheet['attacks'],
  class_resources: [{ key: 'second_wind', name: 'Second Wind', uses: 3, resets: 'long_rest', roll: '1d10+5' }],
})

const CLERIC = sheet({
  name: 'Cleric',
  classes: 'Cleric (Life Domain) 5',
  subclasses: ['Life Domain'],
  ac: 18,
  hp: { current: 38, max: 38, temp: 0 },
  attacks: [MACE] as Sheet['attacks'],
  spellcasting: { ability: 'WIS', mod: 4, attack: 7, dc: 15 },
  spells: [
    { level: 0, spells: ['Sacred Flame'] },
    { level: 1, spells: ['Cure Wounds', 'Healing Word', 'Bless'] },
    { level: 2, spells: ['Aid'] },
  ],
  spell_slots: { '1': 4, '2': 3, '3': 2 },
  class_resources: [{ key: 'channel_divinity', name: 'Channel Divinity', uses: 2, resets: 'long_rest' }],
})

const PALADIN = sheet({
  name: 'Paladin',
  classes: 'Paladin 5',
  class_resources: [{ key: 'lay_on_hands', name: 'Lay on Hands', uses: 25, resets: 'long_rest', points: true, unit: 'HP' }],
})

const ROGUE_ORC = sheet({ name: 'Rogue', classes: 'Rogue (Thief) 5', race: 'Orc', attacks: [LONGSWORD] as Sheet['attacks'] })

const TROLL: StatblockFence = {
  name: 'Troll',
  ac: 15,
  hp: 94,
  cr: 5,
  stats: [18, 13, 20, 7, 9, 7],
  actions: [
    { name: 'Multiattack', desc: 'The troll makes three Rend attacks.' },
    { name: 'Rend', desc: '*Melee Attack Roll:* +7, reach 10 ft. *Hit:* 11 (2d6 + 4) Slashing damage.' },
  ],
}

describe('healKit', () => {
  it('reads a Life cleric: healing spells, Preserve Life and Aid, with their slots', () => {
    const kit = healKit(CLERIC)
    expect(kit.slots).toEqual({ 1: 4, 2: 3, 3: 2 })
    const byName = Object.fromEntries(kit.sources.map(s => [s.name, s]))
    // Cure Wounds 2d8 + 4, an action; Healing Word 2d4 + 4, a bonus action.
    expect(byName['Cure Wounds']).toMatchObject({ avg: 13, bonus: false, slot: true })
    expect(byName['Healing Word']).toMatchObject({ avg: 9, bonus: true, slot: true })
    expect(byName['Preserve Life']).toMatchObject({ avg: 25, uses: 2, slot: false })
    expect(kit.temp).toEqual([{ name: 'Aid', kind: 'pre', avg: 5, targets: 3, slot: true, raisesMax: true }])
  })

  it('reads Second Wind off its resource roll, and Lay on Hands as one pool', () => {
    expect(healKit(FIGHTER).sources).toEqual([
      { name: 'Second Wind', avg: 10.5, uses: 3, slot: false, bonus: true, self: true, targets: 1 },
    ])
    expect(healKit(PALADIN).sources[0]).toMatchObject({ name: 'Lay on Hands', avg: 25, uses: 1, bonus: true, self: false })
  })

  it('reads Uncanny Dodge off the Rogue level and Relentless Endurance off the species', () => {
    const kit = healKit(ROGUE_ORC)
    expect(kit.uncannyDodge).toBe(true)
    expect(kit.selfPickups).toBe(1)
  })

  it('counts no healing spell without a slot to cast it', () => {
    expect(healKit(sheet({ ...CLERIC, spell_slots: {} })).sources.map(s => s.name)).toEqual(['Preserve Life'])
  })

  it('leaves out a spell no slot is high enough for', () => {
    const kit = healKit(sheet({ ...CLERIC, spells: [{ level: 6, spells: ['Heal', 'Healing Word'] }] }))
    expect(kit.sources.map(s => s.name)).toEqual(['Healing Word', 'Preserve Life'])
  })

  it('reads a class level off the classes line', () => {
    expect(classLevel('Fighter 5 / Cleric (Life Domain) 3', 'cleric')).toBe(3)
    expect(classLevel('Wizard 7', 'Fighter')).toBe(0)
  })
})

describe('castsFromSlots', () => {
  const CLERIC_11 = { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 }

  it('casts Heal from the sixth-level slot only, and the rest on the next spell', () => {
    // 16 slots, half on healing: one Heal, seven Cure Wounds.
    expect(castsFromSlots(CLERIC_11, 8, [6, 1])).toEqual([1, 7])
  })

  it('counts a slot above the level, and none below it', () => {
    expect(castsFromSlots(CLERIC_11, 16, [5])).toEqual([3])
    expect(castsFromSlots({ 1: 4 }, 4, [3])).toEqual([0])
  })

  it('spends the lowest slot that will do, so a later spell keeps its own', () => {
    expect(castsFromSlots({ 1: 2, 6: 1 }, 3, [1, 6])).toEqual([3, 0])
    expect(castsFromSlots({ 1: 2, 6: 1 }, 2, [1, 6])).toEqual([2, 0])
    expect(castsFromSlots({ 1: 1, 3: 1, 6: 1 }, 3, [3, 1])).toEqual([2, 1])
  })

  it('never casts more than the budget', () => {
    expect(castsFromSlots(CLERIC_11, 0, [1])).toEqual([0])
    expect(castsFromSlots(CLERIC_11, 2, [6, 1])).toEqual([1, 1])
  })
})

/** One character against enough damage to spend everything they have. */
const spendAll = (over: Partial<Sheet>, others = 0) =>
  healingCheck({
    party: [pcFromSheet(sheet(over)), ...Array.from({ length: others }, (_, i) => pcFromSheet(sheet({ name: `Ally ${i + 1}` })))],
    rounds: 4,
    damageTaken: 4000,
    partyHp: 80,
    partyDpr: 1000,
    actionDpr: [1, ...Array<number>(others).fill(1)],
    bonusDpr: [0, ...Array<number>(others).fill(0)],
    attacksPerTurn: 3,
    resources: 1,
  })

describe('slots by level, and temporary HP that do not stack (MYDND-404)', () => {
  const CASTER = {
    name: 'Caster',
    classes: 'Cleric 11',
    level: 11,
    spellcasting: { ability: 'WIS', mod: 5, attack: 9, dc: 17 } as Sheet['spellcasting'],
    spell_slots: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1 },
  }

  it('a Cleric 11 casts Heal once, and Cure Wounds from the slots Heal cannot use', () => {
    const r = spendAll({ ...CASTER, spells: [{ level: 1, spells: ['Cure Wounds', 'Heal'] }] })
    expect(r.used.map(u => [u.name, u.used])).toEqual([
      ['Heal', 1],
      ['Cure Wounds', 7],
    ])
  })

  it('a Cleric 5 casts Mass Healing Word from its two third-level slots only', () => {
    const r = spendAll(
      {
        ...CASTER,
        spell_slots: { '1': 4, '2': 3, '3': 2 },
        spells: [{ level: 1, spells: ['Healing Word', 'Mass Healing Word'] }],
      },
      3,
    )
    expect(Object.fromEntries(r.used.map(u => [u.name, u.used]))).toEqual({ 'Mass Healing Word': 2, 'Healing Word': 2 })
  })

  it('takes the larger of False Life and Heroism, not both', () => {
    const temp = (...names: string[]) => spendAll({ ...CASTER, spells: [{ level: 1, spells: names }] }).temp
    // False Life is 2d4 + 4 = 9 once; Heroism is 5 a round for four rounds.
    expect(temp('False Life')).toBeCloseTo(9)
    expect(temp('Heroism')).toBeCloseTo(20)
    expect(temp('False Life', 'Heroism')).toBeCloseTo(20)
    // Aid raises the maximum, so it adds to either.
    expect(temp('Aid')).toBeCloseTo(5)
    expect(temp('Aid', 'False Life', 'Heroism')).toBeCloseTo(25)
  })
})

describe('the with-healing verdict', () => {
  const troll = monsterFromFence(TROLL)
  if (!troll) throw new Error('the troll has no hit points to rate')

  it('is the plain verdict for a party with nothing to heal with', () => {
    const plain = [pcFromSheet(sheet({ name: 'A', attacks: [LONGSWORD] as Sheet['attacks'] })), pcFromSheet(sheet({ name: 'B', attacks: [LONGSWORD] as Sheet['attacks'] }))]
    const r = checkParty([troll], plain)
    expect(r.healing.fraction).toBeCloseTo(r.fraction)
    expect(r.healing.verdict).toBe(r.verdict)
  })

  it('a healer lowers the share of HP the fight costs, and says what was spent', () => {
    const party = [pcFromSheet(FIGHTER), pcFromSheet(CLERIC)]
    const r = checkParty([troll], party)
    expect(r.healing.fraction).toBeLessThan(r.fraction)
    expect(r.healing.healed + r.healing.temp).toBeGreaterThan(0)
    expect(r.healing.used.length).toBeGreaterThan(0)
  })

  it('a party with nothing left heals nothing', () => {
    const party = [pcFromSheet(FIGHTER), pcFromSheet(CLERIC)]
    const none = checkParty([troll], party, { resources: 0 })
    expect(none.healing.healed).toBe(0)
    expect(none.healing.temp).toBe(0)
    expect(none.healing.fraction).toBeCloseTo(none.fraction)
    // The no-healing verdict does not move with it.
    expect(none.fraction).toBeCloseTo(checkParty([troll], party).fraction)
  })

  it('spends the bonus-action spell before the action one', () => {
    const party = [pcFromSheet(FIGHTER), pcFromSheet(CLERIC)]
    const used = checkParty([troll], party).healing.used.map(u => u.name)
    expect(used).toContain('Healing Word')
    expect(used).not.toContain('Cure Wounds')
  })

  it('skips a heal that costs more than it saves, and says why', () => {
    const pc = pcFromSheet(FIGHTER)
    const r = healingCheck({
      party: [
        {
          ...pc,
          heal: {
            sources: [{ name: 'Weak Heal', avg: 1, uses: 5, slot: false, bonus: false, self: false, targets: 1 }],
            temp: [],
            uncannyDodge: false,
            slots: {},
            selfPickups: 0,
          },
        },
      ],
      rounds: 4,
      damageTaken: 80,
      partyHp: 44,
      partyDpr: 20,
      actionDpr: [20],
      bonusDpr: [0],
      attacksPerTurn: 3,
      resources: 1,
    })
    expect(r.healed).toBe(0)
    expect(r.notes[0]).toMatch(/^Weak Heal \(Fighter\) isn't worth its turn here/)
  })

  it('Uncanny Dodge reduces damage, the fewer attacks the more', () => {
    const rogue = pcFromSheet(ROGUE_ORC)
    const base = { party: [rogue], rounds: 4, damageTaken: 80, partyHp: 40, partyDpr: 20, actionDpr: [20], bonusDpr: [0], resources: 1 }
    const one = healingCheck({ ...base, attacksPerTurn: 1 }).reduced
    const three = healingCheck({ ...base, attacksPerTurn: 3 }).reduced
    expect(one).toBeCloseTo(40)
    expect(three).toBeGreaterThan(0)
    expect(three).toBeLessThan(one)
  })

  it('says who can pick a character back up in the one-turn warning', () => {
    const squishy = sheet({ name: 'Squishy', hp: { current: 9, max: 9, temp: 0 }, attacks: [LONGSWORD] as Sheet['attacks'] })
    const r = checkParty([troll], [pcFromSheet(squishy), pcFromSheet(CLERIC)])
    const warning = r.warnings.find(w => w.startsWith('Squishy'))
    expect(warning).toMatch(/can drop in one monster turn/)
    expect(warning).toMatch(/The party can bring them back up with .*Healing Word.*: \d+ uses? between everyone\./)
    // One pool: two fragile characters next to one cleric are told the same count, not one each.
    const twin = sheet({ name: 'Twin', hp: { current: 9, max: 9, temp: 0 }, attacks: [LONGSWORD] as Sheet['attacks'] })
    const both = checkParty([troll], [pcFromSheet(squishy), pcFromSheet(twin), pcFromSheet(CLERIC)])
    const [a, b] = both.healing.pickups
    // The cleric's 9 slots, half on healing (4 Healing Words), and 2 Preserve Life: 6 in all, for both.
    expect(a.shared).toBe(6)
    expect(b.shared).toBe(a.shared)
    expect(both.warnings.find(w => w.startsWith('Twin'))).toMatch(/between everyone/)
    const alone = checkParty([troll], [pcFromSheet(squishy), pcFromSheet(sheet({ name: 'B', attacks: [LONGSWORD] as Sheet['attacks'] }))])
    expect(alone.warnings.find(w => w.startsWith('Squishy'))).toMatch(/Nobody in the party can heal them back up/)
  })
})
