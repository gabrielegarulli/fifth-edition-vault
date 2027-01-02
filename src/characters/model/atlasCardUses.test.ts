import { describe, expect, it } from 'vitest'

import { cardUsesOf } from './atlasCardUses'

/** MYDND-514: which entries may carry uses, read off a template's file. The rests follow Atlas 0.25.0's `restPlan.ts`. */

const FIELDS = [
  { key: 'class_features', type: 'entries', entry: { counters: true } },
  { key: 'spellcasting', type: 'entries', entry: { extras: [] } },
  { key: 'class_resources', type: 'counters', entry: { counters: true } },
]
const counters = (field: string, rows: unknown, does = 'full') => ({ target: { kind: 'counters', field, rows }, does })
const template = (long: unknown[], short: unknown[] = [], choices: unknown[] = []) => ({
  fields: FIELDS,
  recovery: [
    { id: 'short-rest', rules: short, choices },
    { id: 'long-rest', rules: long },
  ],
})
const rests = (file: unknown) => [...(cardUsesOf(file).get('class_features') ?? [])].sort()

describe('cardUsesOf', () => {
  it('names only the lists whose entries draw a counter', () => {
    expect([...cardUsesOf(template([])).keys()]).toEqual(['class_features'])
  })

  it('leaves to the block what version 6\'s Long rest would not give back on the entry', () => {
    const v6 = template(
      [counters('class_resources', 'all'), counters('slots', 'all')],
      [counters('death_save_success', 'all')],
      [{ actions: [{ rules: [counters('class_resources', ['short-rest'])] }] }],
    )
    expect(rests(v6)).toEqual(['long-rest'])
  })

  it('takes a short rest\'s uses once the Long rest names their row too', () => {
    expect(rests(template([counters('class_resources', ['short-rest'])]))).toEqual(['long-rest', 'short-rest'])
  })

  it('goes by the button\'s own rule for the list where there is one', () => {
    expect(rests(template([counters('class_features', 'all')], [counters('class_features', ['short-rest'])]))).toEqual(['', 'long-rest', 'short-rest'])
    // A rule for half of them is not all of them back.
    expect(rests(template([counters('class_features', 'all', 'share')]))).toEqual([])
  })

  it('holds nothing back on a template without rests, whose block gives nothing back either', () => {
    expect(rests({ fields: FIELDS })).toEqual(['', 'long-rest', 'short-rest'])
  })

  it.each([null, 'text', [], {}, { fields: 'none' }, { fields: [null, { key: 3, type: 'entries' }] }])('reads %j as no uses at all', file => {
    expect(cardUsesOf(file).size).toBe(0)
  })
})
