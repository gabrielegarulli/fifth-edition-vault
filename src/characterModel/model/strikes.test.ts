// A volley's strikes on a character, and the defences it meets them with (MYDND-412).

import { describe, expect, it } from 'vitest'

import type { ResolvedEffect } from '../../compendium'
import type { Sheet } from './sheet/sheet'
import { characterDefences, damageReductions, featNamesOf, NO_DEFENCES, strikeVitals, type Strike } from './strikes'
import { EMPTY_VITALS, type Vitals } from './vitals'

const MAX = 40

const fresh = (over: Partial<Vitals> = {}): Vitals => ({
  ...EMPTY_VITALS,
  present: true,
  hitDiceSpent: {},
  deathSaves: { successes: 0, failures: 0 },
  activeEffects: [],
  feats: [],
  effects: [],
  defenses: [],
  conditions: [],
  ...over,
})

const asSheet = (over: Record<string, unknown>): Sheet => ({ hp: { max: MAX }, ...over }) as unknown as Sheet

const hit = (amount: number, type: string | null = 'fire', critical = false): Strike => ({
  parts: [{ amount, type }],
  critical,
})

/** Rage's shape, as a Vault character's bake carries it in `feature_effects`. */
const RAGE_BLUDGEONING = {
  type: 'resistance',
  value: 'bludgeoning',
  activation: 'activated',
  source: 'Rage',
  sourceKind: 'class',
  sourceFeatureId: 'rage',
}

describe("a character's damage defences, as its Defences tab shows them", () => {
  it('has none on a bare sheet', () => {
    expect(characterDefences(asSheet({}), fresh())).toEqual({ immune: [], resistant: [], vulnerable: [] })
  })

  it("reads the sheet's own defences and the worn items', lower-cased", () => {
    const sheet = asSheet({
      defenses: [{ type: 'resistance', value: 'Fire', source: 'Tiefling' }],
      worn_defenses: [{ type: 'immunity', value: 'poison', source: 'Periapt of Proof against Poison' }],
    })
    expect(characterDefences(sheet, fresh())).toEqual({ immune: ['poison'], resistant: ['fire'], vulnerable: [] })
  })

  it('reads the ones a player set by hand in the vitals fence', () => {
    const vitals = fresh({ defenses: [{ type: 'vulnerability', value: 'radiant' }] })
    expect(characterDefences(asSheet({}), vitals).vulnerable).toEqual(['radiant'])
  })

  it('keeps the highest tier: resistance and immunity to fire is immunity to fire', () => {
    const sheet = asSheet({ defenses: [{ type: 'resistance', value: 'fire' }] })
    const vitals = fresh({ defenses: [{ type: 'immunity', value: 'fire' }] })
    expect(characterDefences(sheet, vitals)).toEqual({ immune: ['fire'], resistant: [], vulnerable: [] })
  })

  it('keeps a vulnerability beside a resistance, since the damage meets both (MYDND-403)', () => {
    const sheet = asSheet({ defenses: [{ type: 'resistance', value: 'fire' }, { type: 'vulnerability', value: 'Fire' }] })
    const vitals = fresh({ defenses: [{ type: 'vulnerability', value: 'fire' }] })
    const defences = characterDefences(sheet, vitals)
    expect(defences).toEqual({ immune: [], resistant: ['fire'], vulnerable: ['fire'] })
    const { parts } = strikeVitals(vitals, MAX, [hit(15)], defences)
    expect(parts).toEqual([{ dealt: 14, defence: 'resistant and vulnerable' }])
  })

  it('drops a vulnerability beside an immunity', () => {
    const sheet = asSheet({ defenses: [{ type: 'immunity', value: 'fire' }, { type: 'vulnerability', value: 'fire' }] })
    expect(characterDefences(sheet, fresh())).toEqual({ immune: ['fire'], resistant: [], vulnerable: [] })
  })

  it("counts Rage's resistance only while it is switched on", () => {
    const sheet = asSheet({ feature_effects: [RAGE_BLUDGEONING] })
    expect(characterDefences(sheet, fresh()).resistant).toEqual([])
    expect(characterDefences(sheet, fresh({ activeEffects: ['rage'] })).resistant).toEqual(['bludgeoning'])
  })

  it("counts a feat's resistance, resolved from the catalog by the caller", () => {
    const feat: ResolvedEffect = {
      type: 'resistance',
      value: 'cold',
      source: 'Infernal Constitution',
      sourceKind: 'feat',
      sourceFeatureId: 'infernal-constitution',
      benefitKey: null,
      benefitName: null,
    }
    expect(characterDefences(asSheet({}), fresh(), [feat]).resistant).toEqual(['cold'])
  })

  it('counts a declared effect, as the sheet does', () => {
    const vitals = fresh({ effects: [{ type: 'resistance', value: 'acid', source: 'Potion of Acid Resistance' }] })
    expect(characterDefences(asSheet({}), vitals).resistant).toEqual(['acid'])
  })
})

