import { describe, expect, it } from 'vitest'

import { campaignRename, renameNotice, reboundChoice } from './rename'

describe('campaignRename (MYDND-384)', () => {
  it('is a rename of a note directly in the campaigns folder, under another name', () => {
    expect(campaignRename('campaigns/Rimeholt.md', 'campaigns/Reaches.md', 'campaigns')).toEqual({ from: 'Rimeholt', to: 'Reaches' })
    expect(campaignRename('Tables/A.md', 'Tables/B.md', '/Tables/')).toEqual({ from: 'A', to: 'B' })
    expect(campaignRename('campaigns/rimeholt.md', 'campaigns/Rimeholt.md', 'campaigns')).toEqual({ from: 'rimeholt', to: 'Rimeholt' })
  })

  it('is not one for a note moved in, out, or below, nor for anything but a note', () => {
    expect(campaignRename('notes/A.md', 'campaigns/A.md', 'campaigns')).toBeNull()
    expect(campaignRename('campaigns/A.md', 'archive/A.md', 'campaigns')).toBeNull()
    expect(campaignRename('campaigns/A.md', 'campaigns/old/A.md', 'campaigns')).toBeNull()
    expect(campaignRename('campaigns/map.png', 'campaigns/atlas.png', 'campaigns')).toBeNull()
    expect(campaignRename('campaigns/A.md', 'campaigns/A.md', 'campaigns')).toBeNull()
    expect(campaignRename('A.md', 'B.md', '')).toBeNull()
  })
})

describe('reboundChoice', () => {
  it('follows the rename only when the old name was the one chosen', () => {
    expect(reboundChoice('Rimeholt', { from: 'Rimeholt', to: 'Reaches' })).toBe('Reaches')
    expect(reboundChoice('Elsewhere', { from: 'Rimeholt', to: 'Reaches' })).toBe('Elsewhere')
    expect(reboundChoice(null, { from: 'Rimeholt', to: 'Reaches' })).toBeNull()
  })
})

describe('renameNotice', () => {
  const rename = { from: 'Rimeholt', to: 'Reaches' }

  it('says nothing when nothing depended on the name', () => {
    expect(renameNotice(rename, { moved: [], refused: [], failed: [] })).toBeNull()
  })

  it('names what moved, what was left and why, and what failed', () => {
    expect(
      renameNotice(rename, {
        moved: ['the log', 'the encounter', 'the saved encounters'],
        refused: ['the map (maps/Reaches.md already exists)'],
        failed: ['sessions/S.md: bad frontmatter'],
      }),
    ).toBe(
      'Campaign renamed to "Reaches": moved the log, the encounter and the saved encounters with it.\n' +
        'Left under "Rimeholt", because the new name was already taken: the map (maps/Reaches.md already exists). Move or merge them by hand.\n' +
        'Could not update one note: sessions/S.md: bad frontmatter',
    )
  })
})
