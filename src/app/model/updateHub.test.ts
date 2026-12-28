import { describe, expect, it } from 'vitest'

import type { ReleaseNotes } from './changelog'
import { releases } from './releaseNotes'
import { hubNotes, hubOf, releaseMarkdown } from './updateHub'

/** Atlas VTT's Update Hub (MYDND-511): what the plugin hands it, and which Atlas has one. */
const release = (version: string): ReleaseNotes => ({
  version,
  date: '2026-12-28',
  title: `About ${version}`,
  sections: [
    { heading: 'New', groups: [{ title: null, items: ['Loose'] }, { title: 'Maps', items: ['One', 'Two'] }] },
    { heading: 'Fixed', groups: [{ title: null, items: ['A bug'] }] },
  ],
})

describe('hubOf', () => {
  it('finds the Hub of Atlas 0.25, and none in an older Atlas or without one', () => {
    const companions = { signIn: () => () => {} }
    expect(hubOf({ apiVersion: { major: 0, minor: 3 }, companions })).toBe(companions)
    for (const api of [undefined, null, 'api', {}, { companions: null }, { companions: { signIn: 'yes' } }]) expect(hubOf(api)).toBeNull()
  })
})

describe('hubNotes', () => {
  it('writes each release as the Markdown Atlas draws', () => {
    expect(releaseMarkdown(release('1.0.0'))).toBe('### New\n\n- Loose\n\n**Maps**\n\n- One\n- Two\n\n### Fixed\n\n- A bug')
  })

  it('leaves out a release drafted ahead of the installed one', () => {
    const notes = hubNotes(['1.1.0', '1.0.0', '0.9.0'].map(release), '1.0.0')
    expect(notes.map(n => n.version)).toEqual(['1.0.0', '0.9.0'])
    expect(notes[0]).toMatchObject({ date: '2026-12-28', title: 'About 1.0.0' })
  })

  it('keeps the real notes inside what Atlas takes: 40 releases, 20,000 characters each, a 200-character title', () => {
    const notes = hubNotes(releases(), '999.0.0')
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.length).toBeLessThanOrEqual(40)
    for (const n of notes) {
      expect(n.markdown.length, n.version).toBeLessThanOrEqual(20_000)
      expect(n.title.length, n.version).toBeLessThanOrEqual(200)
    }
  })
})
