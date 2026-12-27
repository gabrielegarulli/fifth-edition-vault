import { describe, expect, it } from 'vitest'

import type { Sheet } from '../../characterModel'
import type { StatblockFence } from '../../compendium'
import {
  attacksPerAction,
  checkParty,
  crStepsApart,
  diceAverage,
  estimateCr,
  hitChance,
  monsterDamage,
  monsterFromFence as readMonster,
  multiattackRoutines,
  parseAction,
  pcDamage,
  pcFromSheet,
  saveChance,
} from './partyCheck'

/**
 * The stat block text below is the **System Reference Document 5.2.1**'s
 * (CC-BY-4.0), written the way the bestiary's `statblock` fences carry it:
 * `*Melee Attack Roll:*`, `*Hit:*`, `*Failure:*`. Nothing here is from a book
 * outside the SRD.
 */

/** A monster that must have hit points, which every block here but the MYDND-473 cases does. */
const monsterFromFence = (...args: Parameters<typeof readMonster>) => {
  const m = readMonster(...args)
  if (!m) throw new Error(`${args[0].name} has no hit points to rate`)
  return m
}

const OGRE: StatblockFence = {
  name: 'Ogre',
  ac: 11,
  hp: 68,
  cr: 2,
  stats: [19, 8, 16, 5, 7, 7],
  actions: [
    { name: 'Greatclub', desc: '*Melee Attack Roll:* +6, reach 5 ft. *Hit:* 13 (2d8 + 4) Bludgeoning damage.' },
    {
      name: 'Javelin',
      desc: '*Melee or Ranged Attack Roll:* +6, reach 5 ft. or range 30/120 ft. *Hit:* 11 (2d6 + 4) Piercing damage.',
    },
  ],
}

const TROLL: StatblockFence = {
  name: 'Troll',
  ac: 15,
  hp: 94,
  cr: 5,
  stats: [18, 13, 20, 7, 9, 7],
  traits: [
    {
      name: 'Regeneration',
      desc: "The troll regains 15 Hit Points at the start of each of its turns. If the troll takes Acid or Fire damage, this trait doesn't function on the troll's next turn.",
    },
  ],
  actions: [
    { name: 'Multiattack', desc: 'The troll makes three Rend attacks.' },
    { name: 'Rend', desc: '*Melee Attack Roll:* +7, reach 10 ft. *Hit:* 11 (2d6 + 4) Slashing damage.' },
  ],
}

const ADULT_RED_DRAGON: StatblockFence = {
  name: 'Adult Red Dragon',
  ac: 19,
  hp: 256,
  cr: 17,
  stats: [27, 10, 25, 16, 13, 23],
  saves: [{ dexterity: 6 }, { wisdom: 7 }],
  immunities: 'Fire',
  actions: [
    {
      name: 'Multiattack',
      desc: 'The dragon makes three Rend attacks. It can replace one attack with a use of Spellcasting to cast Scorching Ray.',
    },
    {
      name: 'Rend',
      desc: '*Melee Attack Roll:* +14, reach 10 ft. *Hit:* 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.',
    },
    {
      name: 'Fire Breath (Recharge 5–6)',
      desc: '*Dexterity Saving Throw:* DC 21, each creature in a 60-foot Cone. *Failure:* 59 (17d6) Fire damage. *Success:* Half damage.',
    },
  ],
  legendary_description:
    "Legendary Action Uses: 3 (4 in Lair). Immediately after another creature's turn, the dragon can expend a use to take one of the following actions.",
  legendary_actions: [
    { name: 'Pounce', desc: 'The dragon moves up to half its Speed, and it makes one Rend attack.' },
  ],
}

const GOBLIN_SCIMITAR =
  '*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing damage if the attack roll had Advantage.'

/** The fields of a sheet the check reads; the rest of `Sheet` does not matter to it. */
function sheet(over: Partial<Sheet>): Sheet {
  return {
    name: 'PC',
    level: 5,
    classes: 'Fighter 5',
    ac: 16,
    hp: { current: 44, max: 44, temp: 0 },
    abilities: [],
    saves: [],
    attacks: [],
    spells: [],
    spellcasting: null,
    ...over,
  } as unknown as Sheet
}

