// `renameCampaign` (MYDND-384) on its own: what it moves, what it refuses,
// and that one bad note does not stop the rest. The acceptance over the gm's
// stores is `gm/store/campaignRename.test.ts`.

import { describe, expect, it } from 'vitest'

import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import type { CampaignDependant } from '../model/rename'
import { LOG_DEPENDANT, renameCampaign } from './rename'

const note = (campaign: string, body = 'Body.') => `---\ntitle: "x"\ncampaign: "${campaign}"\n---\n${body}\n`
const MAP: CampaignDependant = { label: 'the map', path: id => `maps/${id}.md` }
const RENAME = { from: 'old', to: 'new' }

describe('renameCampaign', () => {
  it('does nothing, and writes nothing, when nothing is keyed by the old name', async () => {
    const vault = new MemoryVault({ 'log/other/2026-12-01.md': note('other'), 'sessions/S.md': note('other') })

    expect(await renameCampaign(vault, RENAME, [LOG_DEPENDANT, MAP], 'sessions')).toEqual({ moved: [], refused: [], failed: [] })
    expect(vault.moves).toEqual([])
    expect(vault.writes).toEqual([])
  })

  it('moves a folder dependant whole, in one move, and a note dependant', async () => {
    const vault = new MemoryVault({
      'log/old/2026-12-01.md': note('old'),
      'log/old/2026-12-02.md': note('old'),
      'maps/old.md': note('old'),
    })

    const report = await renameCampaign(vault, RENAME, [LOG_DEPENDANT, MAP], 'sessions')

    expect(report.moved).toEqual(['the log', 'the map'])
    expect(vault.moves).toEqual(['log/old → log/new', 'maps/old.md → maps/new.md'])
    expect([...vault.files.keys()].sort()).toEqual(['log/new/2026-12-01.md', 'log/new/2026-12-02.md', 'maps/new.md'])
    expect(vault.files.get('maps/new.md')).toContain('campaign: "new"')
  })

  it('rewrites only a session note that names the old campaign, and keeps its prose', async () => {
    const vault = new MemoryVault({
      'sessions/Ours.md': note('old', 'We reached the ford.'),
      'sessions/Theirs.md': note('other'),
      'sessions/Nobody.md': '---\ntitle: "Before any campaign"\n---\nProse.\n',
    })

    await renameCampaign(vault, RENAME, [], 'sessions')

    expect(vault.writes).toEqual(['sessions/Ours.md'])
    expect(vault.files.get('sessions/Ours.md')).toBe('---\ntitle: "x"\ncampaign: "new"\n---\nWe reached the ford.\n')
  })

  it('names a note whose frontmatter it cannot read, and goes on with the rest', async () => {
    const broken = '---\ntitle: [unclosed\n---\nProse.\n'
    const vault = new MemoryVault({
      'log/old/2026-12-01.md': broken,
      'log/old/2026-12-02.md': note('old'),
    })

    const report = await renameCampaign(vault, RENAME, [LOG_DEPENDANT], 'sessions')

    expect(report.moved).toEqual(['the log'])
    expect(report.failed).toHaveLength(1)
    expect(report.failed[0]).toMatch(/^log\/new\/2026-12-01\.md: /)
    expect(vault.files.get('log/new/2026-12-01.md')).toBe(broken)
    expect(vault.files.get('log/new/2026-12-02.md')).toContain('campaign: "new"')
  })

  it('refuses a folder whose new name already holds notes, and leaves both as they were', async () => {
    const files = { 'log/old/2026-12-01.md': note('old'), 'log/new/2026-12-01.md': note('new') }
    const vault = new MemoryVault(files)

    const report = await renameCampaign(vault, RENAME, [LOG_DEPENDANT], 'sessions')

    expect(report).toEqual({ moved: [], refused: ['the log (log/new already exists)'], failed: [] })
    expect(Object.fromEntries(vault.files)).toEqual(files)
  })

  it('reports a move the vault refuses rather than throwing', async () => {
    const vault = new MemoryVault({ 'log/old/2026-12-01.md': note('old') })
    vault.move = () => Promise.reject(new Error('the disk said no'))

    const report = await renameCampaign(vault, RENAME, [LOG_DEPENDANT], 'sessions')

    expect(report).toEqual({ moved: [], refused: [], failed: ['log/old: the disk said no'] })
    expect(vault.writes).toEqual([])
  })
})
