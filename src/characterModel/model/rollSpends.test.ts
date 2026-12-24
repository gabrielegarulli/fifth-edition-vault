import { describe, expect, it } from 'vitest'

import { payFor, spendableRerolls } from './rollSpends'
import { restRecovery } from './restRecovery'
import type { Sheet } from './sheet/sheet'
import { shortRestPlan } from './spells/slots'
import { featureEffects } from './vaultCharacter/project'
import { emptyVitals, longRest, shortRest } from './vitals'

/** What a character pays for a reroll, and what its features give back at a rest (MYDND-405). */

const sheet = (over: Partial<Sheet>): Sheet => ({ hit_dice: [], ...over }) as unknown as Sheet

const FIGHTER = sheet({
  hit_dice: [{ label: 'Wizard', formula: '2d6' }, { label: 'Fighter', formula: '13d10' }],
  class_resources: [{ key: 'indomitable', name: 'Indomitable', uses: 2, resets: 'long_rest' }],
})

describe('spendableRerolls', () => {
  it('offers Indomitable with the Fighter level alone, while a use is left', () => {
    const [offer] = spendableRerolls(FIGHTER, emptyVitals())
    expect(offer).toMatchObject({ source: 'Indomitable', scope: 'save', bonus: 13, spends: { kind: 'use', key: 'indomitable', max: 2 } })
    const once = payFor(emptyVitals(), { kind: 'use', key: 'indomitable', max: 2 })
    expect(spendableRerolls(FIGHTER, once)).toHaveLength(1)
    const spent = payFor(once, { kind: 'use', key: 'indomitable', max: 2 })
    expect(spendableRerolls(FIGHTER, spent)).toEqual([])
  })

  it('offers Heroic Inspiration only while it is held, after Indomitable', () => {
    const held = { ...emptyVitals(), heroicInspiration: true }
    expect(spendableRerolls(FIGHTER, held).map(e => e.source)).toEqual(['Indomitable', 'Heroic Inspiration'])
    expect(spendableRerolls(null, held).map(e => e.source)).toEqual(['Heroic Inspiration'])
    expect(payFor(held, { kind: 'inspiration' }).heroicInspiration).toBe(false)
  })

  it('offers nothing to a character with neither', () => {
    expect(spendableRerolls(sheet({}), emptyVitals())).toEqual([])
  })
})

describe('restRecovery', () => {
  const RESOURCEFUL = { type: 'rest_recovery', rest: 'long_rest', recovers: 'heroic_inspiration' }
  const TIRELESS = { type: 'rest_recovery', rest: 'short_rest', recovers: 'exhaustion', amount: 1 }
  const both = sheet({ feature_effects: [RESOURCEFUL, TIRELESS] })

  it('grants Heroic Inspiration on a long rest only', () => {
    expect(longRest(emptyVitals(), restRecovery(both, 'long_rest')).heroicInspiration).toBe(true)
    expect(shortRest(emptyVitals(), shortRestPlan(both)).heroicInspiration).toBe(false)
    expect(longRest(emptyVitals()).heroicInspiration).toBe(false)
  })

  it('takes one Exhaustion level off on a short rest, never below 0', () => {
    expect(shortRest({ ...emptyVitals(), exhaustion: 3 }, shortRestPlan(both)).exhaustion).toBe(2)
    expect(shortRest(emptyVitals(), shortRestPlan(both)).exhaustion).toBe(0)
    expect(shortRest({ ...emptyVitals(), exhaustion: 3 }, shortRestPlan(sheet({}))).exhaustion).toBe(3)
  })

  it('leaves a long rest its own one level, without Tireless twice', () => {
    expect(longRest({ ...emptyVitals(), exhaustion: 3 }, restRecovery(both, 'long_rest')).exhaustion).toBe(2)
  })

  it('refuses an activated one, and reads nothing it does not know', () => {
    const odd = sheet({ feature_effects: [{ ...RESOURCEFUL, activation: 'activated' }, { ...RESOURCEFUL, recovers: 'spell_slots' }] })
    expect(restRecovery(odd, 'long_rest')).toEqual({})
  })

  it('reaches the sheet through the projection', () => {
    const baked = { ...TIRELESS, sourceKind: 'class_feature' }
    expect(featureEffects([baked])).toEqual([baked])
  })
})