const FIGHTER = sheet({
  name: 'Fighter',
  classes: 'Fighter 5',
  ac: 18,
  hp: { current: 44, max: 44, temp: 0 },
  saves: [
    { label: 'STR', proficient: true, total: 6 },
    { label: 'DEX', proficient: false, total: 1 },
    { label: 'CON', proficient: true, total: 5 },
    { label: 'INT', proficient: false, total: 0 },
    { label: 'WIS', proficient: false, total: 1 },
    { label: 'CHA', proficient: false, total: -1 },
  ],
  attacks: [
    { name: 'Longsword', source: 'item', equipped: true, range: null, activation: 'action', attack: 7, damage: '1d8+4', damageType: 'Slashing', properties: [] },
    { name: 'Dagger', source: 'item', equipped: false, range: null, activation: 'action', attack: 9, damage: '1d4+4', damageType: 'Piercing', properties: [] },
  ],
})

const WIZARD = sheet({
  name: 'Wizard',
  classes: 'Wizard 5',
  ac: 12,
  hp: { current: 27, max: 27, temp: 0 },
  saves: [
    { label: 'STR', proficient: false, total: -1 },
    { label: 'DEX', proficient: false, total: 2 },
    { label: 'CON', proficient: false, total: 2 },
    { label: 'INT', proficient: true, total: 7 },
    { label: 'WIS', proficient: true, total: 4 },
    { label: 'CHA', proficient: false, total: 0 },
  ],
  spellcasting: { ability: 'INT', mod: 4, attack: 7, dc: 15 },
  spells: [
    { level: 0, spells: ['Fire Bolt', 'Mage Hand'] },
    { level: 1, spells: ['Magic Missile'] },
  ],
})

describe('the odds', () => {
  it('a hit needs 21 − (AC − bonus) on a d20, between a natural 1 and a natural 20', () => {
    expect(hitChance(6, 11)).toBeCloseTo(0.8)
    expect(hitChance(0, 30)).toBe(0.05)
    expect(hitChance(20, 5)).toBe(0.95)
  })

  it('a save succeeds on DC − bonus or better, with no natural-20 floor', () => {
    expect(saveChance(2, 15)).toBeCloseTo(0.4)
    expect(saveChance(0, 25)).toBe(0)
  })

  it('averages a formula and keeps its dice apart, for crits', () => {
    expect(diceAverage('2d6 + 5')).toEqual({ avg: 12, dice: 7 })
    expect(diceAverage('1d8+4')).toEqual({ avg: 8.5, dice: 4.5 })
    expect(diceAverage('3')).toEqual({ avg: 3, dice: 0 })
    expect(diceAverage('a sword')).toBeNull()
  })
})

describe('parseAction', () => {
  it('reads an attack with two damage types joined by "plus"', () => {
    const rend = parseAction(ADULT_RED_DRAGON.actions![1])
    expect(rend).toMatchObject({ attack: 14, dc: null, damage: 18.5, dice: 10.5, types: ['slashing', 'fire'], area: false })
  })

  it('reads a 2024 save effect: DC, ability, half on a success, an area, a recharge', () => {
    const breath = parseAction(ADULT_RED_DRAGON.actions![2])
    expect(breath).toMatchObject({ attack: null, dc: 21, ability: 'dex', half: true, area: true, damage: 59.5, types: ['fire'] })
    expect(breath.recharge).toBeCloseTo(1 / 3)
  })

  it('reads the 2014 spellings too', () => {
    const old = parseAction({
      name: 'Bite',
      desc: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.',
    })
    expect(old).toMatchObject({ attack: 5, damage: 7.5, types: ['piercing'] })
    const save = parseAction({
      name: 'Poison Breath (Recharge 6)',
      desc: 'The drake exhales poison in a 15-foot cone. Each creature in that area must make a DC 13 Constitution saving throw, taking 21 (6d6) poison damage on a failed save, or half as much damage on a successful one.',
    })
    expect(save).toMatchObject({ dc: 13, ability: 'con', half: true, area: true, damage: 21 })
    expect(save.recharge).toBeCloseTo(1 / 6)
  })

  it('leaves out damage that only happens "if" something else did', () => {
    expect(parseAction({ name: 'Scimitar', desc: GOBLIN_SCIMITAR }).damage).toBe(5.5)
  })

  it('takes the larger of two damages joined by "or"', () => {
    const versatile = parseAction({
      name: 'Longsword',
      desc: '*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 7 (1d8 + 3) Slashing damage or 8 (1d10 + 3) Slashing damage if used with two hands.',
    })
    expect(versatile.damage).toBe(8.5)
  })
})

