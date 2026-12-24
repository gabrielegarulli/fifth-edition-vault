import { useEffect, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { SpellRow } from '../../compendium'
import type { BuilderDraft, Caster } from '../../choices'
import { blankDraft } from '../../choices/model/draft'
import { SpellsStep } from './SpellsStep'

vi.mock('../../choices/host', async original => ({
  ...(await original<typeof import('../../choices/host')>()),
  SpellPreview: () => null,
}))

// MYDND-401: a Wizard / Cleric fills two lists and two caps.

const spell = (name: string, classes: string[]): SpellRow =>
  ({ id: name.toLowerCase().replace(/\s+/g, '-'), name, source: 'XPHB', level: 1, school: 'Evocation', ritual: false, classes }) as unknown as SpellRow

const SPELLS = [spell('Shield', ['Wizard']), spell('Bless', ['Cleric']), spell('Detect Magic', ['Cleric', 'Wizard'])]

const caster = (index: number, classId: string, name: string, book: boolean): Caster => ({
  index,
  classId,
  name,
  list: name,
  extraLists: [],
  expanded: { names: [], filters: [] },
  caps: { cantripCap: 0, spellsCap: 1, isSpellbook: book, spellbookCap: book ? 2 : null },
  maxRank: 1,
})
const CASTERS = [caster(0, 'wizard', 'Wizard', true), caster(1, 'cleric', 'Cleric', false)]

let latest: BuilderDraft
function Harness({ start, casters }: { start: BuilderDraft; casters: Caster[] }) {
  const [draft, setDraft] = useState(start)
  useEffect(() => {
    latest = draft
  }, [draft])
  return (
    <SpellsStep draft={draft} setDraft={setDraft} casters={casters} spellsFor={l => SPELLS.filter(s => s.classes.includes(l))} spells={SPELLS} />
  )
}
const withSpells = (spells: BuilderDraft['spells']): BuilderDraft => ({ ...blankDraft(), spells })
const open = (spells: BuilderDraft['spells'] = { cantrips: [], known: [] }, casters = CASTERS) =>
  render(<Harness start={withSpells(spells)} casters={casters} />)
const check = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const old = (id: string, name: string) => ({ id, name, source: 'XPHB', level: 1 })

describe('SpellsStep with two casting classes', () => {
  it('fills each class’s cap with its own picks', () => {
    open()
    fireEvent.click(check('Shield'))
    fireEvent.click(check('Detect Magic'))
    fireEvent.click(screen.getByRole('button', { name: 'Cleric' }))
    // The Wizard's two leave the Cleric's one open, and its Detect Magic unpicked.
    expect(check('Detect Magic').checked).toBe(false)
    fireEvent.click(check('Detect Magic'))
    expect(latest.spells.known.map(s => [s.id, s.class])).toEqual([
      ['shield', 'wizard'],
      ['detect-magic', 'wizard'],
      ['detect-magic', 'cleric'],
    ])
    expect(screen.getByText(/All picked\./)).toBeTruthy()
    // At its cap of one, a second is refused.
    fireEvent.click(check('Bless'))
    expect(latest.spells.known).toHaveLength(3)
  })

  it('drops one class’s copy and leaves the other’s, prepared as it was', () => {
    open({
      cantrips: [],
      known: [{ ...old('detect-magic', 'Detect Magic'), class: 'wizard' }, { ...old('detect-magic', 'Detect Magic'), class: 'cleric' }],
      prepared: ['detect-magic'],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cleric' }))
    fireEvent.click(check('Detect Magic'))
    expect(latest.spells.known.map(s => s.class)).toEqual(['wizard'])
    expect(latest.spells.prepared).toEqual(['detect-magic'])
  })

  it('shares out picks that name no class, and stores it on the next change only', () => {
    const start = { cantrips: [], known: [old('bless', 'Bless'), old('shield', 'Shield')] }
    open(start)
    expect(check('Shield').checked).toBe(true)
    expect(latest.spells).toBe(start)
    fireEvent.click(check('Detect Magic'))
    expect(latest.spells.known.map(s => [s.id, s.class])).toEqual([
      ['bless', 'cleric'],
      ['shield', 'wizard'],
      ['detect-magic', 'wizard'],
    ])
  })

  it('names the class for a single caster too, for the day it takes a second', () => {
    open(undefined, [CASTERS[1]])
    fireEvent.click(check('Bless'))
    expect(latest.spells.known).toEqual([{ id: 'bless', name: 'Bless', source: 'XPHB', level: 1, class: 'cleric' }])
  })
})
