// The settings modal's look, the colour gate, the look's scope, a page's sheet
// and the filters it remembers (MYDND-357).
import { useState, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import type { CatalogRow } from '../../../platform/model/catalog'
import { DEFAULT_LOOK, serialiseLook, type LookSettings, type PagesSettings } from '../../../platform/model/look'
import { ColourField } from '../../../platform/ui/ColourField'
import { LookScope, memoryLookHost, type LookHost } from '../../../platform/ui/look'
import { useFacetSet } from '../../../platform/ui/hooks/useFacetSet'
import { PageSheetButton, usePageView } from '../../../catalogs/ui/PageSheet'
import { ObsidianProvider } from '../../../platform/obsidian/ObsidianContext'
import { TestProviders } from '../../../test-support/providers.stub.test'
import { SettingsModal } from './SettingsModal'

afterEach(() => {
  document.body.classList.remove('theme-light')
})

function host(look: Partial<LookSettings> = {}, pages: PagesSettings = {}): LookHost {
  return memoryLookHost({ look: { ...DEFAULT_LOOK, ...look }, pages })
}

/** Enough of `App` for the pages' hooks: no files, no events. */
function fakeApp(): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  return {
    workspace: { ...events, getLeavesOfType: () => [] },
    vault: { ...events, getFileByPath: () => null },
    metadataCache: { ...events },
  } as unknown as ObsidianApp
}

/** The plugin's root, the providers, and the look's scope at `route`. */
function mount(children: ReactNode, look: LookHost, route = '/spells') {
  return render(
    <div className="my-dnd-vault">
      <MemoryRouter>
        <ObsidianProvider app={fakeApp()}>
          <TestProviders look={look}>
            <LookScope route={route}>{children}</LookScope>
          </TestProviders>
        </ObsidianProvider>
      </MemoryRouter>
    </div>,
  )
}

describe('the settings modal (MYDND-357)', () => {
  it('narrows its nav to what the search names', () => {
    mount(<SettingsModal section="general:campaign" onClose={() => {}} />, host())
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(within(nav).getByRole('button', { name: 'Icons & art' })).toBeDefined()
    fireEvent.change(within(nav).getByRole('searchbox'), { target: { value: 'parchment' } })
    expect(within(nav).getAllByRole('button').map(b => b.textContent)).toEqual(['Theme & colours'])
  })

  it('closes on Escape, and keeps Tab inside it', () => {
    const onClose = vi.fn()
    mount(<SettingsModal section="look:theme" onClose={onClose} />, host())
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    // Every stop the keyboard reaches, the scrolling section among them.
    const stops = [
      ...dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ]
    stops[stops.length - 1].focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(stops[0])
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('sets the base look, and the root wears it', () => {
    const look = host()
    const { container } = mount(<SettingsModal section="look:theme" onClose={() => {}} />, look)
    fireEvent.click(screen.getByRole('radio', { name: /^Parchment/ }))
    expect(look.get().look.theme).toBe('parchment')
    expect(container.querySelector('.my-dnd-vault')?.classList.contains('my-dnd-vault--parchment')).toBe(true)
  })

  it('resets the look only once asked twice, and keeps the embers', () => {
    const look = host({ theme: 'parchment', embers: true, accent: '#3876dc' }, { '/spells': { layout: 'compact' } })
    mount(<SettingsModal section="look:theme" onClose={() => {}} />, look)
    fireEvent.click(screen.getByRole('button', { name: 'Reset look…' }))
    expect(look.get().look.theme).toBe('parchment')
    fireEvent.click(within(screen.getByRole('group', { name: 'Reset the look' })).getByRole('button', { name: 'Reset' }))
    expect(look.get()).toEqual({ look: { ...DEFAULT_LOOK, embers: true }, pages: {} })
    expect(screen.getByRole('status').textContent).toBe('Look reset.')
  })

  it('imports a look, keeping the filters this install left ticked', async () => {
    const look = host({}, { '/spells': { rememberFilters: true, filters: { schools: ['evocation'] } } })
    const { container } = mount(<SettingsModal section="look:theme" onClose={() => {}} />, look)
    const file = new File(
      [serialiseLook({ look: { ...DEFAULT_LOOK, theme: 'vault' }, pages: { '/spells': { layout: 'compact', rememberFilters: true } } })],
      'look.json',
      { type: 'application/json' },
    )
    const input = container.querySelector<HTMLInputElement>('.settings-modal__file')!
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } })
    })
    await screen.findByText('Look imported.')
    expect(look.get().look.theme).toBe('vault')
    expect(look.get().pages['/spells']).toEqual({ layout: 'compact', rememberFilters: true, filters: { schools: ['evocation'] } })
  })

  it('refuses a file that is not an exported look, and changes nothing', async () => {
    const look = host({ theme: 'parchment' })
    const { container } = mount(<SettingsModal section="look:theme" onClose={() => {}} />, look)
    const input = container.querySelector<HTMLInputElement>('.settings-modal__file')!
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['{"kind":"other"}'], 'x.json')] } })
    })
    await screen.findByText(/^Not imported: /)
    expect(look.get().look.theme).toBe('parchment')
  })
})