describe('strikes on a character, in one transform', () => {
  const none = { immune: [], resistant: [], vulnerable: [] }

  it('takes each strike off the hit points and reports every part', () => {
    const out = strikeVitals(fresh(), MAX, [hit(6), hit(7, 'force')], none)
    expect(out.vitals.damage).toBe(13)
    expect(out.parts).toEqual([
      { dealt: 6, defence: null },
      { dealt: 7, defence: null },
    ])
  })

  it("meets each part with the character's defences on its own", () => {
    const flameTongue: Strike = {
      parts: [
        { amount: 9, type: 'slashing' },
        { amount: 7, type: 'fire' },
      ],
      critical: false,
    }
    const out = strikeVitals(fresh(), MAX, [flameTongue], { immune: [], resistant: ['fire'], vulnerable: [] })
    expect(out.parts).toEqual([
      { dealt: 9, defence: null },
      { dealt: 3, defence: 'resistant' },
    ])
    expect(out.vitals.damage).toBe(12)
  })

  it('is one damage instance per strike: three beams at 0 are three failures', () => {
    const down = fresh({ damage: MAX })
    const out = strikeVitals(down, MAX, [hit(3), hit(3), hit(3)], none)
    expect(out.vitals.deathSaves.failures).toBe(3)
  })

  it('makes a critical strike at 0 two failures', () => {
    const down = fresh({ damage: MAX })
    expect(strikeVitals(down, MAX, [hit(3, 'fire', true)], none).vitals.deathSaves.failures).toBe(2)
  })

  it('kills outright where one strike is the maximum or more past 0', () => {
    const out = strikeVitals(fresh({ damage: MAX - 5 }), MAX, [hit(45)], none)
    expect(out.vitals.instantDeath).toBe(true)
  })

  it('adds no failure for a strike the character is immune to', () => {
    const down = fresh({ damage: MAX })
    const out = strikeVitals(down, MAX, [hit(9, 'fire')], { immune: ['fire'], resistant: [], vulnerable: [] })
    expect(out.parts).toEqual([{ dealt: 0, defence: 'immune' }])
    expect(out.vitals.deathSaves.failures).toBe(0)
    expect(out.vitals).toBe(down)
  })
})

// MYDND-438: Heavy Armor Master, as the feat's note carries it.
describe('a damage reduction', () => {
  const MASTER = {
    type: 'damage_reduction',
    amount: { kind: 'proficiency_bonus' },
    damageTypes: ['bludgeoning', 'piercing', 'slashing'],
    from: 'attack',
    requires: 'heavy_armor',
    source: 'Heavy Armor Master',
    sourceKind: 'feat',
    sourceFeatureId: 'heavy-armor-master',
  } as unknown as ResolvedEffect
  const heavy = asSheet({ proficiency_bonus: 3, worn_armor: 'heavy' })
  const attack = (...parts: [number, string][]): Strike => ({
    parts: parts.map(([amount, type]) => ({ amount, type })),
    critical: false,
    attack: true,
  })
  const strike = (one: Strike, defences = NO_DEFENCES, sheet = heavy) =>
    strikeVitals(fresh(), MAX, [one], defences, damageReductions(sheet, [MASTER], [])).parts

  it('takes the Proficiency Bonus off an attack, before Resistance halves it', () => {
    expect(strike(attack([10, 'slashing']))).toEqual([{ dealt: 7, defence: null, reduced: 3 }])
    // 10 less 3 is 7, halved to 3; halving first would leave 5 less 3, 2.
    expect(strike(attack([10, 'slashing']), { ...NO_DEFENCES, resistant: ['slashing'] })).toEqual([
      { dealt: 3, defence: 'resistant', reduced: 3 },
    ])
  })

  it('comes off the hit once, across its parts, and leaves another type alone', () => {
    expect(strike(attack([7, 'fire'], [2, 'bludgeoning'], [6, 'piercing']))).toEqual([
      { dealt: 7, defence: null },
      { dealt: 0, defence: null, reduced: 2 },
      { dealt: 5, defence: null, reduced: 1 },
    ])
  })

  it('is not spent on a part the character is immune to', () => {
    expect(strike(attack([5, 'bludgeoning'], [6, 'piercing']), { ...NO_DEFENCES, immune: ['bludgeoning'] })).toEqual([
      { dealt: 0, defence: 'immune' },
      { dealt: 3, defence: null, reduced: 3 },
    ])
  })

  it('comes off every attack of a volley, and never off an area', () => {
    const area: Strike = { parts: [{ amount: 10, type: 'bludgeoning' }], critical: false }
    const out = strikeVitals(fresh(), MAX, [attack([10, 'slashing']), attack([10, 'slashing']), area], NO_DEFENCES, damageReductions(heavy, [MASTER], []))
    expect(out.parts.map(p => p.dealt)).toEqual([7, 7, 10])
    expect(out.vitals.damage).toBe(24)
  })

  it('needs Heavy armor, and is still listed without it', () => {
    for (const worn_armor of ['medium', null, undefined]) {
      const sheet = asSheet({ proficiency_bonus: 3, worn_armor })
      expect(damageReductions(sheet, [MASTER], [])).toMatchObject([{ amount: 3, applies: false, source: 'Heavy Armor Master' }])
      expect(strike(attack([10, 'slashing']), NO_DEFENCES, sheet)).toEqual([{ dealt: 10, defence: null }])
    }
  })

  it('leaves out what it cannot read, rather than guess', () => {
    const of = (over: Record<string, unknown>) => damageReductions(heavy, [{ ...MASTER, ...over } as ResolvedEffect], [])
    expect(of({})).toHaveLength(1)
    expect(of({ amount: undefined })).toEqual([])
    expect(of({ amount: { kind: 'somebody_elses' } })).toEqual([])
    expect(of({ from: 'spell' })).toEqual([])
    expect(of({ requires: 'shield' })).toEqual([])
    expect(of({ trigger: 'when the moon is full' })).toEqual([])
    expect(of({ activation: 'activated' })).toEqual([])
  })
})

describe('the feats a character has', () => {
  it("joins the fence's and the sheet's, the fence's first, once each", () => {
    expect(featNamesOf(['Tough', 'Alert'], ['Alert', ' Lucky ', '', null])).toEqual(['Tough', 'Alert', 'Lucky'])
  })

  it('reads no list from a sheet that has none', () => {
    expect(featNamesOf(['Tough'], undefined)).toEqual(['Tough'])
  })
})
