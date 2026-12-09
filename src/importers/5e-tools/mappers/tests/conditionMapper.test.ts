import { describe, expect, it } from 'vitest'

import { parseNote } from '../../../../platform'
import { DISEASE_MARK, importConditions, mapCondition, type FiveEToolsRecord, type WritableVault } from '../../'
import { DEFAULT_NOTE_FOLDERS } from '../../../../platform'

/** A vault over a plain map, and what was written to it. */
function memoryVault(files: Record<string, string> = {}): WritableVault & { files: Record<string, string> } {
  return {
    files,
    exists: async path => path in files,
    list: async () => ({ files: [], folders: [] }),
    read: async path => files[path] ?? '',
    create: async (path, text) => {
      files[path] = text
    },
    process: async (path, transform) => {
      files[path] = transform(files[path] ?? '')
    },
  }
}

describe('condition mapper (MYDND-330)', () => {
  it('writes a condition: flat frontmatter, its bare tag, its prose with references linked, no fence', async () => {
    const note = await mapCondition({
      name: 'Blinded',
      source: 'XPHB',
      page: 361,
      entries: [
        'While you have the Blinded condition, you experience the following effects.',
        { type: 'entries', name: "Can't See", entries: ['You can’t see and automatically fail any ability check that requires sight.'] },
        { type: 'entries', name: 'Attacks Affected', entries: ['Attack rolls against you have {@variantrule Advantage|XPHB}.'] },
      ],
    })
    expect(note.kind).toBe('condition')
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({ title: 'Blinded', source: 'XPHB', edition: '5.5e', type: 'condition', page: 361, tags: ['condition'] })
    expect(frontmatter.disease_type).toBeUndefined()
    expect(body).toContain('*Condition | Source: XPHB*')
    expect(body).toContain("**Can't See.** You can’t see")
    expect(body).toContain('[[variant-rules/advantage|Advantage]]')
    expect(body).not.toContain('```')
    expect(body).not.toContain('{@')
  })

  it('writes a marked record as a disease, with its kind', async () => {
    const note = await mapCondition({
      name: 'Sight Rot',
      source: 'DMG',
      type: 'Magical Contagion',
      [DISEASE_MARK]: true,
      entries: [{ type: 'list', style: 'list-hang-notitle', items: [{ type: 'item', name: 'Blur', entry: 'You have the {@condition blinded} condition.' }] }],
    })
    expect(note.kind).toBe('disease')
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({ type: 'disease', edition: '5.0e', disease_type: 'Magical Contagion', tags: ['disease'] })
    expect(body).toContain('*Disease · Magical Contagion | Source: DMG*')
    expect(body).toContain('- **Blur.** You have the [[conditions/blinded|blinded]] condition.')
  })

  it('reads a `type` as a disease kind only on a disease', async () => {
    const { frontmatter } = parseNote((await mapCondition({ name: 'Odd', source: 'HB', type: 'Anything', entries: ['x'] })).markdown)
    expect(frontmatter).toMatchObject({ type: 'condition' })
    expect(frontmatter.disease_type).toBeUndefined()
  })
})

describe('condition importer (MYDND-330)', () => {
  it('skips an SRD 5.2.1 record as bundled', async () => {
    const vault = memoryVault()
    const counts = await importConditions(vault, [{ name: 'Prone', source: 'XPHB', srd52: true, entries: ['Down.'] }], DEFAULT_NOTE_FOLDERS)
    expect(counts).toMatchObject({ imported: 0, skipped: 1 })
    expect(vault.files).toEqual({})
  })

  it('drops a reprint whose newer printing is in the import, and writes the newer one', async () => {
    const vault = memoryVault()
    const records: FiveEToolsRecord[] = [
      { name: 'Smouldering', source: 'PHB', reprintedAs: ['Smouldering|XPHB'], entries: ['Old.'] },
      { name: 'Smouldering', source: 'XPHB', entries: ['New.'] },
    ]
    const counts = await importConditions(vault, records, DEFAULT_NOTE_FOLDERS)
    expect(counts).toMatchObject({ imported: 1, reprinted: 1 })
    expect(Object.keys(vault.files)).toEqual(['Homebrew/5etools/conditions/smouldering.md'])
    expect(vault.files['Homebrew/5etools/conditions/smouldering.md']).toContain('New.')
  })

  it('routes a disease and a condition of one name to their own folders', async () => {
    const vault = memoryVault()
    await importConditions(
      vault,
      [
        { name: 'Rot', source: 'HB', entries: ['A condition.'] },
        { name: 'Rot', source: 'HB', [DISEASE_MARK]: true, entries: ['A disease.'] },
      ],
      DEFAULT_NOTE_FOLDERS,
    )
    expect(Object.keys(vault.files).sort()).toEqual(['Homebrew/5etools/conditions/rot.md', 'Homebrew/5etools/diseases/rot.md'])
  })
})
