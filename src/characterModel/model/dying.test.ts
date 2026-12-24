// Dying (MYDND-396): damage at 0 hit points, instant death, a death save that
// resolves itself, the cause of death, and the bonus a death save adds.

import { describe, expect, it } from 'vitest'

import { deathSaveBonus } from './deathSave'
import type { Sheet } from './sheet/sheet'
import {
  EMPTY_VITALS,
  heal,
  longRest,
  parseVitals,
  resolveDeathSave,
  serialiseVitals,
  takeDamage,
  type Vitals,
} from './vitals'
import { deathCauseLabel, projectVitals } from './vitalsProjection'
import { stringify } from 'yaml'

const MAX = 40

const fresh = (over: Partial<Vitals> = {}): Vitals => ({
  ...EMPTY_VITALS,
  present: true,
  hitDiceSpent: {},
  deathSaves: { successes: 0, failures: 0 },
  activeEffects: [],
  feats: [],
  effects: [],
  conditions: [],
  ...over,
})

/** At 0 of 40, with whatever counts are given. */
const down = (successes = 0, failures = 0, over: Partial<Vitals> = {}): Vitals =>
  fresh({ damage: MAX, deathSaves: { successes, failures }, ...over })

const sheet = (over: Partial<Sheet> = {}): Sheet =>
  ({
    version: 1,
    name: 'Gibbs',
    ddb_id: '1',
    race: null,
    classes: 'Paladin 6',
    level: 6,
    proficiency_bonus: 3,
    ac: 18,
    hp: { current: MAX, max: MAX, temp: 0 },
    speed: 30,
    initiative: 0,
    hit_dice: [],
    abilities: [],
    saves: [],
    skills: [],
    passives: { perception: 10, insight: 10, investigation: 10 },
    spellcasting: null,
    attacks: [],
    feature_dice: [],
    spells: [],
    avatar: null,
    subclasses: [],
    ...over,
  }) as Sheet

describe('takeDamage at 0 hit points', () => {
  it('is one death-save failure', () => {
    expect(takeDamage(down(), MAX, 5).deathSaves).toEqual({ successes: 0, failures: 1 })
  })

  it('is two failures on a Critical Hit', () => {
    expect(takeDamage(down(0, 0), MAX, 5, { critical: true }).deathSaves.failures).toBe(2)
    // Still capped at three.
    expect(takeDamage(down(0, 2), MAX, 5, { critical: true }).deathSaves.failures).toBe(3)
  })

  it('kills outright when the damage is at least the maximum', () => {
    const v = takeDamage(down(1, 1), MAX, MAX)
    expect(v.instantDeath).toBe(true)
    expect(projectVitals(sheet(), v)).toMatchObject({ dead: true, deathCause: 'massive_damage' })
    // One short of the maximum is a failure, not a death.
    expect(takeDamage(down(), MAX, MAX - 1)).toMatchObject({ instantDeath: false, deathSaves: { failures: 1 } })
  })

  it('takes a Stable character back to dying: the successes go and the failure counts', () => {
    const v = takeDamage(down(3, 0), MAX, 2)
    expect(v.deathSaves).toEqual({ successes: 0, failures: 1 })
    expect(projectVitals(sheet(), v)).toMatchObject({ stable: false, dead: false, down: true })
  })

  it('keeps the successes of a character still dying', () => {
    expect(takeDamage(down(2, 0), MAX, 2).deathSaves).toEqual({ successes: 2, failures: 1 })
  })

  it('counts only what gets past temporary hit points', () => {
    const v = takeDamage(down(0, 0, { temp: 5 }), MAX, 4)
    expect(v.temp).toBe(1)
    expect(v.deathSaves.failures).toBe(0)
  })

  it('leaves a character already dead as they are', () => {
    const dead = down(0, 3)
    expect(takeDamage(dead, MAX, 5).deathSaves).toEqual({ successes: 0, failures: 3 })
    expect(takeDamage(dead, MAX, 5).instantDeath).toBe(false)
  })

  it('applies none of it with no known maximum', () => {
    const v = takeDamage(fresh({ damage: 500 }), null, 500)
    expect(v.deathSaves).toEqual({ successes: 0, failures: 0 })
    expect(v.instantDeath).toBe(false)
  })
})

