import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTE_FOLDERS } from '../../../../platform'
import { importSpecies, type SpeciesVault } from '../speciesImporter'

class FixtureVault implements SpeciesVault {
  async process(): Promise<void> {
    throw new Error('no update expected')
  }

  readonly created: string[] = []

  async exists(): Promise<boolean> {
    return false
  }

  async list(): Promise<{ files: string[]; folders: string[] }> {
    return { files: [], folders: [] }
  }

  async read(): Promise<string> {
    return JSON.stringify({
      race: [
        {
          name: 'Dragonborn',
          source: 'XPHB',
          srd52: true,
          creatureTypes: ['humanoid'],
          size: ['M'],
          speed: 30,
          darkvision: 60,
          entries: [],
        },
        {
          name: 'Old Elf',
          source: 'PHB',
          reprintedAs: ['Elf|XPHB'],
          size: ['M'],
          speed: 30,
          ability: [{ dex: 2 }],
          entries: [],
        },
        {
          name: 'Elf',
          source: 'XPHB',
          size: ['M'],
          speed: 30,
          entries: [],
        },
        {
          name: 'SRD Species',
          source: 'srd52',
          size: ['M'],
          speed: 30,
          entries: [],
        },
        {
          name: 'Halfling',
          source: 'XPHB',
          srd52: true,
          creatureTypes: ['humanoid'],
          size: ['S', 'M'],
          speed: 30,
          entries: [],
        },
      ],
    })
  }

  async create(path: string): Promise<void> {
    this.created.push(path)
  }
}

describe('species importer', () => {
  it('skips reprinted and srd52 records while importing current species', async () => {
    const vault = new FixtureVault()

    // Dragonborn, Halfling and SRD Species are SRD 5.2.1: skipped. Old Elf's
    // newer printing, Elf, is present: reprinted (MYDND-294).
    await expect(importSpecies(vault, 'races.json', DEFAULT_NOTE_FOLDERS)).resolves.toEqual({
      imported: 1,
      updated: 0,
      skipped: 3,
      reprinted: 1,
    })
    expect(vault.created).toEqual(['Homebrew/5etools/species/elf.md'])
  })

  it('writes notes to the configured species folder', async () => {
    const created: string[] = []
    const vault: SpeciesVault = {
      exists: async () => false,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () =>
        JSON.stringify({
          race: [
            {
              name: 'Tiefling',
              source: 'XPHB',
              creatureTypes: ['humanoid'],
              size: ['M'],
              speed: 30,
              darkvision: 60,
              entries: [
                {
                  type: 'entries',
                  name: 'Darkvision',
                  entries: ['You have Darkvision with a range of 60 feet.'],
                },
              ],
            },
            {
              name: "Dwarf (Hill)",
              source: 'PHB',
              size: ['M'],
              speed: 25,
              ability: [{ con: 2, wis: 1 }],
              entries: [],
            },
          ],
        }),
      create: async path => {
        created.push(path)
      },
    }

    const result = await importSpecies(vault, 'races.json', DEFAULT_NOTE_FOLDERS)
    expect(result).toEqual({ imported: 2, updated: 0, skipped: 0, reprinted: 0 })
    expect(created).toEqual([
      'Homebrew/5etools/species/tiefling.md',
      'Homebrew/5etools/species/dwarf-hill.md',
    ])
  })

  it('skips a note whose file already exists', async () => {
    const existing = 'Homebrew/5etools/species/tiefling.md'
    const created: string[] = []
    const vault: SpeciesVault = {
      exists: async path => path === existing,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () =>
        JSON.stringify({
          race: [
            { name: 'Tiefling', source: 'XPHB', size: ['M'], speed: 30, entries: [] },
            { name: 'Gnome', source: 'PHB', size: ['S'], speed: 25, entries: [] },
          ],
        }),
      create: async path => {
        created.push(path)
      },
    }

    const result = await importSpecies(vault, 'races.json', DEFAULT_NOTE_FOLDERS)
    expect(result).toEqual({ imported: 1, updated: 0, skipped: 1, reprinted: 0 })
    expect(created).toEqual(['Homebrew/5etools/species/gnome.md'])
  })
})
