import { describe, expect, it } from 'vitest'

import { risingDc, risingSaveOf } from './risingSave'
import type { Sheet } from './sheet/sheet'
import { classesOfSheet, shortRestPlan } from './spells/slots'
import { emptyVitals, longRest, refundUse, shortRest, spendUse } from './vitals'

// Relentless Rage (MYDND-406), read off the Barbarian level a sheet states.
const barbarian = (level: number, over: Partial<Sheet> = {}): Sheet =>
  ({ hit_dice: [{ label: 'Barbarian', formula: `${level}d12` }], ...over }) as Sheet
const of = (sheet: Sheet) => risingSaveOf(sheet, classesOfSheet(sheet))

describe('risingSaveOf', () => {
  it('is a Constitution save from Barbarian 11, on a sheet that knows nothing of it', () => {
    expect(of(barbarian(10))).toBeNull()
    expect(of(barbarian(11))).toMatchObject({ key: 'relentless_rage', ability: 'CON', dc: 10, step: 5 })
    expect(risingSaveOf(null, [])).toBeNull()
  })

  it('counts the Barbarian levels alone', () => {
    const sheet = barbarian(10, {
      hit_dice: [{ label: 'Barbarian', formula: '10d12' }, { label: 'Fighter', formula: '10d10' }],
    })
    expect(of(sheet)).toBeNull()
  })

  it('leaves a sheet that lists it as a resource with that one row', () => {
    const resource = { key: 'relentless_rage', name: 'Relentless Rage', uses: 1, resets: 'short_rest' as const }
    expect(of(barbarian(11, { class_resources: [resource] }))).toBeNull()
  })
})

describe('its DC', () => {
  const sheet = barbarian(11)
  const save = of(sheet)!
  const used = (n: number) =>
    Array.from({ length: n }).reduce<ReturnType<typeof emptyVitals>>(
      v => spendUse(v, save.key, Number.MAX_SAFE_INTEGER),
      emptyVitals(),
    )
  const dc = (v: ReturnType<typeof emptyVitals>) => risingDc(save, v.featureUsesUsed[save.key] ?? 0)

  it('goes up by 5 a use and back down on an undo', () => {
    expect([0, 1, 2, 3].map(n => dc(used(n)))).toEqual([10, 15, 20, 25])
    expect(dc(refundUse(used(2), save.key))).toBe(15)
  })

  it('is 10 again after either rest', () => {
    expect(dc(shortRest(used(3), shortRestPlan(sheet)))).toBe(10)
    expect(dc(longRest(used(3)))).toBe(10)
  })
})
