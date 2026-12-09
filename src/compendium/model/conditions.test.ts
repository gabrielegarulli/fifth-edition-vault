import { describe, expect, it } from 'vitest'

import { conditionsByName } from './conditions'

/**
 * Which note a condition's name means (MYDND-321). The sheet's chips and the
 * GM party page's open `/conditions` on the row this answers, so it is the
 * one place a pill and the page it opens could disagree.
 */
describe('conditionsByName', () => {
  const row = (id: string, name: string, edition: string | null) => ({ id, name, edition })

  it('answers the 2024 note when a vault has both, whichever the catalog listed first', () => {
    const rows = [row('prone-phb', 'Prone', '5.0e'), row('prone', 'Prone', '5.5e')]
    expect(conditionsByName(rows).get('prone')?.id).toBe('prone')
    expect(conditionsByName([...rows].reverse()).get('prone')?.id).toBe('prone')
  })

  it('reads a homebrew note’s `2024` as the 2024 edition too', () => {
    const rows = [row('dazed-old', 'Dazed', null), row('dazed', 'Dazed', '2024')]
    expect(conditionsByName(rows).get('dazed')?.id).toBe('dazed')
  })

  it('keys by the folded name, so a chip’s spelling finds its note', () => {
    const byName = conditionsByName([row('bleeding', '  Bleeding ', null)])
    expect([...byName.keys()]).toEqual(['bleeding'])
  })

  it('keeps the catalog’s first row where neither is 2024', () => {
    const rows = [row('a', 'Hexed', '5.0e'), row('b', 'Hexed', null)]
    expect(conditionsByName(rows).get('hexed')?.id).toBe('a')
  })
})
