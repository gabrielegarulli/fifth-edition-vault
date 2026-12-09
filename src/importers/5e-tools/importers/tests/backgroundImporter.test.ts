import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTE_FOLDERS } from '../../../../platform'
import { importBackgrounds, type BackgroundVault } from '../backgroundImporter'

class FixtureVault implements BackgroundVault {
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
      background: [
        {
          name: 'Acolyte',
          source: 'XPHB',
          ability: [{ choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [2, 1] } } }],
          feats: [{ 'magic initiate; cleric|xphb': true }],
          skillProficiencies: [{ insight: true, religion: true }],
          entries: [],
        },
        {
          name: 'Old Background',
          source: 'PHB',
          reprintedAs: ['Old Background|XPHB'],
          skillProficiencies: [{ insight: true }],
          entries: [],
        },
        {
          name: 'Old Background',
          source: 'XPHB',
          entries: [],
        },
        {
          name: 'SRD Background',
          source: 'srd52',
          skillProficiencies: [{ insight: true }],
          entries: [],
        },
        {
          name: 'SRD Bool Background',
          source: 'XPHB',
          srd52: true,
          skillProficiencies: [{ insight: true }],
          entries: [],
        },
      ],
    })
  }

  async create(path: string): Promise<void> {
    this.created.push(path)
  }
}

describe('background importer', () => {
  it('skips reprinted and srd52 records while importing current backgrounds', async () => {
    const vault = new FixtureVault()

    // A reprint is dropped only when its newer printing is present (MYDND-294).
    await expect(importBackgrounds(vault, 'backgrounds.json', DEFAULT_NOTE_FOLDERS)).resolves.toEqual({
      imported: 2,
      updated: 0,
      skipped: 2,
      reprinted: 1,
    })
    expect(vault.created).toEqual(['Homebrew/5etools/backgrounds/acolyte.md', 'Homebrew/5etools/backgrounds/old-background.md'])
  })

  it('writes notes to the configured backgrounds folder', async () => {
    const created: string[] = []
    const vault: BackgroundVault = {
      exists: async () => false,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () =>
        JSON.stringify({
          background: [
            {
              name: 'Guild Artisan',
              source: 'XPHB',
              ability: [{ choose: { weighted: { from: ['dex', 'int', 'wis'], weights: [2, 1] } } }],
              feats: [{ 'crafter|xphb': true }],
              skillProficiencies: [{ insight: true, persuasion: true }],
              entries: [
                {
                  type: 'list',
                  style: 'list-hang-notitle',
                  items: [
                    { type: 'item', name: 'Ability Scores:', entry: 'Dexterity, Intelligence, Wisdom' },
                    { type: 'item', name: 'Feat:', entry: 'Crafter' },
                    { type: 'item', name: 'Skill Proficiencies:', entry: 'Insight, Persuasion' },
                  ],
                },
              ],
            },
            {
              name: "Soldier's Background",
              source: 'PHB',
              skillProficiencies: [{ athletics: true, intimidation: true }],
              entries: [],
            },
          ],
        }),
      create: async path => {
        created.push(path)
      },
    }

    const result = await importBackgrounds(vault, 'backgrounds.json', DEFAULT_NOTE_FOLDERS)
    expect(result).toEqual({ imported: 2, updated: 0, skipped: 0, reprinted: 0 })
    expect(created).toEqual([
      'Homebrew/5etools/backgrounds/guild-artisan.md',
      'Homebrew/5etools/backgrounds/soldiers-background.md',
    ])
  })

  it('skips a note whose file already exists', async () => {
    const existing = 'Homebrew/5etools/backgrounds/acolyte.md'
    const created: string[] = []
    const vault: BackgroundVault = {
      exists: async path => path === existing,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: [], folders: [] }),
      read: async () =>
        JSON.stringify({
          background: [
            { name: 'Acolyte', source: 'XPHB', entries: [] },
            { name: 'Soldier', source: 'XPHB', entries: [] },
          ],
        }),
      create: async path => {
        created.push(path)
      },
    }

    const result = await importBackgrounds(vault, 'backgrounds.json', DEFAULT_NOTE_FOLDERS)
    expect(result).toEqual({ imported: 1, updated: 0, skipped: 1, reprinted: 0 })
    expect(created).toEqual(['Homebrew/5etools/backgrounds/soldier.md'])
  })
})
