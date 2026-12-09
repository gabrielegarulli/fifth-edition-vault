import { describe, expect, it } from 'vitest'

import { DEFAULT_NOTE_FOLDERS, parseNote } from '../../../../platform'
import { importLanguages, mapLanguage, type WritableVault } from '../../'

describe('language mapper (MYDND-332)', () => {
  it('writes the table, script, origin and speakers flat, the speakers untagged, and no fence', async () => {
    const note = await mapLanguage({
      name: 'Gith',
      source: 'MM',
      page: 160,
      dialects: ['Githzerai', 'Githyanki'],
      typicalSpeakers: ['{@creature Githzerai Monk||githzerai monks}', '{@creature Githyanki Warrior||githyanki warriors}'],
      script: "Tir'su",
      entries: [{ type: 'inset', name: 'The Gith Alphabet', entries: ['The gith write in circles, as a {@spell comprehend languages} reveals.'] }],
    })
    expect(note.kind).toBe('language')
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({
      title: 'Gith',
      type: 'language',
      script: "Tir'su",
      typical_speakers: ['githzerai monks', 'githyanki warriors'],
      page: 160,
      edition: '5.0e',
      tags: ['language'],
    })
    // A record without a `type` is on no table: the key is left out, not guessed.
    expect(frontmatter.language_type).toBeUndefined()
    expect(body).toContain('*Language | Source: MM*')
    expect(body).toContain('- **Dialects:** Githzerai, Githyanki')
    expect(body).toContain('The gith write in circles')
    expect(body).not.toContain('```')
    expect(body).not.toContain('{@')
  })

  it("writes the 2024 table, and leaves out 5etools' dash for no script", async () => {
    const note = await mapLanguage({ name: "Thieves' Argot", source: 'XPHB', page: 37, type: 'secret', script: '—', origin: 'Guilds' })
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({ language_type: 'secret', origin: 'Guilds', edition: '5.5e' })
    expect(frontmatter.script).toBeUndefined()
    expect(body).toContain('*Secret language | Source: XPHB*')
  })

  it('lands in the languages folder', async () => {
    const files: Record<string, string> = {}
    const vault: WritableVault = {
      exists: async path => path in files,
      list: async () => ({ files: [], folders: [] }),
      read: async path => files[path] ?? '',
      create: async (path, text) => {
        files[path] = text
      },
      process: async () => {
        throw new Error('no update expected')
      },
    }
    await importLanguages(vault, [{ name: 'Emberspeech', source: 'XPHB', type: 'exotic' }], DEFAULT_NOTE_FOLDERS)
    expect(Object.keys(files)).toEqual(['Homebrew/5etools/languages/emberspeech.md'])
  })
})
