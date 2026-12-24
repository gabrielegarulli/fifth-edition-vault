import { describe, expect, it } from 'vitest'

import { createOnly } from '../store/vault'
import { ObsidianStateVault } from './stateVault'

/**
 * A vault on a disk that ignores capitals, as macOS's and Windows' do, under an
 * index that does not, as Obsidian's does not (MYDND-299). `disk` is what is
 * there, spelled as it is; `indexed` is what Obsidian has picked up of it.
 * `create` refuses the way Obsidian 1.15's does: by asking the disk.
 */
function vaultOn(disk: string[], indexed: string[] = disk, meanwhile?: (folder: string) => void) {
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
      meanwhile?.(path)
    },
    // Indexed once it resolves, as Obsidian's is: it answers the new `TFile`.
    create: async (path: string, text: string) => {
      if (await exists(path)) throw new Error('File already exists.')
      onDisk.add(path)
      index.add(path)
      written[path] = text
    },
    process: async (file: { path: string }, transform: (markdown: string) => string) => {
      written[file.path] = transform(written[file.path] ?? '')
    },
  }
  return { state: new ObsidianStateVault({ vault } as never), written, onDisk, index }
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

describe('ObsidianStateVault.write, two writes to one path (MYDND-376)', () => {
  const line = (text: string) => (md: string) => `${md}${text}\n`

  it('lands both of two writes to a new note, in order', async () => {
    // The first two lines of a day's log: a roll's settle and a damage line.
    const { state, written } = vaultOn([])
    await Promise.all([
      state.write('log/table/2026-12-16.md', line('settle')),
      state.write('log/table/2026-12-16.md', line('damage')),
    ])
    expect(written).toEqual({ 'log/table/2026-12-16.md': 'settle\ndamage\n' })
  })

  it('runs the next write after one that failed', async () => {
    const { state, written } = vaultOn([])
    const failing = state.write('log/table/2026-12-16.md', () => {
      throw new Error('a writer refused')
    })
    const next = state.write('log/table/2026-12-16.md', line('damage'))
    await expect(failing).rejects.toThrow('a writer refused')
    await next
    expect(written).toEqual({ 'log/table/2026-12-16.md': 'damage\n' })
  })

  it('rewrites a note something else created while the folder was being made', async () => {
    const { state, written, onDisk, index } = vaultOn([], [], folder => {
      if (folder !== 'log/table') return
      onDisk.add('log/table/2026-12-16.md')
      index.add('log/table/2026-12-16.md')
      written['log/table/2026-12-16.md'] = 'synced\n'
    })
    await state.write('log/table/2026-12-16.md', line('damage'))
    expect(written).toEqual({ 'log/table/2026-12-16.md': 'synced\ndamage\n' })
  })

  it('refuses a create-only write to a note that is there, and leaves it', async () => {
    const { state, written } = vaultOn(['harvests', 'harvests/Owlbear.md'])
    written['harvests/Owlbear.md'] = 'kept\n'
    await expect(state.write('harvests/Owlbear.md', createOnly('harvests/Owlbear.md', 'new\n'))).rejects.toThrow(
      'harvests/Owlbear.md already exists',
    )
    expect(written).toEqual({ 'harvests/Owlbear.md': 'kept\n' })
  })
})

/**
 * `move` over a disk that ignores capitals and an index that does not
 * (MYDND-384): the destination is refused when either has it, except when only
 * the capitals change, and the move itself is `FileManager.renameFile`'s.
 */
function movingVault(disk: string[], indexed: string[] = disk) {
  const onDisk = new Set(disk)
  const index = new Set(indexed)
  const renamed: string[] = []
  const exists = async (path: string): Promise<boolean> => [...onDisk].some(p => p.toLowerCase() === path.toLowerCase())
  const vault = {
    adapter: { exists },
    getAbstractFileByPath: (path: string) => (index.has(path) ? { path } : null),
    getFolderByPath: (path: string) => (index.has(path) ? { path } : null),
    createFolder: async (path: string) => {
      onDisk.add(path)
      index.add(path)
    },
  }
  const fileManager = {
    renameFile: async (item: { path: string }, to: string) => {
      renamed.push(`${item.path} → ${to}`)
    },
  }
  return { state: new ObsidianStateVault({ vault, fileManager } as never), renamed, index }
}

describe('ObsidianStateVault.move (MYDND-384)', () => {
  it('renames through the file manager, after making the new parent folder', async () => {
    const { state, renamed, index } = movingVault(['log', 'log/Rimeholt'])
    await state.move('log/Rimeholt', 'archive/log/Reaches')
    expect(renamed).toEqual(['log/Rimeholt → archive/log/Reaches'])
    expect(index.has('archive/log')).toBe(true)
  })

  it('refuses a source that is not there, moving nothing', async () => {
    const { state, renamed } = movingVault([])
    await expect(state.move('log/Rimeholt', 'log/Reaches')).rejects.toThrow('log/Rimeholt does not exist')
    expect(renamed).toEqual([])
  })

  it('refuses a destination the index has, or the disk has under other capitals', async () => {
    for (const [disk, indexed] of [
      [['log/A', 'log/B'], ['log/A', 'log/B']],
      [['log/A', 'log/b'], ['log/A']],
    ]) {
      const { state, renamed } = movingVault(disk, indexed)
      await expect(state.move('log/A', 'log/B')).rejects.toThrow('log/B already exists, so log/A was left where it is.')
      expect(renamed).toEqual([])
    }
  })

  it('moves a folder whose name changes only in capitals', async () => {
    const { state, renamed } = movingVault(['log/rimeholt'])
    await state.move('log/rimeholt', 'log/Rimeholt')
    expect(renamed).toEqual(['log/rimeholt → log/Rimeholt'])
  })
})
