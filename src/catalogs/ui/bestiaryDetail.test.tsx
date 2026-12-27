import { MemoryRouter } from 'react-router-dom'
import { render, screen, within } from '@testing-library/react'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { createContent } from '../../app/model/content'
import { createState } from '../../app/model/state'
import type { MonsterRow } from '../../compendium'
import { mapMonster } from '../../importers/5e-tools'
import { parseNote } from '../../platform'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import type { VaultSource } from '../../platform/model/source'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { TestProviders } from '../../test-support/providers.stub.test'
import { MonsterDetail } from './BestiaryDetail'

/** An imported monster, opened: what the note holds is on the page (MYDND-451). */
async function open(record: Record<string, unknown>) {
  const note = parseNote((await mapMonster({ name: 'Gloom Warden', source: 'ZZZ', cr: '5', type: 'fey', ...record })).markdown)
  const ref = { path: 'bestiary/gloom-warden.md', slug: 'gloom-warden', frontmatter: note.frontmatter }
  const source: VaultSource = {
    notesIn: folder => (folder === 'bestiary' ? [ref] : []),
    notesUnder: folder => (folder === 'bestiary' ? [ref] : []),
    readBody: () => Promise.resolve(note.body),
  }
  const content = createContent(source, parse)
  const events = { on: () => ({}), offref: () => {} }
  const app = { workspace: { ...events, getLeavesOfType: () => [] }, vault: events, metadataCache: events } as unknown as ObsidianApp
  render(
    <ObsidianProvider app={app}>
      <TestProviders content={content} state={createState(new MemoryVault())}>
        <MemoryRouter>
          <MonsterDetail monster={content.monsters.list()[0] as MonsterRow} onClose={() => {}} encounter={null} />
        </MemoryRouter>
      </TestProviders>
    </ObsidianProvider>,
  )
}

const named = (name: string) => ({ name, entries: [`${name} happens.`] })

describe('an imported monster on the bestiary page', () => {
  it('shows mythic actions under their introduction, and bonus actions in a section of their own', async () => {
    await open({ action: [named('Claw')], bonus: [named('Shadow Step')], mythic: [named('Eclipse')], mythicHeader: ['Once Nightfall has activated:'] })
    const mythic = await screen.findByRole('region', { name: 'Mythic actions' })
    expect(within(mythic).getByText('Eclipse')).toBeDefined()
    expect(await within(mythic).findByText('Once Nightfall has activated:')).toBeDefined()
    expect(within(screen.getByRole('region', { name: 'Bonus actions' })).getByText('Shadow Step')).toBeDefined()
    expect(within(screen.getByRole('region', { name: 'Actions' })).queryByText('Shadow Step')).toBeNull()
  })

  it('says every subtype and the typical alignment under its name (MYDND-471)', async () => {
    await open({
      size: ['M'],
      type: { type: 'humanoid', tags: ['ranger', { tag: 'genasi', prefix: 'Water' }] },
      alignment: ['N', 'G'],
      alignmentPrefix: 'typically ',
    })
    expect(await screen.findByText('Medium humanoid (ranger, Water genasi) · Typically Neutral Good · ZZZ')).toBeDefined()
  })

  it('opens a creature whose scores are text, and says them (MYDND-487)', async () => {
    const score = { special: 'Your scores equal your Wisdom score.' }
    await open({ str: score, dex: score, con: score, int: score, wis: score, cha: score })
    expect(await screen.findByText('Your scores equal your Wisdom score.')).toBeDefined()
    expect(screen.queryByText(/NaN|undefined/)).toBeNull()
    expect(screen.queryByText('Initiative')).toBeNull()
  })

  it('shows the reaction introduction, the slots and every defence', async () => {
    await open({
      reaction: [named('Parry')],
      reactionHeader: ['Three reactions per round.'],
      vulnerable: ['fire'],
      resist: [{ resist: ['piercing', 'slashing'], note: 'from nonmagical attacks', cond: true }],
      spellcasting: [{ name: 'Spellcasting', spells: { 1: { slots: 4, spells: ['gleam'] } } }],
    })
    const reactions = await screen.findByRole('region', { name: 'Reactions' })
    expect(await within(reactions).findByText('Three reactions per round.')).toBeDefined()
    expect(screen.getByText('Vulnerabilities · Fire')).toBeDefined()
    expect(screen.getByText('Resistances · Piercing and Slashing from nonmagical attacks')).toBeDefined()
    expect(screen.getByRole('region', { name: 'Actions' }).textContent).toContain('Level 1 (4 slots):')
  })
})
