import { describe, expect, it } from 'vitest'

import type { VaultCharacterJson } from './fence'
import { ChoicesMovedOnError, mergeChoices, sameChoices } from './merge'

/** A form saved over a note that moved on since the form read it (MYDND-506). */

const base: VaultCharacterJson = {
  name: 'Brakka',
  classes: [{ id: 'fighter', name: 'Fighter', level: 3 }],
  scene_effects: { 'spell:Fire Bolt': { look: 'fire' } },
  characterDetails: { eyes: 'grey', hair: '' },
}
const levelled = { ...base, classes: [{ id: 'fighter', name: 'Fighter', level: 4 }] }

describe('mergeChoices', () => {
  it('keeps what the note gained beside what the form changed', () => {
    const note = { ...base, known_forms: [{ id: 'wolf' }] }
    expect(mergeChoices(base, levelled, note)).toEqual({ ...levelled, known_forms: [{ id: 'wolf' }] })
  })

  it('keeps what the note lost, and what the form took away', () => {
    const without: VaultCharacterJson = { name: base.name, classes: base.classes, characterDetails: base.characterDetails }
    expect(mergeChoices(base, levelled, without)).not.toHaveProperty('scene_effects')
    expect(mergeChoices(base, without, { ...base, name: 'Brakka II' })).toEqual({ ...without, name: 'Brakka II' })
  })

  it('merges two looks, and two details, entry by entry', () => {
    const form = { ...base, scene_effects: { ...(base.scene_effects as object), 'spell:Light': { look: 'gold' } }, characterDetails: { eyes: 'blue', hair: '' } }
    const note = { ...base, scene_effects: { 'spell:Fire Bolt': { look: 'frost' } }, characterDetails: { eyes: 'grey', hair: 'red' } }
    expect(mergeChoices(base, form, note)).toMatchObject({
      scene_effects: { 'spell:Fire Bolt': { look: 'frost' }, 'spell:Light': { look: 'gold' } },
      characterDetails: { eyes: 'blue', hair: 'red' },
    })
  })

  it('refuses a choice both changed, and names it', () => {
    const note = { ...base, classes: [{ id: 'fighter', name: 'Fighter', level: 3 }, { id: 'rogue', name: 'Rogue', level: 1 }] }
    expect(() => mergeChoices(base, levelled, note)).toThrow(ChoicesMovedOnError)
    expect(() => mergeChoices(base, levelled, note)).toThrow(/\(classes\).*Nothing was saved/)
  })

  it('takes the same change made on both sides', () => {
    expect(mergeChoices(base, levelled, { ...levelled })).toEqual(levelled)
  })

  it('does not count a blank as a change', () => {
    const form = { ...levelled, feats: [], portrait: '', originFeat: null }
    const note = { ...base, feats: [{ id: 'alert', name: 'Alert' }] }
    expect(mergeChoices(base, form, note).feats).toEqual([{ id: 'alert', name: 'Alert' }])
  })
})

describe('sameChoices', () => {
  it('ignores the order of keys and the baked ones, and sees the details', () => {
    expect(sameChoices({ ...base }, { characterDetails: base.characterDetails, resolvedEffects: [1], ...base })).toBe(true)
    expect(sameChoices(base, { ...base, characterDetails: { eyes: 'blue' } })).toBe(false)
  })
})
