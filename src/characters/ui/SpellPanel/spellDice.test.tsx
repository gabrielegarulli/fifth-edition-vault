import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { RollProvider } from '../../../dice/ui/RollContext'
import { ObsidianProvider } from '../../../platform/obsidian/ObsidianContext'
import type { SpellRow } from '../../../compendium'
import { castFor, SpellDice } from './spellLine'

const APP = {
  plugins: { plugins: {} },
  workspace: { on: () => ({}), offref: () => {}, getLeavesOfType: () => [] },
  vault: { on: () => ({}), offref: () => {} },
  metadataCache: { on: () => ({}), offref: () => {} },
} as unknown as ObsidianApp

/** A spell row's dice, to roll without casting (MYDND-441). */
describe('SpellDice', () => {
  const show = (roll: Parameters<typeof SpellDice>[0]['roll']): string[] => {
    render(
      <ObsidianProvider app={APP}>
        <RollProvider>
          <SpellDice name="Flame Strike" roll={roll} character={{ name: 'Ilse' }} />
        </RollProvider>
      </ObsidianProvider>,
    )
    return screen.getAllByRole('button').map(b => b.textContent ?? '')
  }

  it('is a roll for each kind of damage, each with a name of its own', () => {
    const extra = { formula: '4d6', type: 'radiant', types: ['radiant'] }
    expect(show({ kind: 'damage', formula: '5d6', damageType: 'fire', extra })).toEqual(['5d6', '4d6'])
    const names = screen.getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.title)
    expect(names[0]).toContain('Flame Strike damage')
    expect(names[1]).toContain('Flame Strike extra damage')
  })

  it('takes a feature that raises one type to the kind of that type, on the row and on Cast', () => {
    const row = {
      id: 'flame-strike',
      level: 5,
      school: 'Evocation',
      damageTypes: ['fire', 'radiant'],
      damageDice: '5d6',
      extraDamageDice: '5d6',
      extraDamageTypes: ['radiant'],
      classes: ['Cleric'],
      cantripDice: [],
    } as unknown as SpellRow
    const props = {
      sheet: { name: 'Ilse', level: 9, spell_slots: { 5: 1 }, spell_riders: [{ name: 'Rider', kind: 'damage', bonus: 4, damage_types: ['radiant'] }] },
      vitals: { spellSlotsUsed: {} },
      busy: false,
      actions: { cast: () => {} },
      notePath: 'characters/Ilse.md',
    } as unknown as Parameters<typeof castFor>[0]
    const { cast, dice } = castFor(props, 'Flame Strike', row, 5)
    render(
      <ObsidianProvider app={APP}>
        <RollProvider>
          {cast}
          {dice}
        </RollProvider>
      </ObsidianProvider>,
    )
    expect(screen.getByRole('button', { name: 'Cast Flame Strike' }).title).toContain('5d6 + 5d6+4')
    expect(screen.getByText('5d6+4')).toBeTruthy()
  })

  it('is one roll for one kind', () => {
    expect(show({ kind: 'damage', formula: '8d6', damageType: 'fire' })).toEqual(['8d6'])
  })
})
