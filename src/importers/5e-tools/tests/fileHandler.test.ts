import { describe, expect, it, vi } from 'vitest'
import { collectImportPaths, readImportFile, type VaultAdapter } from '../fileHandler'

class FixtureAdapter implements VaultAdapter {
  constructor(private readonly files: Record<string, string>, private readonly folders: string[]) {}

  async exists(path: string): Promise<boolean> {
    return path in this.files || this.folders.includes(path)
  }

  async list(path: string) {
    const prefix = path ? `${path}/` : ''
    return {
      files: Object.keys(this.files).filter(file => file.startsWith(prefix) && !file.slice(prefix.length).includes('/')),
      folders: this.folders.filter(folder => folder.startsWith(prefix) && !folder.slice(prefix.length).includes('/')),
    }
  }

  async read(path: string): Promise<string> {
    return this.files[path]
  }
}

describe('5etools file handling', () => {
  it('collects JSON paths in directories without reading file contents', async () => {
    const adapter = new FixtureAdapter(
      {
        'data/spells/spells.json': '{"spell":[{"name":"Light"}]}',
        'data/spells/readme.txt': 'ignore',
        'data/bestiary/monsters.json': '{"monster":[{"name":"Goblin"}]}',
      },
      ['data', 'data/spells', 'data/bestiary'],
    )
    const readSpy = vi.spyOn(adapter, 'read')

    await expect(collectImportPaths(adapter, 'data')).resolves.toEqual([
      'data/spells/spells.json',
      'data/bestiary/monsters.json',
    ])
    expect(readSpy).not.toHaveBeenCalled()
  })

  it('reads and detects category from a single JSON file in one pass', async () => {
    const adapter = new FixtureAdapter(
      {
        'data/items.json': '{"item":[{"name":"Torch"}]}',
        'data/magicvariants.json': '{"magicvariant":[{"name":"+1 Weapon"}]}',
        'data/unknown.json': '{"fluff":[{"name":"Torch"}]}',
      },
      ['data'],
    )

    await expect(readImportFile(adapter, 'data/items.json')).resolves.toEqual({
      path: 'data/items.json',
      category: 'items',
      records: [{ name: 'Torch' }],
      arrays: { item: [{ name: 'Torch' }] },
    })

    await expect(readImportFile(adapter, 'data/magicvariants.json')).resolves.toEqual({
      path: 'data/magicvariants.json',
      category: 'items',
      records: [{ name: '+1 Weapon' }],
      arrays: { magicvariant: [{ name: '+1 Weapon' }] },
    })

    await expect(readImportFile(adapter, 'data/items.json', 'items')).resolves.toEqual({
      path: 'data/items.json',
      category: 'items',
      records: [{ name: 'Torch' }],
      arrays: { item: [{ name: 'Torch' }] },
    })

    await expect(readImportFile(adapter, 'data/unknown.json')).resolves.toBeNull()
  })

  it('keeps every recognized array of a multi-array file, not just the first (MYDND-291)', async () => {
    const adapter = new FixtureAdapter(
      {
        'data/items.json': JSON.stringify({ _meta: {}, item: [{ name: 'Torch' }], itemGroup: [{ name: 'Arcane Focus' }] }),
        'data/races.json': JSON.stringify({ race: [{ name: 'Elf' }], subrace: [{ name: 'High', raceName: 'Elf' }] }),
        'data/class/class-wizard.json': JSON.stringify({
          class: [{ name: 'Wizard' }],
          subclass: [{ name: 'Evoker' }],
          classFeature: [{ name: 'Arcane Recovery' }],
          subclassFeature: [{ name: 'Sculpt Spells' }],
        }),
      },
      ['data', 'data/class'],
    )
    const items = await readImportFile(adapter, 'data/items.json')
    expect(items?.category).toBe('items')
    expect(items?.records).toEqual([{ name: 'Torch' }, { name: 'Arcane Focus' }])
    expect(items?.arrays).toEqual({ item: [{ name: 'Torch' }], itemGroup: [{ name: 'Arcane Focus' }] })

    const races = await readImportFile(adapter, 'data/races.json')
    expect(races).toEqual({
      path: 'data/races.json',
      category: 'species',
      records: [{ name: 'Elf' }],
      arrays: { race: [{ name: 'Elf' }], subrace: [{ name: 'High', raceName: 'Elf' }] },
    })

    const wizard = await readImportFile(adapter, 'data/class/class-wizard.json')
    expect(Object.keys(wizard?.arrays ?? {})).toEqual(['class', 'subclass', 'classFeature', 'subclassFeature'])
  })

  it('recognizes spells/sources.json by its shape', async () => {
    const sources = { XPHB: { 'Acid Splash': { class: [{ name: 'Wizard', source: 'XPHB' }] } } }
    const adapter = new FixtureAdapter({ 'data/spells/sources.json': JSON.stringify(sources) }, ['data', 'data/spells'])
    await expect(readImportFile(adapter, 'data/spells/sources.json')).resolves.toEqual({
      path: 'data/spells/sources.json',
      category: null,
      records: [],
      arrays: {},
      spellSources: sources,
    })
  })

  it('reads an explicit category from the first named array when its own key is absent', async () => {
    const adapter = new FixtureAdapter({ 'brew.json': JSON.stringify({ homebrewSpells: [{ name: 'Zap' }] }) }, [])
    const parsed = await readImportFile(adapter, 'brew.json', 'spells')
    expect(parsed?.category).toBe('spells')
    expect(parsed?.records).toEqual([{ name: 'Zap' }])
    expect(parsed?.arrays).toEqual({ spell: [{ name: 'Zap' }] })
  })

  it('rejects folders with no JSON files', async () => {
    const adapter = new FixtureAdapter({ 'data/items.txt': '{}' }, ['data'])
    await expect(collectImportPaths(adapter, 'data/items.txt')).rejects.toThrow(
      'The folder contains no recognized 5etools JSON files.',
    )
  })

  it("skips 5etools' Foundry VTT data, which reuses the real records' names (MYDND-451)", async () => {
    const adapter = new FixtureAdapter(
      { 'data/class/class-seer.json': '{}', 'data/class/foundry.json': '{}', 'data/foundry-items.json': '{}', 'data/foundryman.json': '{}' },
      ['data', 'data/class'],
    )
    await expect(collectImportPaths(adapter, 'data')).resolves.toEqual(['data/foundryman.json', 'data/class/class-seer.json'])
    await expect(collectImportPaths(adapter, 'data/class/foundry.json')).rejects.toThrow('holds Foundry VTT data')
  })
})
