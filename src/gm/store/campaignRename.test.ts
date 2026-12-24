// MYDND-384's acceptance: a renamed campaign keeps its log, its encounter, its
// saved encounters and its session notes, read back through the stores that
// wrote them, over the in-memory `StateVault`.

import { describe, expect, it } from 'vitest'

import { createActivity, createCampaigns, LOG_DEPENDANT, renameCampaign } from '../../campaign'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { GM_CAMPAIGN_DEPENDANTS } from './campaignDependants'
import { createEncounters } from './encounter'

const DEPENDANTS = [LOG_DEPENDANT, ...GM_CAMPAIGN_DEPENDANTS]
const MONDAY = new Date('2026-12-14T20:00:00')
const TUESDAY = new Date('2026-12-15T20:00:00')

/** A vault with a campaign "Rimeholt" that has played: a log, a fight, a preset, a session note. */
async function played(): Promise<MemoryVault> {
  const vault = new MemoryVault()
  await createCampaigns(vault).create('Rimeholt')
  let now = MONDAY
  const activity = createActivity(vault, () => now)
  await activity.append('Rimeholt', { kind: 'note', text: 'The party reached the ford.' })
  now = TUESDAY
  await activity.append('Rimeholt', { kind: 'roll', text: 'd20: 17' })
  await activity.createSession({ campaignId: 'Rimeholt', title: 'The ford' })
  await activity.createSession({ campaignId: 'Elsewhere', title: 'Another table' })
  const encounters = createEncounters(vault)
  await encounters.mutate('Rimeholt', state => ({ ...state, round: 3, started: true }))
  await encounters.mutatePresets('Rimeholt', () => [
    {
      id: 'bridge',
      name: 'Trolls at the bridge',
      combatants: [{ name: 'Troll', kind: 'monster', monsterId: 'troll', scaledCr: null, dexMod: 1, maxHp: 94, ac: 15 }],
    },
  ])
  return vault
}

/** What Obsidian does before the watcher hears of it: the campaign note itself renamed. */
async function renameNote(vault: MemoryVault, from: string, to: string): Promise<void> {
  await vault.move(`campaigns/${from}.md`, `campaigns/${to}.md`)
}

describe('a renamed campaign (MYDND-384)', () => {
  it('keeps its log, encounter, saved encounters and session notes under the new name', async () => {
    const vault = await played()
    await renameNote(vault, 'Rimeholt', 'Rimeholt Reaches')

    const report = await renameCampaign(vault, { from: 'Rimeholt', to: 'Rimeholt Reaches' }, DEPENDANTS, 'sessions')

    expect(report).toEqual({ moved: ['the log', 'the encounter', 'the saved encounters'], refused: [], failed: [] })
    const activity = createActivity(vault)
    expect(activity.days('Rimeholt Reaches')).toEqual(['2026-12-15', '2026-12-14'])
    expect((await activity.recent('Rimeholt Reaches')).map(e => e.text)).toEqual(['d20: 17', 'The party reached the ford.'])
    expect(activity.days('Rimeholt')).toEqual([])
    const encounters = createEncounters(vault)
    expect(await encounters.read('Rimeholt Reaches')).toMatchObject({ round: 3, started: true })
    expect((await encounters.readPresets('Rimeholt Reaches')).map(p => p.name)).toEqual(['Trolls at the bridge'])
    expect(activity.sessions('Rimeholt Reaches').map(s => s.title)).toEqual(['The ford'])
    // Nothing is left under the old name.
    expect([...vault.files.keys()].filter(p => p.includes('Rimeholt') && !p.includes('Rimeholt Reaches'))).toEqual([])
  })

  it('rewrites `campaign:` in every note it moved, and in no other table\'s', async () => {
    const vault = await played()
    await renameNote(vault, 'Rimeholt', 'Reaches')
    await renameCampaign(vault, { from: 'Rimeholt', to: 'Reaches' }, DEPENDANTS, 'sessions')

    const campaignOf = (path: string) => vault.notesUnder(path.split('/')[0]).find(n => n.path === path)?.frontmatter.campaign
    for (const path of ['log/Reaches/2026-12-14.md', 'log/Reaches/2026-12-15.md', 'encounters/Reaches.md', 'encounters/presets/Reaches.md']) {
      expect(campaignOf(path), path).toBe('Reaches')
    }
    const sessions = createActivity(vault).sessions(null)
    expect(sessions.map(s => [s.title, s.campaignId])).toEqual(
      expect.arrayContaining([
        ['The ford', 'Reaches'],
        ['Another table', 'Elsewhere'],
      ]),
    )
  })

  it("leaves a dependant whose new name is taken, says so, and moves the rest", async () => {
    const vault = await played()
    // A fight was already started under the new name.
    await createEncounters(vault).mutate('Reaches', state => ({ ...state, round: 1 }))
    const before = vault.files.get('encounters/Rimeholt.md')
    await renameNote(vault, 'Rimeholt', 'Reaches')

    const report = await renameCampaign(vault, { from: 'Rimeholt', to: 'Reaches' }, DEPENDANTS, 'sessions')

    expect(report.moved).toEqual(['the log', 'the saved encounters'])
    expect(report.refused).toEqual(['the encounter (encounters/Reaches.md already exists)'])
    // Both fights are kept as they were: the old one is not rewritten to claim the new name.
    expect(vault.files.get('encounters/Rimeholt.md')).toBe(before)
    expect(await createEncounters(vault).read('Reaches')).toMatchObject({ round: 1 })
  })
})
