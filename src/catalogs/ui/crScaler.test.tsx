import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { parse } from 'yaml'
import { describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { createContent } from '../../app/model/content'
import { createState } from '../../app/model/state'
import { CR_STEPS, type MonsterRow } from '../../compendium'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import type { NoteRef, VaultSource } from '../../platform/model/source'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { TestProviders } from '../../test-support/providers.stub.test'
import { MonsterDetail } from './BestiaryDetail'
import MonstersPage from './MonstersPage'

/**
 * On-the-fly CR scaling UI on `MonsterDetail` and `MonstersPage` (MYDND-301).
 * Uses self-contained SRD-neutral fixture notes so this suite runs in both
 * editions.
 */

const SKIRMISHER_BODY = [
  '```statblock',
  'name: Sky Skirmisher',
  'size: Medium',
  'type: elemental',
  'alignment: Neutral',
  'ac: 12',
  'hp: 11',
  'hit_dice: 2d8 + 2',
  'speed: 20 ft., Fly 50 ft.',
  'initiative: "+2 (12)"',
  'stats: [10, 14, 12, 11, 12, 11]',
  'skillsaves:',
  '  - perception: 5',
  'passive: 15',
  'languages: Common, Auran plus telepathy 30 ft.',
  'cr: "1/4"',
  'actions:',
  '  - name: "Wind Javelin"',
  '    desc: "*Melee Attack Roll or Ranged Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Piercing damage plus 2 (1d4) Thunder damage."',
  '```',
].join('\n')

const UNRATED_BODY = [
  '```statblock',
  'name: Phantom Echo',
  'ac: "11 + the spell level"',
  'hp: "40"',
  'cr: "—"',
  '```',
].join('\n')

function testVault(): VaultSource {
  const notes: Array<{ ref: NoteRef; body: string }> = [
    {
      ref: {
        path: 'bestiary/sky-skirmisher.md',
        slug: 'sky-skirmisher',
        frontmatter: {
          title: 'Sky Skirmisher',
          source: 'SRD 5.2.1',
          cr: '1/4',
          xp: 50,
          type: 'elemental',
          size: 'Medium',
          ac: 12,
          hp: 11,
          speed: 20,
          moves: ['fly'],
          tags: ['monster'],
        },
      },
      body: SKIRMISHER_BODY,
    },
    {
      ref: {
        path: 'bestiary/phantom-echo.md',
        slug: 'phantom-echo',
        frontmatter: {
          title: 'Phantom Echo',
          source: 'SRD 5.2.1',
          cr: '—',
          type: 'undead',
          size: 'Medium',
          tags: ['monster'],
        },
      },
      body: UNRATED_BODY,
    },
  ]
  const byPath = new Map(notes.map(n => [n.ref.path, n.body]))
  return {
    // One language note (MYDND-332): Auran links, Common has none to link to.
    notesIn: folder =>
      folder === 'bestiary'
        ? notes.map(n => n.ref)
        : folder === 'languages'
          ? [{ path: 'languages/auran.md', slug: 'auran', frontmatter: { title: 'Auran', source: 'Homebrew', tags: ['language'] } }]
          : [],
    notesUnder: folder => (folder === 'bestiary' ? notes.map(n => n.ref) : []),
    readBody: path => Promise.resolve(byPath.get(path) ?? ''),
  }
}

const opened: string[] = []

function fakeApp(): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  return {
    workspace: {
      ...events,
      openLinkText: (path: string) => {
        opened.push(path)
        return Promise.resolve()
      },
      getLeavesOfType: () => [],
    },
    vault: { ...events, getFileByPath: () => null, getResourcePath: () => '' },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
}

function mount(ui: ReactElement) {
  const content = createContent(testVault(), parse)
  return {
    content,
    ...render(
      <ObsidianProvider app={fakeApp()}>
        <TestProviders content={content} state={createState(new MemoryVault())}>
          <MemoryRouter>{ui}</MemoryRouter>
        </TestProviders>
      </ObsidianProvider>,
    ),
  }
}

describe('Bestiary on-the-fly CR scaling (MYDND-301)', () => {
  it('opens the inline CR slider from the CR chip, updates stats/prose/rolls live, and resets cleanly', async () => {
    mount(<MonstersPage />)
    fireEvent.click(screen.getByText('Sky Skirmisher'))
    const panel = screen.getByRole('complementary', { name: 'Sky Skirmisher' })
    await within(panel).findByText('Wind Javelin')

    // Initial CR chip shows CR, XP, and PB, and opens the inline tray on click.
    const crBtn = within(panel).getByRole('button', { name: /Scale CR/ })
    expect(within(crBtn).getByText('CR ¼ · 50 XP')).toBeDefined()
    expect(within(crBtn).getByText('PB +2')).toBeDefined()
    // Named by the words on it, so voice control finds it (MYDND-510).
    expect(crBtn.getAttribute('aria-label')).toBe('CR ¼ · 50 XP PB +2, Scale CR')
    expect(crBtn.textContent).toBe('CR ¼ · 50 XP PB +2')
    expect(crBtn.getAttribute('aria-expanded')).toBe('false')
    expect(within(panel).queryByRole('region', { name: 'Scale challenge rating' })).toBeNull()

    fireEvent.click(crBtn)
    expect(crBtn.getAttribute('aria-expanded')).toBe('true')
    const tray = within(panel).getByRole('region', { name: 'Scale challenge rating' })

    // Slide to CR 5 (index of 5 in CR_STEPS).
    const slider = within(tray).getByRole<HTMLInputElement>('slider', { name: 'Challenge rating' })
    fireEvent.change(slider, { target: { value: String(CR_STEPS.indexOf(5)) } })

    // Header chip, vitals, abilities, skills, and roll labels all reflect CR 5 live.
    expect(within(panel).getByText('CR 5 · 1,800 XP')).toBeDefined()
    expect(within(panel).getByText('PB +3')).toBeDefined()
    expect(within(panel).getByText('14')).toBeDefined() // AC 12 -> 14
    const hpRoll = within(panel).getByRole('button', { name: /^Roll Sky Skirmisher \(CR 5\) — hit points,/ })
    expect(hpRoll.textContent).toBe('4d8+12')
    expect(hpRoll.parentElement?.textContent).toContain('30') // HP 11 -> 30
    expect(within(panel).getByRole('button', { name: /^Roll Sky Skirmisher \(CR 5\) — Wind Javelin attack,/ }).textContent).toBe('+7 to hit')
    expect(within(panel).getByRole('button', { name: /^Roll Sky Skirmisher \(CR 5\) — Initiative,/ }).textContent).toBe('+4')
    expect(within(panel).getByRole('button', { name: /^Roll Sky Skirmisher \(CR 5\) — Perception,/ }).textContent).toBe('+7')

    // Closing the tray while scaled keeps the `Scaled from CR ¼` bar + Reset visible.
    fireEvent.click(crBtn)
    expect(within(panel).queryByRole('region', { name: 'Scale challenge rating' })).toBeNull()
    const status = within(panel).getByRole('status')
    expect(within(status).getByText('Scaled from CR ¼')).toBeDefined()

    // Clicking Reset restores base CR ¼ stats and removes the scaled bar.
    fireEvent.click(within(status).getByRole('button', { name: 'Reset' }))
    expect(within(panel).queryByRole('status')).toBeNull()
    expect(within(panel).getByText('CR ¼ · 50 XP')).toBeDefined()
    expect(within(panel).getByRole('button', { name: /^Roll Sky Skirmisher — Wind Javelin attack,/ }).textContent).toBe('+4 to hit')
  })

  it('links a language a note exists for, and leaves the rest of the line as text (MYDND-332)', async () => {
    mount(<MonstersPage />)
    fireEvent.click(screen.getByText('Sky Skirmisher'))
    const panel = screen.getByRole('complementary', { name: 'Sky Skirmisher' })
    await within(panel).findByText('Wind Javelin')
    const line = within(panel).getByText(/^Languages/)
    expect(line.textContent).toBe('Languages · Common, Auran plus telepathy 30 ft.')
    expect(within(line).queryByRole('button', { name: 'Common' })).toBeNull()
    fireEvent.click(within(line).getByRole('button', { name: 'Auran' }))
    expect(opened).toContain('languages/auran.md')
  })

  it('draws a plain non-interactive CR chip for unrated monsters', async () => {
    mount(<MonstersPage />)
    fireEvent.click(screen.getByText('Phantom Echo'))
    const panel = screen.getByRole('complementary', { name: 'Phantom Echo' })
    await within(panel).findByText('CR —')
    expect(within(panel).queryByRole('button', { name: /Scale CR/ })).toBeNull()
  })

  it('previews pointer drags locally and commits once on pointer-up, and forwards scaledCr on Add', async () => {
    const content = createContent(testVault(), parse)
    const monster = content.monsters.list().find(m => m.id === 'sky-skirmisher') as MonsterRow
    const add = vi.fn(() => Promise.resolve())
    const onScaledCrChange = vi.fn()

    render(
      <ObsidianProvider app={fakeApp()}>
        <TestProviders content={content} state={createState(new MemoryVault())}>
          <MemoryRouter>
            <MonsterDetail
              monster={monster}
              onClose={() => {}}
              encounter={{ add, count: 0, busy: false }}
              onScaledCrChange={onScaledCrChange}
            />
          </MemoryRouter>
        </TestProviders>
      </ObsidianProvider>,
    )

    await screen.findByText('Wind Javelin')
    fireEvent.click(screen.getByRole('button', { name: /Scale CR/ }))
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Challenge rating' })

    // Pointer drag across two intermediate steps previews live without committing until pointer-up.
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: String(CR_STEPS.indexOf(2)) } })
    fireEvent.change(slider, { target: { value: String(CR_STEPS.indexOf(5)) } })
    expect(onScaledCrChange).not.toHaveBeenCalled()
    expect(screen.getByText('CR 5 · 1,800 XP')).toBeDefined()

    fireEvent.pointerUp(slider)
    expect(onScaledCrChange).toHaveBeenCalledTimes(1)
    expect(onScaledCrChange.mock.calls[0][0]).toBe(5)

    // Clicking "Add to an encounter…" forwards the scaled CR (5).
    fireEvent.click(screen.getByRole('button', { name: 'Add to an encounter…' }))
    expect(add).toHaveBeenCalledWith(5)
  })
})
