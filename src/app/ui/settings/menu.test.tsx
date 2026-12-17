// Settings › Menu (MYDND-337): the builder, by drag and by its buttons.
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import type { MenuSettings } from '../../../platform/model/menu'
import { DESTINATIONS } from '../../../platform/model/routes'
import { memoryLookHost, type LookHost } from '../../../platform/ui/look'
import { ObsidianProvider } from '../../../platform/obsidian/ObsidianContext'
import { TestProviders } from '../../../test-support/providers.stub.test'
import { SettingsModal } from './SettingsModal'

function fakeApp(): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  return {
    workspace: { ...events, getLeavesOfType: () => [] },
    vault: { ...events, getFileByPath: () => null },
    metadataCache: { ...events },
  } as unknown as ObsidianApp
}

function mount(look: LookHost = memoryLookHost(), children: ReactNode = <SettingsModal section="look:menu" onClose={() => {}} />) {
  render(
    <div className="my-dnd-vault">
      <MemoryRouter>
        <ObsidianProvider app={fakeApp()}>
          <TestProviders look={look}>{children}</TestProviders>
        </ObsidianProvider>
      </MemoryRouter>
    </div>,
  )
  return look
}

/** The default's sections in this edition: the SRD edition has no Workshop, so nothing is left for More. */
const FULL = DESTINATIONS.some(d => d.group === 'workshop')
const DEFAULT = ['Home', 'Library', 'Heroes', 'Table', ...(FULL ? ['Workshop'] : [])]
/** A stored menu of pages both editions have; the rest fall into More pages. */
const SEED: MenuSettings = [
  { id: 'home', name: 'Home', icon: 'home', pages: ['/'] },
  { id: 'library', name: 'Library', icon: 'book-open', pages: ['/spells', '/monsters'] },
  { id: 'heroes', name: 'Heroes', icon: 'users', pages: ['/characters'] },
]

const section = () => screen.getByRole('region', { name: 'Menu' })
const pagesOf = (name: string) => within(screen.getByRole('list', { name: `${name}’s pages` }))
const labels = (name: string) => pagesOf(name).getAllByRole('listitem').map(li => li.textContent)
const names = () => within(section()).getAllByRole('textbox').map(i => (i as HTMLInputElement).value)
const stored = (look: LookHost) => look.get().menu?.map(s => [s.name, s.pages])
const said = () => within(section()).getByRole('status').textContent

describe('the menu builder (MYDND-337)', () => {
  it('is in the Look group, and starts from the default menu', () => {
    mount()
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(within(nav).getByRole('button', { name: 'Menu' }).getAttribute('aria-current')).toBe('true')
    expect(names()).toEqual(DEFAULT)
    expect(within(section()).getByText(/Phone tabs:/).parentElement?.textContent).toContain(`Home · Library · Heroes · Table · ${FULL ? 'More' : 'Settings'}`)
    // Nothing is stored until the user changes something, and then Reset is offered.
    expect(within(section()).getByRole('button', { name: 'Reset the menu' })).toHaveProperty('disabled', true)
  })

  it('adds a section, names it, and moves a page into it with the buttons', () => {
    const look = mount(memoryLookHost({ menu: SEED }))
    expect(names()).toEqual(['Home', 'Library', 'Heroes', 'More pages'])
    fireEvent.click(within(section()).getByRole('button', { name: 'Add a section' }))
    fireEvent.change(within(section()).getByRole('textbox', { name: 'Name of section 4' }), { target: { value: 'Prep' } })
    expect(names()).toEqual(['Home', 'Library', 'Heroes', 'Prep', 'More pages'])

    // Characters is Heroes' only page, and Prep is the section after it.
    fireEvent.click(within(section()).getByRole('button', { name: 'Move Characters to the section after' }))
    expect(labels('Prep')).toEqual(['Characters'])
    expect(said()).toBe('Characters moved to Prep.')
    expect(stored(look)?.find(([n]) => n === 'Prep')).toEqual(['Prep', ['/characters']])

    fireEvent.click(within(section()).getByRole('button', { name: 'Move Bestiary to the section after' }))
    fireEvent.click(within(section()).getByRole('button', { name: 'Move Bestiary to the section after' }))
    expect(labels('Prep')).toEqual(['Characters', 'Bestiary'])
    fireEvent.click(within(section()).getByRole('button', { name: 'Move Bestiary up' }))
    expect(labels('Prep')).toEqual(['Bestiary', 'Characters'])
    // Heroes is empty, and kept in the builder, where pages go next.
    expect(within(section()).getByText(/No pages: drop one here/)).toBeDefined()
  })

  it('moves a page by dragging it onto another, and onto a section', () => {
    const look = mount()
    fireEvent.dragStart(pagesOf('Table').getByText('Log').closest('li')!)
    const feats = pagesOf('Library').getByText('Feats').closest('li')!
    fireEvent.dragOver(feats)
    fireEvent.drop(feats)
    expect(labels('Library').slice(0, 3)).toEqual(['Spells', 'Log', 'Feats'])
    expect(labels('Table')).not.toContain('Log')

    fireEvent.dragStart(pagesOf('Library').getByText('Bestiary').closest('li')!)
    const heroes = screen.getByRole('list', { name: 'Heroes’s pages' }).closest('li')!
    fireEvent.dragOver(heroes)
    fireEvent.drop(heroes)
    expect(labels('Heroes')).toEqual(['Characters', 'Bestiary'])
    expect(stored(look)?.find(([n]) => n === 'Heroes')).toEqual(['Heroes', ['/characters', '/monsters']])
  })

  it('reorders sections by their buttons, changes an icon, and deletes one into the first', () => {
    const look = mount(memoryLookHost({ menu: SEED }))
    fireEvent.click(within(section()).getByRole('button', { name: 'Move section Heroes up' }))
    expect(names()).toEqual(['Home', 'Heroes', 'Library', 'More pages'])
    expect(within(section()).getByRole('button', { name: 'Move section Home up' })).toHaveProperty('disabled', true)

    fireEvent.click(within(section()).getByRole('button', { name: 'Section Heroes’s icon, users. Change it' }))
    expect(look.get().menu?.find(s => s.id === 'heroes')?.icon).toBe('swords')

    fireEvent.click(within(section()).getByRole('button', { name: 'Delete section Library' }))
    expect(names()).not.toContain('Library')
    expect(labels('Home')).toEqual(['Home', 'Spells', 'Bestiary'])
    expect(said()).toBe('Library deleted; its pages are in Home.')
  })

  it('goes back to the default on Reset, and an imported look keeps the menu', () => {
    const look = mount(memoryLookHost({ menu: [{ id: 'all', name: 'All', icon: 'star', pages: ['/'] }] }))
    expect(names()).toEqual(['All', 'More pages'])
    look.replace({ look: look.get().look, pages: {} })
    expect(names()).toEqual(['All', 'More pages'])
    fireEvent.click(within(section()).getByRole('button', { name: 'Reset the menu' }))
    expect(look.get().menu).toBeUndefined()
    expect(names()).toEqual(DEFAULT)
  })
})
