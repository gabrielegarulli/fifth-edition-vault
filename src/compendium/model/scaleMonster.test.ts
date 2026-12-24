import { describe, expect, it } from 'vitest'

import type { StatblockFence } from './monsters'
import { scaleStatblock } from './scaleMonster'
import {
  CR_STEPS,
  crToPb,
  crToString,
  crToXp,
  isScalableCr,
  scaledMonsterName,
} from './scaleMonsterTables'

const SKIRMISHER: StatblockFence = {
  name: 'Sky Skirmisher',
  size: 'Medium',
  type: 'elemental',
  alignment: 'Neutral',
  ac: 12,
  hp: 11,
  hit_dice: '2d8 + 2',
  speed: '20 ft., Fly 50 ft.',
  initiative: '+2 (12)',
  stats: [10, 14, 12, 11, 12, 11],
  skillsaves: [{ perception: 5 }],
  passive: 15,
  languages: 'Auran',
  cr: '1/4',
  actions: [
    {
      name: 'Talons',
      desc: '*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 4 (1d4 + 2) Slashing damage, or 9 (3d4 + 2) Slashing damage if it moved 30+ feet straight toward the target.',
    },
    {
      name: 'Wind Javelin',
      desc: '*Melee Attack Roll or Ranged Attack Roll:* +4, reach 5 ft. or range 30/120 ft. *Hit:* 5 (1d6 + 2) Piercing damage plus 2 (1d4) Thunder damage.',
    },
  ],
}

const CULTIST: StatblockFence = {
  name: 'Deep Cultist',
  ac: 14,
  hp: 137,
  hit_dice: '25d8 + 25',
  speed: '30 ft.',
  initiative: '+7 (17)',
  stats: [10, 19, 12, 16, 18, 15],
  saves: [{ intelligence: 6 }, { wisdom: 7 }],
  skillsaves: [{ arcana: 6 }, { perception: 7 }, { religion: 6 }],
  passive: 17,
  cr: '8',
  actions: [
    {
      name: 'Tentacle Lash',
      desc: '*Melee Attack Roll:* +7, reach 10 ft. *Hit:* 7 (1d6 + 4) Slashing damage plus 14 (4d6) Psychic damage. Escape DC 14.',
    },
    {
      name: 'Mind Rot',
      desc: '*Wisdom Saving Throw:* DC 15, one creature within 90 feet. *Failure:* 27 (6d8) Psychic damage. *Success:* Half damage only.',
    },
    {
      name: 'Spellcasting',
      desc: 'The cultist casts spells using Wisdom as the spellcasting ability (spell save DC 15, +7 to hit with spell attacks):\n- **At Will:** [[Minor Illusion]]',
    },
  ],
}

describe('CR table helpers', () => {
  it('lists all 34 standard CRs from 0 to 30', () => {
    expect(CR_STEPS).toHaveLength(34)
    expect(CR_STEPS.slice(0, 5)).toEqual([0, 0.125, 0.25, 0.5, 1])
    expect(CR_STEPS[CR_STEPS.length - 1]).toBe(30)
  })

  it('checks scalability strictly against the 34 standard values', () => {
    expect(isScalableCr(0)).toBe(true)
    expect(isScalableCr(0.25)).toBe(true)
    expect(isScalableCr(30)).toBe(true)
    expect(isScalableCr(null)).toBe(false)
    expect(isScalableCr(undefined)).toBe(false)
    expect(isScalableCr(-1)).toBe(false)
    expect(isScalableCr(31)).toBe(false)
    expect(isScalableCr(1.5)).toBe(false)
  })

  it('formats CRs and scaled monster names cleanly', () => {
    expect(crToString(0)).toBe('0')
    expect(crToString(0.125)).toBe('1/8')
    expect(crToString(0.25)).toBe('1/4')
    expect(crToString(0.5)).toBe('1/2')
    expect(crToString(12)).toBe('12')
    expect(scaledMonsterName('Goblin', 5)).toBe('Goblin (CR 5)')
    expect(scaledMonsterName('Goblin', 0.25)).toBe('Goblin (CR 1/4)')
  })

  it('returns standard proficiency bonus and XP across tiers', () => {
    expect(crToPb(0)).toBe(2)
    expect(crToPb(4)).toBe(2)
    expect(crToPb(5)).toBe(3)
    expect(crToPb(8)).toBe(3)
    expect(crToPb(9)).toBe(4)
    expect(crToPb(17)).toBe(6)
    expect(crToPb(29)).toBe(9)
    expect(crToPb(30)).toBe(9)

    expect(crToXp(0)).toBe(10)
    expect(crToXp(0.125)).toBe(25)
    expect(crToXp(0.25)).toBe(50)
    expect(crToXp(5)).toBe(1800)
    expect(crToXp(20)).toBe(25000)
    expect(crToXp(30)).toBe(155000)
    expect(crToXp(99)).toBeNull()
  })
})