describe('multiattackRoutines', () => {
  it('counts a named attack', () => {
    const actions = TROLL.actions!.map(parseAction)
    const routines = multiattackRoutines(actions[0].desc, actions)
    expect(routines.map(r => r.map(x => [x.action.name, x.count]))).toEqual([[['Rend', 3]]])
  })

  it('reads a legendary action that makes an attack', () => {
    const actions = ADULT_RED_DRAGON.actions!.map(parseAction)
    const pounce = parseAction((ADULT_RED_DRAGON.legendary_actions as Array<{ name: string; desc: string }>)[0])
    expect(multiattackRoutines(pounce.desc, actions)[0]).toEqual([{ action: actions[1], count: 1 }])
  })
})

describe('attacksPerAction', () => {
  it('reads Extra Attack off the class levels', () => {
    expect(attacksPerAction('Fighter 4')).toBe(1)
    expect(attacksPerAction('Fighter 5')).toBe(2)
    expect(attacksPerAction('Fighter 11')).toBe(3)
    expect(attacksPerAction('Fighter 20')).toBe(4)
    expect(attacksPerAction('Paladin (Oath of Devotion) 6')).toBe(2)
    expect(attacksPerAction('Rogue (Thief) 13')).toBe(1)
  })

  it('does not stack it across classes', () => {
    expect(attacksPerAction('Fighter 5 / Ranger 5')).toBe(2)
  })
})

describe('pcFromSheet', () => {
  it('takes equipped weapons, with Extra Attack', () => {
    const pc = pcFromSheet(FIGHTER)
    expect(pc.attacksPerAction).toBe(2)
    expect(pc.options.map(o => o.name)).toEqual(['Longsword'])
    expect(pc.saves.str).toBe(6)
  })

  it('turns an SRD damage cantrip into an attack, at its level\'s dice', () => {
    const pc = pcFromSheet(WIZARD)
    expect(pc.options).toHaveLength(1)
    // Fire Bolt at level 5: 2d10.
    expect(pc.options[0]).toMatchObject({ name: 'Fire Bolt', kind: 'attack', bonus: 7, damage: 11, types: ['fire'] })
  })

  it('leaves out a row that rolls no attack, whose save or DC it cannot read', () => {
    const shove = { name: 'Shield Bash', source: 'feature', equipped: true, range: null, activation: 'action', attack: null, damage: '1d4', damageType: null, properties: [] }
    const pc = pcFromSheet(sheet({ ...FIGHTER, attacks: [...(FIGHTER.attacks ?? []), shove] as Sheet['attacks'] }))
    expect(pc.options.map(o => o.name)).toEqual(['Longsword'])
  })

  it('uses the encounter\'s HP over the sheet\'s', () => {
    expect(pcFromSheet(FIGHTER, 10).hp).toBe(10)
  })
})

describe('damage each way', () => {
  it('a character: hit chance × damage, plus crits, times their attacks', () => {
    const ogre = monsterFromFence(OGRE)
    // Longsword +7 vs AC 11: hits 85 %; (0.85 × 8.5 + 0.05 × 4.5) × 2 attacks.
    expect(pcDamage(pcFromSheet(FIGHTER), ogre).dpr).toBeCloseTo((0.85 * 8.5 + 0.05 * 4.5) * 2)
  })

  it('Extra Attack repeats the Attack action, never a bonus-action strike', () => {
    const ogre = monsterFromFence(OGRE)
    const strike = (activation: string): Sheet['attacks'][number] => ({
      name: 'Unarmed Strike', source: 'feature', equipped: true, range: null, activation, attack: 7, damage: '1d8+4', damageType: 'Bludgeoning', properties: [],
    })
    // A level-5 Monk: Unarmed Strike twice with the action, once more with Martial Arts' bonus action.
    const monk = pcFromSheet(sheet({ name: 'Monk', classes: 'Monk 5', attacks: [strike('action'), strike('bonus action')] }))
    const one = 0.85 * 8.5 + 0.05 * 4.5
    expect(pcDamage(monk, ogre)).toMatchObject({ bonus: expect.closeTo(one, 5), dpr: expect.closeTo(one * 3, 5) })
    // An off-hand weapon is a bonus-action attack too: one swing, whatever the Fighter's level.
    const offHand = { name: 'Dagger (off hand)', source: 'item', equipped: true, range: null, activation: 'bonus action', attack: 7, damage: '1d4', damageType: 'Piercing', properties: [] }
    const dual = pcFromSheet(sheet({ ...FIGHTER, attacks: [...(FIGHTER.attacks ?? []), offHand] as Sheet['attacks'] }))
    expect(pcDamage(dual, ogre).bonus).toBeCloseTo(0.85 * 2.5 + 0.05 * 2.5)
  })

  it('resistances and immunities cut it, and say how much', () => {
    const dragon = monsterFromFence(ADULT_RED_DRAGON)
    const vs = pcDamage(pcFromSheet(WIZARD), dragon)
    expect(vs.dpr).toBe(0)
    expect(vs.blocked).toBe(1)
  })

  it('a monster: its Multiattack, not its single attack', () => {
    const troll = monsterFromFence(TROLL)
    const fighter = pcFromSheet(FIGHTER)
    const turn = monsterDamage(troll, [fighter])
    // Rend +7 vs AC 18: hits 50 %; three of them.
    expect(turn.dpr).toBeCloseTo(3 * (0.5 * 11 + 0.05 * 7))
    expect(turn.best).toBe('Multiattack: 3 × Rend')
  })

  it('a recharge weapon counts for its chance, and legendary actions on top', () => {
    const dragon = monsterFromFence(ADULT_RED_DRAGON)
    expect(dragon.legendaryUses).toBe(3)
    const party = [pcFromSheet(FIGHTER), pcFromSheet(WIZARD)]
    const withLegendary = monsterDamage(dragon, party)
    const without = monsterDamage({ ...dragon, legendary: [] }, party)
    expect(withLegendary.dpr).toBeGreaterThan(without.dpr)
  })
})

