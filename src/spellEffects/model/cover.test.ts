import { describe, expect, it } from 'vitest'

import { COVER_FEATS } from '../../platform'
import { chosenCover, coverBetween, coverChoiceLabel, featIgnoresCover, nextCover, saveBehindCover, spellIgnoresCover, type CoverChoice } from './cover'
import type { RawMapFeature } from './movement'

const box = (x: number, cover: unknown, level?: string): RawMapFeature =>
  ({
    polygon: [{ x, y: -50 }, { x: x + 50, y: -50 }, { x: x + 50, y: 50 }, { x, y: 50 }],
    terrain: { cover },
    ...(level && { level }),
  }) as RawMapFeature

const from = { x: 0, y: 0 }
const to = { x: 300, y: 0 }

describe('cover from the features of the map (MYDND-409)', () => {
  it('is what the line to the target crosses, the most protective of them', () => {
    expect(coverBetween({ from, to, features: { a: box(100, 'half') } })).toBe('half')
    expect(coverBetween({ from, to, features: { a: box(100, 'half'), b: box(200, 'three-quarters') } })).toBe('three-quarters')
    expect(coverBetween({ from, to, features: { b: box(200, 'three-quarters'), a: box(100, 'half') } })).toBe('three-quarters')
  })

  it('counts one the target stands in, and not one the attacker stands in', () => {
    expect(coverBetween({ from, to, features: { a: box(280, 'half') } })).toBe('half')
    expect(coverBetween({ from, to, features: { a: box(-20, 'half') } })).toBeNull()
  })

  it('is none off the line, on another floor, or from a feature that gives none', () => {
    expect(coverBetween({ from, to: { x: 0, y: 300 }, features: { a: box(100, 'half') } })).toBeNull()
    expect(coverBetween({ from, to, features: { a: box(100, 'half', 'attic') }, floor: 'hall', first: 'hall' })).toBeNull()
    expect(coverBetween({ from, to, features: { a: box(100, 'half', 'hall') }, floor: 'hall', first: 'hall' })).toBe('half')
    expect(coverBetween({ from, to, features: { a: box(100, undefined), b: box(100, 'lots') } })).toBeNull()
    expect(coverBetween({ from, to, features: undefined })).toBeNull()
  })

  it('reads a feature it cannot make out as no cover', () => {
    const odd = { a: { terrain: { cover: 'half' } }, b: { polygon: [null, 1, {}], terrain: { cover: 'half' } } }
    expect(coverBetween({ from, to, features: odd as unknown as Record<string, RawMapFeature> })).toBeNull()
  })
})

describe('what cover counts for', () => {
  it('adds to a Dexterity save alone', () => {
    expect(saveBehindCover({ saveMod: 1 }, 'DEX', 'half')).toEqual({ saveMod: 3, cover: 'half' })
    expect(saveBehindCover({ saveMod: 1 }, 'DEX', 'three-quarters').saveMod).toBe(6)
    expect(saveBehindCover({ saveMod: 1 }, 'CON', 'half')).toEqual({ saveMod: 1 })
    expect(saveBehindCover({ saveMod: 1 }, 'DEX', null)).toEqual({ saveMod: 1 })
    expect(saveBehindCover({ saveMod: null }, 'DEX', 'half')).toEqual({ saveMod: null })
  })

  it('goes round the switch and back, saying each', () => {
    let choice: CoverChoice = 'map'
    const said = Array.from({ length: 4 }, () => {
      const label = coverChoiceLabel(choice)
      choice = nextCover(choice)
      return label
    })
    expect(said).toEqual(['as marked on the map', 'none', 'Half Cover (+2)', 'Three-Quarters Cover (+5)'])
    expect(choice).toBe('map')
    expect(chosenCover('map', 'half')).toBe('half')
    expect(chosenCover('none', 'half')).toBeNull()
    expect(chosenCover('three-quarters', null)).toBe('three-quarters')
  })

  it('is ignored by a spell that says so', () => {
    expect(spellIgnoresCover('The target gains no benefit from Half Cover or Three-Quarters Cover for this save.')).toBe(true)
    expect(spellIgnoresCover('The wall provides Three-Quarters Cover.')).toBe(false)
  })

  // The SRD edition has no such feat, so there is nothing to hold there.
  it.each((['spell', 'ranged-weapon'] as const).filter(kind => COVER_FEATS[kind]))('is ignored by the feat for a %s, and for no other attack', kind => {
    const feat = String(COVER_FEATS[kind])
    const other = kind === 'spell' ? 'ranged-weapon' : 'spell'
    expect(featIgnoresCover(['Alert', feat], kind)).toBe(true)
    expect(featIgnoresCover([`${feat} (Wizard)`], kind)).toBe(true)
    expect(featIgnoresCover([feat], other)).toBe(false)
    expect(featIgnoresCover([feat], null)).toBe(false)
    expect(featIgnoresCover(['Alert'], kind)).toBe(false)
  })
})
