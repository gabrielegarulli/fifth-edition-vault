import { describe, expect, it } from 'vitest'

import type { ResolvedEffect } from '../../compendium'
import { rollEffects } from './rollEffects'
import type { Sheet } from './sheet/sheet'
import { emptyVitals } from './vitals'

const effect = (type: string, source: string) => ({ type, source }) as unknown as ResolvedEffect

describe('rollEffects', () => {
  const sheet = {
    feature_effects: [effect('initiative_advantage', 'Feral Instinct')],
    worn_effects: [effect('ability_check_disadvantage', 'Chain Mail'), effect('resistance', 'Ring of Fire Resistance')],
  } as unknown as Sheet
  const vitals = { ...emptyVitals(), effects: [{ type: 'ability_check_bonus', source: 'Hand-set' }] }

  it('takes the feats, the sheet, the worn items and the declared ones, in that order', () => {
    const all = rollEffects(sheet, vitals, [effect('initiative_bonus', 'Alert')])
    // The ring's resistance is left out: the Defences tab has it already.
    expect(all.map(e => e.source)).toEqual(['Alert', 'Feral Instinct', 'Chain Mail', 'Hand-set'])
  })

  it('is empty for a character with none, or no sheet', () => {
    expect(rollEffects(null, emptyVitals(), [])).toEqual([])
    expect(rollEffects({ feature_effects: 'nonsense' } as unknown as Sheet, emptyVitals(), [])).toEqual([])
  })
})
