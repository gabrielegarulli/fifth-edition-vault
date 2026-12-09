import { describe, expect, it } from 'vitest'

import { ObsidianStateVault } from './stateVault'

/**
 * A vault on a disk that ignores capitals, as macOS's and Windows' do, under an
 * index that does not, as Obsidian's does not (MYDND-299). `disk` is what is
 * there, spelled as it is; `indexed` is what Obsidian has picked up of it.
 * `create` refuses the way Obsidian 1.15's does: by asking the disk.
 */
function vaultOn(disk: string[], indexed: string[] = disk) {
  const onDisk = new Set(disk)
  const index = new Set(indexed)
  const written: Record<string, string> = {}
  const exists = async (path: string, sensitive?: boolean): Promise<boolean> =>
    sensitive ? onDisk.has(path) : [...onDisk].some(p => p.toLowerCase() === path.toLowerCase())
  const vault = {
    adapter: { exists },
    getFileByPath: (path: string) => (index.has(path) && path.endsWith('.md') ? { path } : null),
    getFolderByPath: (path: string) => (index.has(path) && !path.endsWith('.md') ? { path } : null),
    createFolder: async (path: string) => {
      if (await exists(path)) throw new Error('Folder already exists.')
      onDisk.add(path)
      index.add(path)
    },
    create: async (path: string, text: string) => {
      if (await exists(path)) throw new Error('File already exists.')
      onDisk.add(path)
      written[path] = text
    },
    process: async (file: { path: string }, transform: (markdown: string) => string) => {
      written[file.path] = transform(written[file.path] ?? '')
    },
  }
  return { state: new ObsidianStateVault({ vault } as never), written, onDisk }
}

const note = () => 'note'

describe('ObsidianStateVault.write, against a disk that ignores capitals (MYDND-299)', () => {
  it('creates a note, and the folder it goes in', async () => {
    const { state, written, onDisk } = vaultOn([])
    await state.write('characters/Din.md', note)
    expect(written).toEqual({ 'characters/Din.md': 'note' })
    expect(onDisk.has('characters')).toBe(true)
  })

  it('refuses a folder setting spelled with other capitals, before writing anything', async () => {
    const { state, written } = vaultOn(['Characters', 'Characters/Gibbs.md'])
    await expect(state.write('characters/Din.md', note)).rejects.toThrow(
      /the folder "characters" is spelled with different capitals/,
    )
    expect(written).toEqual({})
  })

  it('names the file in the way when it differs only in capitals', async () => {
    const { state } = vaultOn(['characters', 'characters/din.md'])
    await expect(state.write('characters/Din.md', note)).rejects.toThrow(
      'a file named characters/Din.md with different capitals is already on disk',
    )
  })

  it('says when the file is on disk but not indexed yet', async () => {
    const { state } = vaultOn(['characters', 'characters/Din.md'], ['characters'])
    await expect(state.write('characters/Din.md', note)).rejects.toThrow(/has not indexed it yet/)
  })

  it('still takes a folder the index has not caught up with, the race two writes run', async () => {
    const { state, written } = vaultOn(['characters'], [])
    await state.write('characters/Din.md', note)
    expect(written).toEqual({ 'characters/Din.md': 'note' })
  })

  it('rewrites a note the index has, in place', async () => {
    const { state, written } = vaultOn(['characters', 'characters/Din.md'])
    await state.write('characters/Din.md', md => `${md}!`)
    expect(written).toEqual({ 'characters/Din.md': '!' })
  })
})