describe('a colour field (MYDND-357)', () => {
  function Field({ onChange }: { onChange: (v: string | null) => void }) {
    const [value, setValue] = useState<string | null>(null)
    return (
      <ColourField
        label="Accent"
        value={value}
        fallback={null}
        theme="obsidian"
        onChange={v => {
          setValue(v)
          onChange(v)
        }}
      />
    )
  }

  it('refuses a colour under 3:1 on the theme, says why, and saves nothing', () => {
    const onChange = vi.fn()
    render(<Field onChange={onChange} />)
    const hex = screen.getByLabelText('Hex for Accent')
    fireEvent.change(hex, { target: { value: '#ffff99' } })
    fireEvent.keyDown(hex, { key: 'Enter' })
    expect(screen.getByRole('alert').textContent).toMatch(/^Not used: /)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes a colour that passes, written any way a hex can be', () => {
    const onChange = vi.fn()
    render(<Field onChange={onChange} />)
    const hex = screen.getByLabelText('Hex for Accent')
    fireEvent.change(hex, { target: { value: '3876DC' } })
    fireEvent.blur(hex)
    expect(onChange).toHaveBeenCalledWith('#3876dc')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe("the look's scope (MYDND-357)", () => {
  it('puts the classes on the root and the colours on its box, and takes them off', () => {
    const look = host({ theme: 'parchment', displayFont: 'serif', accent: '#3876dc' })
    const { container } = mount(<p>page</p>, look)
    const root = container.querySelector('.my-dnd-vault')!
    expect([...root.classList].sort()).toEqual(['my-dnd-vault', 'my-dnd-vault--font-serif', 'my-dnd-vault--parchment'])
    const box = container.querySelector<HTMLElement>('.my-dnd-vault__look')!
    expect(box.style.getPropertyValue('--look-accent')).toBe('#3876dc')

    act(() => look.setLook({ theme: 'obsidian', displayFont: 'plex', accent: null }))
    expect([...root.classList]).toEqual(['my-dnd-vault'])
    expect(box.style.getPropertyValue('--look-accent')).toBe('')
  })

  it("draws a page's own accent over the look's, on that page only", () => {
    const look = host({ accent: '#3876dc' }, { '/feats': { accent: '#8362e7' } })
    const feats = mount(<p>feats</p>, look, '/feats')
    expect(feats.container.querySelector<HTMLElement>('.my-dnd-vault__look')!.style.getPropertyValue('--look-accent')).toBe('#8362e7')
    feats.unmount()
    const spells = mount(<p>spells</p>, look, '/spells')
    expect(spells.container.querySelector<HTMLElement>('.my-dnd-vault__look')!.style.getPropertyValue('--look-accent')).toBe('#3876dc')
  })

  it('never draws a colour the theme now refuses', () => {
    // Passes on the plugin's dark palette, but not on Parchment's light paper.
    document.body.classList.add('theme-light')
    const look = host({ theme: 'parchment', accent: '#fbf5e7' })
    const { container } = mount(<p>page</p>, look)
    expect(container.querySelector<HTMLElement>('.my-dnd-vault__look')!.style.getPropertyValue('--look-accent')).toBe('')
  })
})

describe("a page's sheet (MYDND-357)", () => {
  function Names({ rows }: { rows: CatalogRow[] }) {
    const view = usePageView()
    return (
      <>
        <PageSheetButton label="Spells" />
        <ol aria-label="Rows" data-layout={view.layout}>
          {view.sort(rows).map(r => (
            <li key={r.id}>{r.name}</li>
          ))}
        </ol>
      </>
    )
  }
  const ROWS: CatalogRow[] = [
    { id: 'b', name: 'Bless', source: 'PHB', path: 'spells/Bless.md' },
    { id: 'a', name: 'Aid', source: 'XPHB', path: 'spells/Aid.md' },
    { id: 'c', name: 'Command', source: 'PHB', path: 'spells/Command.md' },
  ]

  it("keeps the page's layout and sort, and the page reads them back", () => {
    const look = host()
    mount(<Names rows={ROWS} />, look)
    const list = screen.getByRole('list', { name: 'Rows' })
    expect(list.dataset.layout).toBe('adaptive')
    fireEvent.click(screen.getByRole('button', { name: 'Page settings' }))
    const sheet = screen.getByRole('group', { name: 'Spells page settings' })
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Cards' }))
    expect(look.get().pages['/spells']).toMatchObject({ layout: 'cards' })
    expect(list.dataset.layout).toBe('cards')
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Compact rows' }))
    fireEvent.change(within(sheet).getByRole('combobox'), { target: { value: 'name-desc' } })
    expect(look.get().pages['/spells']).toMatchObject({ layout: 'compact', sort: 'name-desc' })
    expect(list.dataset.layout).toBe('compact')
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Command', 'Bless', 'Aid'])
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Adaptive' }))
    expect(look.get().pages['/spells']?.layout).toBeUndefined()
    expect(list.dataset.layout).toBe('adaptive')
  })

  it('marks its button when the page has a setting of its own', () => {
    mount(<Names rows={ROWS} />, host({}, { '/spells': { sort: 'source' } }))
    const button = screen.getByRole('button', { name: /^Page settings/ })
    expect(within(button).getByRole('img', { name: '(changed)' })).toBeDefined()
  })
})

describe('remembered filters (MYDND-357)', () => {
  function Schools() {
    const schools = useFacetSet('schools')
    return (
      <button type="button" aria-pressed={schools.selected.has('evocation')} onClick={() => schools.toggle('evocation')}>
        Evocation
      </button>
    )
  }

  it('saves a tick as it is made, and the next visit starts from it', () => {
    const look = host({}, { '/spells': { rememberFilters: true } })
    const first = mount(<Schools />, look)
    fireEvent.click(screen.getByRole('button', { name: 'Evocation' }))
    expect(look.get().pages['/spells']?.filters).toEqual({ schools: ['evocation'] })
    first.unmount()
    mount(<Schools />, look)
    expect(screen.getByRole('button', { name: 'Evocation' }).getAttribute('aria-pressed')).toBe('true')
  })

  // MYDND-460: "Clear filters" clears every facet in one click, with no render
  // between the saves, and each save used to put the others back.
  it('forgets every facet cleared in one click', () => {
    function TwoFacets() {
      const schools = useFacetSet('schools')
      const levels = useFacetSet('levels')
      return (
        <button
          type="button"
          onClick={() => {
            schools.clear()
            levels.clear()
          }}
        >
          Clear filters {schools.selected.size + levels.selected.size}
        </button>
      )
    }
    const look = host({}, { '/spells': { rememberFilters: true, filters: { schools: ['evocation'], levels: ['3'], kept: ['x'] } } })
    const first = mount(<TwoFacets />, look)
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters 2' }))
    expect(look.get().pages['/spells']?.filters).toEqual({ schools: [], levels: [], kept: ['x'] })
    first.unmount()
    mount(<TwoFacets />, look)
    expect(screen.getByRole('button', { name: 'Clear filters 0' })).toBeDefined()
  })

  it('writes nothing, and starts empty, while remembering is off', () => {
    const look = host({}, { '/spells': { filters: { schools: ['evocation'] } } })
    mount(<Schools />, look)
    expect(screen.getByRole('button', { name: 'Evocation' }).getAttribute('aria-pressed')).toBe('false')
    const before = look.get()
    fireEvent.click(screen.getByRole('button', { name: 'Evocation' }))
    expect(look.get()).toBe(before)
  })
})
