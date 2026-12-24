import { describe, expect, it } from 'vitest'

import { makeCombatant } from '@vault/derive/combatant.js'

import { emptyVitals, type RosterEntry, type Sheet, type Vitals } from '../../characterModel'
import type { Combatant } from '../store/encounter'
import { monsterConSaveMod, resolveCombatantStatus, setPcVitalsHp } from './encounterStatus'

const sheet: Sheet = {
  version: 1,
  name: 'Gibbs',
  ddb_id: 'local:gibbs',
  avatar: null,
  race: null,
  classes: 'Rogue 5',
  subclasses: [],
  level: 5,
  proficiency_bonus: 3,
  ac: 17,
  hp: { current: 33, max: 40, temp: 0 },
  speed: 30,
  initiative: 4,
  hit_dice: [{ label: 'Rogue', formula: '5d8' }],
  abilities: [],
  saves: [
    { label: 'STR', total: 0, proficient: false },
    { label: 'CON', total: 4, proficient: true },
  ],
  skills: [],
  passives: { perception: 17, insight: 12, investigation: 12 },
  spellcasting: null,
  attacks: [],
  feature_dice: [],
  spells: [],
}

const entry: RosterEntry = {
  path: 'characters/Gibbs.md',
  name: 'Gibbs',
  ddbId: 'local:gibbs',
  ddbSource: null,
  synced: null,
  sheet,
  error: null,
}

describe('resolveCombatantStatus', () => {
  it('gives no hit points for a PC whose note could not be read, whatever the encounter copied (MYDND-459)', () => {
    const pc = makeCombatant({ id: 'pc1', name: 'Gibbs', kind: 'pc', characterId: 'characters/Gibbs.md', hp: 40, maxHp: 40, ac: 17 }) as Combatant
    const res = resolveCombatantStatus(pc, entry, null, 'EBUSY')
    expect(res).toMatchObject({ hp: 0, maxHp: 0, down: false, dead: false, synced: false, unread: 'EBUSY' })
    expect(resolveCombatantStatus(pc, entry, null).unread).toBeNull()
  })

  it('uses live vault-vitals for a PC when entry and vitals are available', () => {
    const pc = makeCombatant({
      id: 'pc1',
      name: 'Gibbs',
      kind: 'pc',
      characterId: entry.path,
      hp: 40,
      maxHp: 40,
      ac: 15,
    }) as Combatant
    const vitals: Vitals = {
      ...emptyVitals(),
      present: true,
      damage: 12,
      temp: 6,
      conditions: ['poisoned'],
      concentration: 'Hunter\'s Mark',
    }
    const status = resolveCombatantStatus(pc, entry, vitals)
    expect(status).toMatchObject({
      hp: 28,
      maxHp: 40,
      tempHp: 6,
      ac: 17,
      conditions: ['poisoned'],
      concentration: 'Hunter\'s Mark',
      down: false,
      synced: true,
      conSaveMod: 4,
    })
  })

  it('respects ADR 0006 handover when vault-vitals fence is absent (present: false)', () => {
    const pc = makeCombatant({
      id: 'pc1',
      name: 'Gibbs',
      kind: 'pc',
      characterId: entry.path,
      hp: 0,
      maxHp: 40,
    }) as Combatant
    const status = resolveCombatantStatus(pc, entry, emptyVitals())
    expect(status).toMatchObject({ hp: 33, maxHp: 40, down: false, synced: true })
  })

  it('falls back to encounter fields while vitals are still loading or for non-PCs', () => {
    const pc = makeCombatant({
      id: 'pc1',
      name: 'Gibbs',
      kind: 'pc',
      characterId: entry.path,
      hp: 15,
      maxHp: 40,
      ac: 16,
    }) as Combatant
    expect(resolveCombatantStatus(pc, entry, null)).toMatchObject({
      hp: 15,
      maxHp: 40,
      ac: 16,
      synced: false,
    })

    const monster = makeCombatant({
      id: 'm1',
      name: 'Aboleth',
      kind: 'monster',
      hp: 100,
      maxHp: 150,
      ac: 17,
      conditions: ['prone'],
      concentration: 'Phantasmal Force',
    }) as Combatant
    expect(resolveCombatantStatus(monster, null, null)).toMatchObject({
      hp: 100,
      maxHp: 150,
      ac: 17,
      conditions: ['prone'],
      concentration: 'Phantasmal Force',
      synced: false,
      conSaveMod: null,
    })
  })
})

describe('setPcVitalsHp', () => {
  it('adjusts damage to land on targetHp without touching temp HP, and drops concentration at 0', () => {
    const v: Vitals = {
      ...emptyVitals(),
      present: true,
      damage: 7,
      temp: 5,
      concentration: 'Bless',
    }
    expect(setPcVitalsHp(v, 40, 28)).toMatchObject({ damage: 12, temp: 5, concentration: 'Bless' })
    expect(setPcVitalsHp(v, 40, 999)).toMatchObject({ damage: 0, temp: 5, concentration: 'Bless' })
    expect(setPcVitalsHp(v, 40, 0)).toMatchObject({ damage: 40, temp: 5, concentration: null })
    expect(setPcVitalsHp(v, null, 10)).toBe(v)
  })
})

describe('monsterConSaveMod', () => {
  it('prefers explicit Constitution save override over ability modifier', () => {
    expect(monsterConSaveMod({ stats: [21, 9, 15, 18, 15, 18], saves: [{ constitution: 6 }, { intelligence: 8 }] })).toBe(6)
    expect(monsterConSaveMod({ stats: [10, 10, 14, 10, 10, 10], saves: [{ con: 5 }] })).toBe(5)
  })

  it('falls back to abilityMod(CON) when no save override is listed', () => {
    expect(monsterConSaveMod({ stats: [19, 8, 16, 5, 7, 7] })).toBe(3)
    expect(monsterConSaveMod({ stats: [8, 14, 8, 10, 8, 8] })).toBe(-1)
  })

  it('returns null when neither save nor 6-stat array is present', () => {
    expect(monsterConSaveMod(null)).toBeNull()
    expect(monsterConSaveMod({ stats: [10, 10] })).toBeNull()
  })
})