describe('scaleStatblock', () => {
  it('returns the original fence untouched when target CR equals base CR or is invalid', () => {
    const same = scaleStatblock(SKIRMISHER, 0.25, 0.25)
    expect(same.scaled).toBe(false)
    expect(same.fence).toBe(SKIRMISHER)
    expect(same.xp).toBe(50)
    expect(same.pb).toBe(2)

    const outOfRange = scaleStatblock(SKIRMISHER, 0.25, 35)
    expect(outOfRange.scaled).toBe(false)
    expect(outOfRange.fence).toBe(SKIRMISHER)
  })

  it('scales a low-CR skirmisher up to CR 5 with internally consistent stats, prose, and expertise', () => {
    const snapshot = JSON.stringify(SKIRMISHER)
    const res = scaleStatblock(SKIRMISHER, 0.25, 5)

    // Never mutates input fence.
    expect(JSON.stringify(SKIRMISHER)).toBe(snapshot)

    expect(res.scaled).toBe(true)
    expect(res.cr).toBe(5)
    expect(res.xp).toBe(1800)
    expect(res.pb).toBe(3)
    expect(res.fence.cr).toBe('5')

    // AC scales by DMG AC ratio (12 * 15 / 13 = 14).
    expect(res.fence.ac).toBe(14)

    // HP & hit dice scale proportionally (11 * 138 / 42.5 = 36, range [29, 43] -> 4d8 + 12 = 30) and update CON.
    expect(res.fence.hp).toBe(30)
    expect(res.fence.hit_dice).toBe('4d8 + 12')
    expect(res.fence.stats?.[2]).toBe(16) // CON 12 (+1) -> 16 (+3)

    // Attack bonus shifts by idealHitOut - idealHitIn (+6 - +3 = +3 -> +7), raising DEX from 14 (+2) to 18 (+4).
    expect(res.fence.stats?.[1]).toBe(18)
    expect(res.fence.initiative).toBe('+4 (14)')

    // Perception had expertise (+5 = WIS +1 + 2*PB +4) -> at PB +3, becomes +7 and Passive 17.
    expect(res.fence.skillsaves).toEqual([{ perception: 7 }])
    expect(res.fence.passive).toBe(17)

    // Actions rewrite attack roll and damage dice + averages.
    const javelin = res.fence.actions?.[1]?.desc ?? ''
    expect(javelin).toContain('*Melee Attack Roll or Ranged Attack Roll:* +7')
    expect(javelin).toMatch(/\*Hit:\* \d+ \(\d+d\d+ \+ 4\) Piercing damage plus \d+ \(\d+d\d+\) Thunder damage/)
  })

  it("keeps the 5 that Advantage adds to a passive Initiative (MYDND-404)", () => {
    const { fence } = scaleStatblock({ name: 'Quick', cr: 2, ac: 13, hp: 40, stats: [14, 14, 14, 10, 10, 10], initiative: '+2 (17)' }, 2, 8)
    const [, mod, passive] = /^([+-]\d+) \((\d+)\)$/.exec(String(fence.initiative)) ?? []
    expect(Number(passive)).toBe(10 + Number(mod) + 5)
  })

  it('scales a CR 8 cultist down to CR 2 and preserves 2024 initiative proficiency and casting stat', () => {
    const res = scaleStatblock(CULTIST, 8, 2)

    expect(res.scaled).toBe(true)
    expect(res.xp).toBe(450)
    expect(res.pb).toBe(2)

    // HP drops substantially from 137.
    expect(Number(res.fence.hp)).toBeLessThan(80)
    expect(Number(res.fence.hp)).toBeGreaterThan(30)

    // AC drops from 14 (14 * 13 / 16 = 11).
    expect(res.fence.ac).toBe(11)

    // Initiative had DEX (+4) + PB (+3) = +7 -> 1x PB preserved with lower DEX & PB +2.
    expect(res.fence.initiative).toMatch(/^\+\d+ \(\d+\)$/)
    const dexMod = Math.floor(((res.fence.stats?.[1] ?? 10) - 10) / 2)
    expect(res.fence.initiative).toBe(`+${dexMod + 2} (${10 + dexMod + 2})`)

    // Spellcasting DC shifts from 15 -> 12 (idealDc 16 -> 13 = -3), spell attack +7 -> +3, spells preserved.
    const spells = res.fence.actions?.[2]?.desc ?? ''
    expect(spells).toContain('spell save DC 12')
    expect(spells).toContain('+3 to hit with spell attacks')
    expect(spells).toContain('[[Minor Illusion]]')

    // Escape DC and Mind Rot DC both drop by 3 (14 -> 11, 15 -> 12).
    expect(res.fence.actions?.[0]?.desc).toContain('Escape DC 11')
    expect(res.fence.actions?.[1]?.desc).toContain('DC 12')

    // WIS dropped because Spellcasting DC dropped faster than PB alone (-3 DC vs -1 PB -> -2 WIS mod).
    expect(res.fence.stats?.[4]).toBe(14)
    // WIS save (+7 = WIS +4 + PB +3) becomes WIS +2 + PB +2 = +4.
    expect(res.fence.saves).toEqual([{ intelligence: 5 }, { wisdom: 4 }])
  })

  it('scales 2014 weapon attacks, flat damage, newline-wrapped dice, and enchanted weapons', () => {
    const legacy: StatblockFence = {
      name: 'Relic Guard',
      ac: 18,
      hp: 52,
      hit_dice: '8d8 + 16',
      initiative: '+0 (10)',
      stats: [16, 10, 14, 10, 11, 10],
      cr: '3',
      actions: [
        {
          name: 'Longsword +2',
          desc: '*Melee Weapon Attack:* +7 to hit, reach 5 ft., one target. *Hit:* 10 (1d8 \n+ 5) slashing damage.',
        },
        {
          name: 'Bite',
          desc: '*Melee Weapon Attack:* +5 to hit, reach 5 ft. *Hit:* 1 Piercing damage.',
        },
        {
          name: 'Drain',
          desc: 'The guard regains 5 (1d10) Hit Points and drains 3 (1d6) from its target Strength.',
        },
      ],
    }

    const res = scaleStatblock(legacy, 3, 10)
    // Armored STR fighter keeps DEX 10 instead of inflating DEX for plate AC.
    expect(res.fence.stats?.[1]).toBe(10)
    expect(res.fence.ac).toBe(24) // 18 * 17 / 13 = 24

    // 2014 attack wording updated and +2 enchantment preserved.
    const sword = res.fence.actions?.[0]?.desc ?? ''
    expect(sword).toContain('*Melee Weapon Attack:* +10 to hit')
    expect(sword).not.toContain('\n')

    // Flat hit damage scaled up from 1.
    const bite = res.fence.actions?.[1]?.desc ?? ''
    expect(bite).toMatch(/\*Hit:\* [2-9]\d* Piercing damage|\*Hit:\* [2-9] Piercing damage/)

    // Non-damage parenthesized dice (Hit Points & Strength drain) are left untouched.
    const drain = res.fence.actions?.[2]?.desc ?? ''
    expect(drain).toBe(legacy.actions?.[2]?.desc)
  })

  it('degrades gracefully on non-numeric AC/HP, missing hit_dice, missing stats, and compound dice', () => {
    const weird: StatblockFence = {
      name: 'Oddity',
      ac: '10 + Dex',
      hp: '50 Finishing Blow',
      cr: '5',
      actions: [
        {
          name: 'Chaos',
          desc: '*Melee Attack Roll:* +6. *Hit:* 17 (2d10 + 1d4 + 4) force damage and 7 (2d6 necrotic damage.',
        },
      ],
    }

    const res = scaleStatblock(weird, 5, 12)
    expect(res.scaled).toBe(true)
    expect(res.fence.ac).toBe('10 + Dex')
    expect(res.fence.hp).toBe('50 Finishing Blow')
    expect(res.fence.actions?.[0]?.desc).toContain('*Melee Attack Roll:* +8')
    // Compound dice and malformed unclosed paren stay intact rather than corrupting text.
    expect(res.fence.actions?.[0]?.desc).toContain('17 (2d10 + 1d4 + 4) force damage')
    expect(res.fence.actions?.[0]?.desc).toContain('7 (2d6 necrotic damage.')
  })

  it('scales numeric HP without hit_dice cleanly', () => {
    const noHd: StatblockFence = { name: 'Construct', ac: 15, hp: 40, cr: '2' }
    const res = scaleStatblock(noHd, 2, 6)
    expect(res.fence.hp).toBe(66) // 40 * 153 / 93 = 66
    expect(res.fence.hit_dice).toBeUndefined()
  })

  it('clamps save DCs at 10 minimum when scaling high-CR creatures down to CR 0', () => {
    const high: StatblockFence = {
      name: 'Titan',
      ac: 19,
      hp: 350,
      hit_dice: '20d20 + 140',
      stats: [26, 12, 24, 14, 16, 18],
      cr: '20',
      actions: [
        {
          name: 'Roar',
          desc: '*Constitution Saving Throw:* DC 15. *Failure:* 22 (4d10) Thunder damage.',
        },
      ],
    }
    const res = scaleStatblock(high, 20, 0)
    expect(res.fence.actions?.[0]?.desc).toContain('DC 10')
    expect(Number(res.fence.hp)).toBeGreaterThanOrEqual(1)
  })

  it('scales parenthetical AC notes while preserving the note and leaving armored DEX untouched (MYDND-341)', () => {
    const armored: StatblockFence = {
      name: 'Stoneback',
      // 13 === 10 + DEX (+3), so an unarmored check without the note guard would shift DEX.
      ac: '13 (natural armor)',
      hp: 40,
      stats: [12, 16, 14, 6, 12, 8],
      cr: '2',
    }
    const res = scaleStatblock(armored, 2, 10)
    expect(res.scaled).toBe(true)
    expect(res.fence.ac).toBe('17 (natural armor)')
    expect(res.fence.stats?.[1]).toBe(16)
  })
})

describe('mythic actions (MYDND-451)', () => {
  it('scale with the rest of the statblock', () => {
    const claw = { name: 'Claw', desc: '*Melee Attack Roll:* +7, reach 5 ft. *Hit:* 7 (1d6 + 4) Slashing damage.' }
    const { fence } = scaleStatblock({ ...CULTIST, actions: [claw], mythic_actions: [claw] }, 8, 15)
    expect(fence.mythic_actions).toEqual(fence.actions)
    expect(fence.mythic_actions).not.toEqual([claw])
  })
})
