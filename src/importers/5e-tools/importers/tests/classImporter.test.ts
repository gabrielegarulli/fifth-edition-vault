import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTE_FOLDERS } from '../../../../platform'
import { FiveEToolsImportCoordinator } from '../../importCoordinator'
import { importClasses, type ClassVault } from '../classImporter'

class MemoryClassVault implements ClassVault {
  async process(): Promise<void> {
    throw new Error('no update expected')
  }

  readonly files = new Map<string, string>()

  constructor(private readonly jsonData: Record<string, unknown>, initialFiles: Record<string, string> = {}) {
    for (const [path, content] of Object.entries(initialFiles)) {
      this.files.set(path, content)
    }
  }

  async exists(path: string): Promise<boolean> {
    return (
      path === 'class-paladin.json' ||
      path === 'class-monk.json' ||
      path === 'class-artificer.json' ||
      this.files.has(path)
    )
  }

  async list(): Promise<{ files: string[]; folders: string[] }> {
    return { files: [], folders: [] }
  }

  async read(path: string): Promise<string> {
    return this.files.get(path) ?? JSON.stringify(this.jsonData)
  }

  async create(path: string, content: string): Promise<void> {
    this.files.set(path, content)
  }
}

describe('class / subclass importer', () => {
  it('skips base class, reprinted, srd52, and _copy records while importing current subclasses', async () => {
    const vault = new MemoryClassVault({
      class: [
        { name: 'Paladin', source: 'XPHB', srd52: true, subclassTitle: 'Paladin Subclass' },
        { name: 'Paladin', source: 'PHB', reprintedAs: ['Paladin|XPHB'], subclassTitle: 'Sacred Oath' },
      ],
      subclass: [
        {
          name: 'Oath of Devotion',
          shortName: 'Devotion',
          source: 'PHB',
          className: 'Paladin',
          classSource: 'PHB',
          reprintedAs: ['Devotion|Paladin|XPHB|XPHB'],
          subclassFeatures: ['Oath of Devotion|Paladin||Devotion||3'],
        },
        {
          name: 'Oath of Devotion',
          shortName: 'Devotion',
          source: 'PHB',
          className: 'Paladin',
          classSource: 'XPHB',
          _copy: { name: 'Oath of Devotion', source: 'PHB', className: 'Paladin', classSource: 'PHB', _preserve: { reprintedAs: true } },
        },
        {
          name: 'Oath of Devotion',
          shortName: 'Devotion',
          source: 'XPHB',
          className: 'Paladin',
          classSource: 'XPHB',
          srd52: true,
          subclassFeatures: ['Oath of Devotion|Paladin|XPHB|Devotion|XPHB|3'],
        },
        {
          name: 'Oath of Conquest',
          shortName: 'Conquest',
          source: 'XGE',
          className: 'Paladin',
          classSource: 'PHB',
          subclassFeatures: ['Oath of Conquest|Paladin||Conquest|XGE|3'],
        },
        {
          name: 'Oath of Conquest',
          shortName: 'Conquest',
          source: 'XGE',
          className: 'Paladin',
          classSource: 'XPHB',
          _copy: { name: 'Oath of Conquest', source: 'XGE', className: 'Paladin', classSource: 'PHB' },
        },
        {
          name: 'Oath of the Noble Genies',
          shortName: 'Noble Genies',
          source: 'FRHoF',
          className: 'Paladin',
          classSource: 'XPHB',
          subclassFeatures: ['Oath of the Noble Genies|Paladin|XPHB|Noble Genies|FRHoF|3|FRHoF'],
        },
      ],
      subclassFeature: [
        {
          name: 'Oath of Conquest',
          source: 'XGE',
          className: 'Paladin',
          classSource: 'PHB',
          subclassShortName: 'Conquest',
          subclassSource: 'XGE',
          level: 3,
          entries: ['Seek glory in battle.'],
        },
        {
          name: 'Oath of the Noble Genies',
          source: 'FRHoF',
          className: 'Paladin',
          classSource: 'XPHB',
          subclassShortName: 'Noble Genies',
          subclassSource: 'FRHoF',
          level: 3,
          entries: ['Revere the Elemental Planes.'],
        },
      ],
    })

    const report = await importClasses(vault, 'class-paladin.json', DEFAULT_NOTE_FOLDERS)

    // Oath of Devotion (PHB) filtered by isCurrentRecord (reprintedAs).
    // Paladin (PHB) filtered by isCurrentRecord (reprintedAs).
    // Paladin (XPHB, srd52), Oath of Devotion (_copy), Oath of Devotion (srd52), Oath of Conquest (_copy) => 4 skipped.
    // Oath of Conquest (XGE) and Oath of the Noble Genies (FRHoF) => 2 imported.
    // Paladin (PHB), Oath of Devotion (PHB) and its copy for the XPHB Paladin,
    // which preserves `reprintedAs`, are reprinted: their XPHB printings are
    // loaded. Paladin (XPHB) and Oath of Devotion (XPHB) are SRD 5.2.1. The
    // Oath of Conquest copy resolves to the same note as its original: skipped.
    expect(report).toEqual({ imported: 2, updated: 0, skipped: 3, reprinted: 3 })
    expect([...vault.files.keys()].sort()).toEqual([
      'Homebrew/5etools/subclasses/paladin-oath-of-conquest.md',
      'Homebrew/5etools/subclasses/paladin-oath-of-the-noble-genies.md',
    ])
    expect(vault.files.get('Homebrew/5etools/subclasses/paladin-oath-of-conquest.md')).toContain('subclass_title: "Sacred Oath"')
    expect(vault.files.get('Homebrew/5etools/subclasses/paladin-oath-of-the-noble-genies.md')).toContain(
      'subclass_title: "Paladin Subclass"',
    )
  })

  it('skips existing subclass notes on re-import', async () => {
    const vault = new MemoryClassVault(
      {
        class: [{ name: 'Monk', source: 'XPHB', srd52: true, subclassTitle: 'Monk Subclass' }],
        subclass: [
          {
            name: 'Warrior of Mercy',
            shortName: 'Mercy',
            source: 'XPHB',
            className: 'Monk',
            classSource: 'XPHB',
            subclassFeatures: ['Warrior of Mercy|Monk|XPHB|Mercy|XPHB|3'],
          },
        ],
        subclassFeature: [],
      },
      { 'Homebrew/5etools/subclasses/monk-warrior-of-mercy.md': 'existing' },
    )

    const report = await importClasses(vault, 'class-monk.json', DEFAULT_NOTE_FOLDERS)
    expect(report).toEqual({ imported: 0, updated: 0, skipped: 2, reprinted: 0 })
    expect(vault.files.get('Homebrew/5etools/subclasses/monk-warrior-of-mercy.md')).toBe('existing')
  })

  it('imports subclasses through FiveEToolsImportCoordinator with auto-detected category', async () => {
    const vault = new MemoryClassVault({
      class: [{ name: 'Monk', source: 'XPHB', subclassTitle: 'Monk Subclass' }],
      subclass: [
        {
          name: 'Warrior of Shadow',
          shortName: 'Shadow',
          source: 'XPHB',
          className: 'Monk',
          classSource: 'XPHB',
          additionalSpells: [
            {
              known: { '3': ['minor illusion|xphb#c'] },
              innate: { '3': { resource: { '1': ['darkness|xphb'] } } },
              resourceName: 'Focus Point',
              ability: 'wis',
            },
          ],
          subclassFeatures: ['Warrior of Shadow|Monk|XPHB|Shadow|XPHB|3'],
        },
      ],
      subclassFeature: [
        {
          name: 'Warrior of Shadow',
          source: 'XPHB',
          className: 'Monk',
          classSource: 'XPHB',
          subclassShortName: 'Shadow',
          subclassSource: 'XPHB',
          level: 3,
          entries: ['Practice stealth and subterfuge.'],
        },
      ],
    })
    const notices: string[] = []

    const report = await new FiveEToolsImportCoordinator(vault, msg => notices.push(msg)).import('class-monk.json')

    expect(report).toEqual({ files: 1, records: 2, imported: 2, updated: 0, skipped: 0, reprinted: 0, unresolved: 0 })
    expect(vault.files.has('Homebrew/5etools/classes/monk.md')).toBe(true)
    expect(vault.files.has('Homebrew/5etools/subclasses/monk-warrior-of-shadow.md')).toBe(true)
    expect(notices).toEqual(['5etools import: 2 notes written, from 1 JSON file.'])
  })

  it('uses the class in subclass filenames to distinguish same-named subclasses', async () => {
    const data = {
      subclass: [
        { name: 'Champion', source: 'PHB', className: 'Fighter' },
        { name: 'Champion', source: 'HB', className: 'Wizard' },
      ],
    }
    const vault = new MemoryClassVault(data)

    const report = await importClasses(vault, data, DEFAULT_NOTE_FOLDERS)

    expect(report).toEqual({ imported: 2, updated: 0, skipped: 0, reprinted: 0 })
    expect([...vault.files.keys()].sort()).toEqual([
      'Homebrew/5etools/subclasses/fighter-champion.md',
      'Homebrew/5etools/subclasses/wizard-champion.md',
    ])
  })

  it('imports non-SRD classes (Artificer) and their subclasses into separate folders and skips existing class notes', async () => {
    const data = {
      class: [
        { name: 'Artificer', source: 'TCE', reprintedAs: ['Artificer|EFA'], hd: { number: 1, faces: 8 }, proficiency: ['con', 'int'] },
        {
          name: 'Artificer',
          source: 'EFA',
          hd: { number: 1, faces: 8 },
          proficiency: ['con', 'int'],
          spellcastingAbility: 'int',
          casterProgression: 'artificer',
          classFeatures: ['Spellcasting|Artificer|EFA|1|EFA'],
          subclassTitle: 'Artificer Subclass',
        },
      ],
      subclass: [
        {
          name: 'Cartographer',
          shortName: 'Cartographer',
          source: 'EFA',
          className: 'Artificer',
          classSource: 'EFA',
          subclassFeatures: ['Cartographer|Artificer|EFA|Cartographer|EFA|3|EFA'],
        },
      ],
      classFeature: [
        {
          name: 'Spellcasting',
          source: 'EFA',
          className: 'Artificer',
          classSource: 'EFA',
          level: 1,
          entries: ['Channel magical energy through objects.'],
        },
      ],
      subclassFeature: [
        {
          name: 'Cartographer',
          source: 'EFA',
          className: 'Artificer',
          classSource: 'EFA',
          subclassShortName: 'Cartographer',
          subclassSource: 'EFA',
          level: 3,
          entries: ['Chart advantageous courses through turmoil.'],
        },
      ],
    }

    const vault = new MemoryClassVault(data)
    const first = await importClasses(vault, 'class-artificer.json', DEFAULT_NOTE_FOLDERS)

    expect(first).toEqual({ imported: 2, updated: 0, skipped: 0, reprinted: 1 })
    expect([...vault.files.keys()].sort()).toEqual([
      'Homebrew/5etools/classes/artificer.md',
      'Homebrew/5etools/subclasses/artificer-cartographer.md',
    ])
    expect(vault.files.get('Homebrew/5etools/classes/artificer.md')).toContain('```vault-class')

    const second = await importClasses(vault, 'class-artificer.json', DEFAULT_NOTE_FOLDERS)
    expect(second).toEqual({ imported: 0, updated: 0, skipped: 2, reprinted: 1 })
  })
})