describe('massive damage', () => {
  it('kills a character dropped to 0 with a remainder of at least the maximum', () => {
    // 10 hit points left, 50 damage: 40 past zero, the whole maximum.
    const v = takeDamage(fresh({ damage: 30 }), MAX, 50)
    expect(v.instantDeath).toBe(true)
    expect(v.damage).toBe(MAX)
    expect(v.deathSaves).toEqual({ successes: 0, failures: 0 })
  })

  it('only drops a character whose remainder falls short, with no failure for the drop itself', () => {
    const v = takeDamage(fresh({ damage: 30 }), MAX, 49)
    expect(v.instantDeath).toBe(false)
    expect(v.deathSaves).toEqual({ successes: 0, failures: 0 })
    expect(projectVitals(sheet(), v)).toMatchObject({ down: true, dead: false })
  })

  it('counts the remainder after temporary hit points', () => {
    // 10 left and 5 temp: 55 is 40 past zero only once the temp is spent.
    expect(takeDamage(fresh({ damage: 30, temp: 5 }), MAX, 54).instantDeath).toBe(false)
    expect(takeDamage(fresh({ damage: 30, temp: 5 }), MAX, 55).instantDeath).toBe(true)
  })
})

describe('resolveDeathSave', () => {
  it('succeeds on a total of 10 or more and fails below', () => {
    expect(resolveDeathSave(down(), MAX, 10, 10).deathSaves).toEqual({ successes: 1, failures: 0 })
    expect(resolveDeathSave(down(), MAX, 9, 9).deathSaves).toEqual({ successes: 0, failures: 1 })
  })

  it('reads the total, so a bonus or a penalty decides a middling face', () => {
    // Aura of Protection's +3 lifts an 8; Exhaustion 2's −4 sinks a 12.
    expect(resolveDeathSave(down(), MAX, 8, 11).deathSaves.successes).toBe(1)
    expect(resolveDeathSave(down(), MAX, 12, 8).deathSaves.failures).toBe(1)
  })

  it('regains 1 hit point on a natural 20, and the counts go with it', () => {
    const v = resolveDeathSave(down(1, 2), MAX, 20, 18)
    const p = projectVitals(sheet(), v)
    expect(p.hp.current).toBe(1)
    expect(v.deathSaves).toEqual({ successes: 0, failures: 0 })
  })

  it('heals to exactly 1 when the stored damage runs past the maximum', () => {
    // A maximum the GM lowered: damage 50 against 40 is still 0 hit points.
    const v = resolveDeathSave(down(0, 0, { damage: 50 }), MAX, 20, 20)
    expect(projectVitals(sheet(), v).hp.current).toBe(1)
  })

  it('is two failures on a natural 1, whatever the total', () => {
    expect(resolveDeathSave(down(0, 0), MAX, 1, 12).deathSaves).toEqual({ successes: 0, failures: 2 })
    expect(resolveDeathSave(down(0, 2), MAX, 1, 1).deathSaves.failures).toBe(3)
  })

  it('makes no save for a character who is not dying', () => {
    const up = fresh({ damage: 10 })
    expect(resolveDeathSave(up, MAX, 15, 15)).toBe(up)
    const stable = down(3, 0)
    expect(resolveDeathSave(stable, MAX, 15, 15)).toBe(stable)
    const dead = down(0, 3)
    expect(resolveDeathSave(dead, MAX, 20, 20)).toBe(dead)
    const killed = down(0, 0, { instantDeath: true })
    expect(resolveDeathSave(killed, MAX, 20, 20)).toBe(killed)
    const unknown = fresh({ damage: 40 })
    expect(resolveDeathSave(unknown, null, 15, 15)).toBe(unknown)
  })
})

