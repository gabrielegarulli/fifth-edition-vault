import { describe, expect, it } from 'vitest'

import type { ConditionRow, OptionalFeatureRow } from '../../compendium'
import {
  editionKey,
  OPTIONAL_FEATURE_SHELVES,
  shelveBy,
  shelveConditions,
  shelveOptionalFeatures,
  speciesLine,
  speciesSizeShelf,
  SPECIES_SHELVES,
} from './loreShelves'

describe('speciesSizeShelf', () => {
  // Both orders are in Lore: 27 `Medium or Small`, 21 `Small or Medium` (2026-12-04).
  it('puts a choice of size on one shelf, whichever way round it is written', () => {
    expect(speciesSizeShelf('Medium or Small')).toBe('small-or-medium')
    expect(speciesSizeShelf('Small or Medium')).toBe('small-or-medium')
  })

  it('reads a single size, in any case', () => {
    expect(speciesSizeShelf('Medium')).toBe('medium')
    expect(speciesSizeShelf('small')).toBe('small')
    expect(speciesSizeShelf('Large')).toBe('large')
  })

  it('shelves Tiny and a missing size as Other', () => {
    expect(speciesSizeShelf('Tiny')).toBe('other')
    expect(speciesSizeShelf(null)).toBe('other')
  })

  it('names every shelf it can answer', () => {
    const ids = SPECIES_SHELVES.map(s => s.id)
    for (const size of ['Medium', 'Small', 'Small or Medium', 'Large', null]) expect(ids).toContain(speciesSizeShelf(size))
  })
})

describe('editionKey', () => {
  it('reads the exporter’s spelling and the year', () => {
    expect(editionKey('5.5e')).toBe('2024')
    expect(editionKey('2024')).toBe('2024')
    expect(editionKey('5.0e')).toBe('2014')
    expect(editionKey('2014')).toBe('2014')
    expect(editionKey(null)).toBe('none')
    expect(editionKey('homebrew')).toBe('none')
  })
})

describe('speciesLine', () => {
  it('says size, speed and darkvision, leaving out what the note does not have', () => {
    expect(speciesLine({ size: 'Medium', speed: 30, darkvision: 60 })).toBe('Medium · 30 ft. · Darkvision 60 ft.')
    expect(speciesLine({ size: 'Small', speed: null, darkvision: 0 })).toBe('Small')
    expect(speciesLine({ size: null, speed: null, darkvision: null })).toBe('')
  })
})

describe('shelveBy', () => {
  it('keeps shelf order, sorts each shelf by name, and keeps empty shelves', () => {
    const rows = [{ name: 'b', k: 'x' }, { name: 'a', k: 'x' }, { name: 'c', k: 'z' }]
    const shelves = [
      { id: 'y', label: 'Y', when: '', tone: 'none' as const },
      { id: 'x', label: 'X', when: '', tone: 'none' as const },
    ]
    const out = shelveBy(rows, shelves, r => r.k)
    expect(out.map(s => [s.shelf.id, s.rows.map(r => r.name)])).toEqual([
      ['y', []],
      ['x', ['a', 'b']],
    ])
  })
})

describe('shelveConditions', () => {
  const row = (name: string): ConditionRow => ({ id: name.toLowerCase(), path: `conditions/${name}.md`, name, source: null, edition: '5.5e', tags: [] })

  it('puts the standard fifteen apart from a book’s own', () => {
    const [standard, other] = shelveConditions([row('Prone'), row('Bleeding'), row('Exhaustion'), row('Wet')])
    expect(standard.rows.map(r => r.name)).toEqual(['Exhaustion', 'Prone'])
    expect(other.rows.map(r => r.name)).toEqual(['Bleeding', 'Wet'])
  })

  it('puts a disease on its own shelf, even one named like a standard condition (MYDND-330)', () => {
    const [standard, other, disease] = shelveConditions([row('Prone'), { ...row('Blinded'), kind: 'disease' }, { ...row('Sewer Plague'), kind: 'disease' }])
    expect(standard.rows.map(r => r.name)).toEqual(['Prone'])
    expect(other.rows).toEqual([])
    expect(disease.shelf.label).toBe('Diseases')
    expect(disease.rows.map(r => r.name)).toEqual(['Blinded', 'Sewer Plague'])
  })
})

describe('shelveOptionalFeatures (MYDND-330)', () => {
  const row = (name: string, featureTypes: string[]): OptionalFeatureRow => ({
    id: name.toLowerCase(),
    path: `optional-features/${name}.md`,
    name,
    source: null,
    edition: '5.5e',
    featureTypes,
    kind: null,
    prerequisite: null,
    prerequisiteLevel: null,
    tree: null,
    tier: null,
    modification: false,
    martialLevel: null,
    consumes: null,
    tags: [],
  })

  it('shelves by family: every fighting style together, every maneuver together, a homebrew code on Other', () => {
    const shelves = shelveOptionalFeatures([
      row('Archery', ['FS:F', 'FS:R']),
      row('Blessed Warrior', ['FS:P']),
      row('Ambush', ['MV:B']),
      row('Ride Down', ['MV:C2-UA']),
      row('Agonizing Blast', ['EI']),
      row('Odd Trick', ['ZZ']),
      row('Nameless', []),
    ])
    const on = (id: string) => shelves.find(s => s.shelf.id === id)?.rows.map(r => r.name)
    expect(on('fighting-style')).toEqual(['Archery', 'Blessed Warrior'])
    expect(on('maneuver')).toEqual(['Ambush', 'Ride Down'])
    expect(on('invocation')).toEqual(['Agonizing Blast'])
    expect(on('other')).toEqual(['Nameless', 'Odd Trick'])
    expect(shelves.map(s => s.shelf.id)).toEqual(OPTIONAL_FEATURE_SHELVES.map(s => s.id))
  })
})
