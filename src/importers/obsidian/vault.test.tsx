import { describe, expect, it } from 'vitest'

import { importMonsters } from '../5e-tools'
import { DEFAULT_NOTE_FOLDERS } from '../../platform'
import { writableVaultFromApp } from './vault'

/**
 * The importer on a disk that ignores capitals, under an index that does not
 * (MYDND-299, MYDND-451). `disk` is what is there, spelled as it is; Obsidian's
 * `create` and `createFolder` refuse by asking the disk.
 */
function appOn(disk: string[]) {
  const paths = new Set(disk)
  const exists = async (path: string, sensitive?: boolean) =>
    sensitive ? paths.has(path) : [...paths].some(p => p.toLowerCase() === path.toLowerCase())
  const at = (path: string) => (paths.has(path) ? { path } : null)
  const add = (what: string) => async (path: string) => {
    if (await exists(path)) throw new Error(`${what} already exists.`)
    paths.add(path)
  }
  const vault = {
    adapter: { exists, list: async () => ({ files: [], folders: [] }) },
    getAbstractFileByPath: at,
    getFileByPath: at,
    getFolderByPath: at,
    read: async () => '',
    create: add('File'),
    createFolder: add('Folder'),
  }
  return { vault: writableVaultFromApp({ vault } as never), paths }
}

const monsters = [{ name: 'Gloom Warden', source: 'ZZZ' }, { name: 'Vine Echo', source: 'ZZZ' }]
const FOLDER = 'Homebrew/5etools/bestiary'

describe('importing beside names in other capitals', () => {
  it('leaves a note there under other capitals, and goes on to the next', async () => {
    const { vault, paths } = appOn(['Homebrew', 'Homebrew/5etools', FOLDER, `${FOLDER}/Gloom-Warden.md`])
    await expect(importMonsters(vault, monsters, DEFAULT_NOTE_FOLDERS)).resolves.toMatchObject({ imported: 1, skipped: 1 })
    expect(paths.has(`${FOLDER}/vine-echo.md`)).toBe(true)
    expect(paths.has(`${FOLDER}/gloom-warden.md`)).toBe(false)
  })

  it('refuses a folder there under other capitals, naming it, before writing anything', async () => {
    const { vault, paths } = appOn(['homebrew'])
    await expect(importMonsters(vault, monsters, DEFAULT_NOTE_FOLDERS)).rejects.toThrow(/the folder "Homebrew" is spelled with different capitals/)
    expect([...paths]).toEqual(['homebrew'])
  })

  it('finds a path typed to import only as it is spelled', async () => {
    const { vault } = appOn(['data', 'data/monsters.json'])
    expect(await vault.exists('data/monsters.json', true)).toBe(true)
    expect(await vault.exists('Data/monsters.json', true)).toBe(false)
  })
})