describe('instant death in the fence', () => {
  it('round-trips, and is written only while true', () => {
    const killed = down(0, 0, { instantDeath: true })
    const out = serialiseVitals(killed, '2026-12-18T00:00:00Z')
    expect(out.instant_death).toBe(true)
    expect(parseVitals(stringify(out)).instantDeath).toBe(true)
    expect('instant_death' in serialiseVitals(down(), '2026-12-18T00:00:00Z')).toBe(false)
  })

  it('reads only a literal true', () => {
    expect(parseVitals('hp: {damage: 40, temp: 0}\ninstant_death: "yes"\n').instantDeath).toBe(false)
    expect(parseVitals('hp: {damage: 40, temp: 0}\ninstant_death: true\n').instantDeath).toBe(true)
  })

  it('goes with any heal and with a long rest', () => {
    const killed = down(0, 0, { instantDeath: true })
    expect(heal(killed, 40, 1).instantDeath).toBe(false)
    expect(projectVitals(sheet(), heal(killed, 40, 1)).dead).toBe(false)
    expect(longRest(killed).instantDeath).toBe(false)
  })
})

describe('the cause of death', () => {
  it('names each of the three', () => {
    expect(projectVitals(sheet(), down(0, 3)).deathCause).toBe('failures')
    expect(projectVitals(sheet(), down(0, 0, { instantDeath: true })).deathCause).toBe('massive_damage')
    expect(projectVitals(sheet(), fresh({ exhaustion: 6 })).deathCause).toBe('exhaustion')
    expect(projectVitals(sheet(), down(0, 2)).deathCause).toBeNull()
  })

  it('counts an instant death only at 0 hit points', () => {
    const revived = fresh({ damage: 39, instantDeath: true })
    expect(projectVitals(sheet(), revived)).toMatchObject({ dead: false, deathCause: null })
  })

  it('has the words the sheet shows', () => {
    expect(deathCauseLabel('failures')).toBe('3 failed death saves')
    expect(deathCauseLabel('massive_damage')).toBe('Massive damage')
    expect(deathCauseLabel('exhaustion')).toBe('Exhaustion 6')
  })
})

describe('deathSaveBonus', () => {
  const MODS = { STR: 3, DEX: 0, CON: 2, INT: -1, WIS: 1, CHA: 3 }
  const abilities = Object.entries(MODS).map(([label, mod]) => ({ label, score: 10 + mod * 2, mod }))
  /** Six saves at their ability, proficiency in WIS and CHA, plus `extra` on every one and `own` on one. */
  const saves = (extra: number, own: Partial<Record<keyof typeof MODS, number>> = {}) =>
    (Object.keys(MODS) as (keyof typeof MODS)[]).map(label => {
      const proficient = label === 'WIS' || label === 'CHA'
      return { label, proficient, total: MODS[label] + (proficient ? 3 : 0) + extra + (own[label] ?? 0) }
    })

  it('is what every save shares: Aura of Protection, a Ring of Protection', () => {
    expect(deathSaveBonus(sheet({ abilities, saves: saves(4) }))).toBe(4)
  })

  it('leaves out a bonus that reaches one save only', () => {
    expect(deathSaveBonus(sheet({ abilities, saves: saves(0, { CON: 2 }) }))).toBe(0)
    expect(deathSaveBonus(sheet({ abilities, saves: saves(1, { CON: 2 }) }))).toBe(1)
  })

  it('carries a penalty on every save as well', () => {
    expect(deathSaveBonus(sheet({ abilities, saves: saves(-1) }))).toBe(-1)
  })

  it('is 0 for a sheet without all six saves or their modifiers', () => {
    expect(deathSaveBonus(sheet({ abilities, saves: saves(4).slice(0, 5) }))).toBe(0)
    expect(deathSaveBonus(sheet({ abilities: abilities.slice(1), saves: saves(4) }))).toBe(0)
    expect(deathSaveBonus(null)).toBe(0)
  })
})