describe('monsterFromFence', () => {
  it('reads regeneration, saves and immunities', () => {
    expect(monsterFromFence(TROLL).regeneration).toBe(15)
    const dragon = monsterFromFence(ADULT_RED_DRAGON)
    expect(dragon.immunities).toEqual(['fire'])
    expect(dragon.saves.dex).toBe(6)
    expect(dragon.saves.str).toBe(8)
  })

  // The lines are the notes' own, from Lore's bestiary and the 5etools importer.
  it('reads the three defence keys the notes write, not the `damage_` spellings (MYDND-469)', () => {
    const m = monsterFromFence({ ...OGRE, resistances: 'Cold, Fire, Lightning', immunities: 'Necrotic, Poison', vulnerabilities: 'Radiant' })
    expect(m.resistances).toEqual(['cold', 'fire', 'lightning'])
    expect(m.immunities).toEqual(['necrotic', 'poison'])
    expect(m.vulnerabilities).toEqual(['radiant'])
  })

  it.each([
    ['the importer', 'Cold, Poison; Bludgeoning, Piercing, and Slashing from nonmagical attacks'],
    ['the Lore exporter', 'Cold, Poison, Bludgeoning, Piercing, Slashing from nonmagical attacks'],
  ])('leaves out what a "nonmagical attacks" clause is about and keeps the rest, as %s writes it', (_, resistances) => {
    expect(monsterFromFence({ ...OGRE, resistances }).resistances).toEqual(['cold', 'poison'])
  })

  it('keeps a weapon type stated plainly beside a clause about another', () => {
    const m = monsterFromFence({ ...OGRE, resistances: 'Piercing; Bludgeoning and Slashing from nonmagical attacks' })
    expect(m.resistances).toEqual(['piercing'])
  })

  it('counts a resistance only silver or adamantine gets past', () => {
    const m = monsterFromFence({ ...OGRE, resistances: "Bludgeoning, Piercing, Slashing from attacks that aren't adamantine" })
    expect(m.resistances).toEqual(['bludgeoning', 'piercing', 'slashing'])
  })

  it('leaves out a vulnerability to one kind of weapon', () => {
    const m = monsterFromFence({ ...OGRE, vulnerabilities: 'Bludgeoning, Piercing, Slashing from silvered attacks' })
    expect(m.vulnerabilities).toEqual([])
  })

  it('a resisted attack lands for half in the fight', () => {
    const pc = pcFromSheet(FIGHTER)
    const plain = pcDamage(pc, monsterFromFence(OGRE)).dpr
    expect(pcDamage(pc, monsterFromFence({ ...OGRE, resistances: 'Bludgeoning, Piercing, Slashing' })).dpr).toBeCloseTo(plain / 2)
  })

  it('reads an AC with a note after it, and takes 10 for a formula or none (MYDND-453)', () => {
    expect(monsterFromFence({ ...OGRE, ac: '18 (natural armor)' }).ac).toBe(18)
    expect(monsterFromFence({ ...OGRE, ac: "13 + the spell's level" }).ac).toBe(10)
    expect(monsterFromFence({ ...OGRE, ac: undefined }).ac).toBe(10)
  })

  it('has no monster for a block without hit points, never one at 1 HP (MYDND-473)', () => {
    for (const hp of ['50 Finishing Blow', '40 + 10 for each spell level above 4', undefined]) {
      expect(readMonster({ ...OGRE, hp }), String(hp)).toBeNull()
    }
    expect(monsterFromFence({ ...OGRE, hp: '66 (12d8+12)' }).hp).toBe(66)
    // The encounter's own count is enough.
    expect(monsterFromFence({ ...OGRE, hp: '50 Finishing Blow' }, 30).hp).toBe(30)
  })

  it("uses the encounter's AC over the block's", () => {
    expect(monsterFromFence({ ...OGRE, ac: '18 (natural armor)' }, null, 15).ac).toBe(15)
  })
})

describe('estimateCr', () => {
  it('lands near the listed CR for SRD monsters', () => {
    for (const fence of [OGRE, TROLL, ADULT_RED_DRAGON]) {
      const m = monsterFromFence(fence)
      const e = estimateCr(m)
      const listed = Number(fence.cr)
      // The CR table is a rough instrument: within a band either side is the claim.
      expect(Math.abs(e.cr - listed), `${fence.name}: estimated ${e.cr}, listed ${listed}`).toBeLessThanOrEqual(
        listed < 1 ? 1 : listed <= 4 ? 1 : 3,
      )
    }
  })
})

describe('checkParty', () => {
  const party = [pcFromSheet(FIGHTER), pcFromSheet(WIZARD)]

  it('an ogre is an easy fight for four level-5 characters, and a real one for two', () => {
    const four = checkParty([monsterFromFence(OGRE)], [...party, ...party])
    expect(['Trivial', 'Easy']).toContain(four.verdict)
    expect(four.partyHp).toBe(2 * (44 + 27))
    const two = checkParty([monsterFromFence(OGRE)], party)
    expect(two.fraction).toBeGreaterThan(four.fraction)
    expect(two.rounds).toBeGreaterThan(four.rounds)
  })

  it('an adult red dragon is deadly to them, and says why', () => {
    const r = checkParty([monsterFromFence(ADULT_RED_DRAGON)], party)
    expect(r.verdict).toBe('Deadly')
    expect(r.pcs.find(p => p.name === 'Wizard')?.oneTurn).toBe(true)
    expect(r.warnings.some(w => w.includes('Wizard') && w.includes('blocked'))).toBe(true)
  })

  it('takes the weakest monster down first, so its damage leaves the fight soonest', () => {
    const r = checkParty([monsterFromFence(TROLL), monsterFromFence(OGRE)], party)
    const ogre = r.monsters.find(m => m.name === 'Ogre')!
    const troll = r.monsters.find(m => m.name === 'Troll')!
    expect(r.rounds).toBeCloseTo(ogre.rounds + troll.rounds)
    // Both monsters hit for the ogre's rounds, the troll alone after.
    expect(r.damageTaken).toBeCloseTo((ogre.dpr + troll.dpr) * ogre.rounds + troll.dpr * troll.rounds)
  })

  it('takes regeneration off the party\'s damage', () => {
    const r = checkParty([monsterFromFence(TROLL)], party)
    const troll = r.monsters[0]
    const raw = party.reduce((s, pc) => s + pcDamage(pc, monsterFromFence(TROLL)).dpr, 0)
    expect(troll.partyDpr).toBeCloseTo(raw - 15)
  })

  it('shows a listed CR only when the estimate is two steps or more away from it', () => {
    // The stock Ogre estimates a step off its listed CR 2: that is the estimate's slack, not a wrong monster.
    const stock = checkParty([monsterFromFence(OGRE)], party).monsters[0]
    expect(stock.listedCr).toBe(2)
    expect(crStepsApart(stock.listedCr!, stock.estimate.cr)).toBeLessThan(2)
    expect(stock.crDrift).toBe(false)
    // The same stat block listed at CR 8 has drifted: a rescale or a homebrew edit that went wrong.
    const drifted = checkParty([monsterFromFence({ ...OGRE, cr: 8 })], party).monsters[0]
    expect(drifted.crDrift).toBe(true)
    expect(crStepsApart(0.25, 1)).toBe(2)
    expect(crStepsApart(3, 0.3)).toBeNull()
  })

  it('says so when a stat block has no damage it can read', () => {
    const r = checkParty([monsterFromFence({ name: 'Commoner', ac: 10, hp: 4, actions: [{ name: 'Wave', desc: 'It waves.' }] })], party)
    expect(r.warnings[0]).toMatch(/Commoner: no damage could be read/)
    expect(r.verdict).toBe('Trivial')
  })
})
