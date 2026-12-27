import { describe, expect, it, vi } from 'vitest'
import { describeImport, FiveEToolsImportCoordinator, type ImportProgress } from '../importCoordinator'
import type { VaultAdapter } from '../fileHandler'
import type { WritableVault } from '../importers/entityImporter'

class Adapter implements VaultAdapter {
  async exists(path: string): Promise<boolean> {
    return path === 'spells.json'
  }
  async list(): Promise<{ files: string[]; folders: string[] }> {
    return { files: [], folders: [] }
  }
  async read(): Promise<string> {
    return '{"spell":[{"name":"Light","level":0}]}'
  }
}

class WritableAdapter extends Adapter implements WritableVault {
  readonly created: string[] = []
  async exists(path: string): Promise<boolean> {
    return path === 'spells.json'
  }
  async process(): Promise<void> {
    throw new Error('no update expected')
  }

  async create(path: string): Promise<void> {
    this.created.push(path)
  }
}

describe('5etools import pipeline', () => {
  it('reads and counts records without writing files', async () => {
    const notices: string[] = []
    const report = await new FiveEToolsImportCoordinator(new Adapter(), message => notices.push(message)).import('spells.json', 'spells')

    expect(report).toEqual({ files: 1, records: 1, imported: 0, updated: 0, skipped: 0, reprinted: 0, unresolved: 0 })
    expect(notices).toEqual(['5etools import: 0 notes written, from 1 JSON file.'])
  })

  it('emits no progress updates for a read-only adapter', async () => {
    const progress: ImportProgress[] = []
    const notices: string[] = []
    await new FiveEToolsImportCoordinator(new Adapter(), message => notices.push(message)).import(
      'spells.json',
      'spells',
      p => progress.push(p),
    )

    expect(progress).toEqual([])
    expect(notices).toEqual(['5etools import: 0 notes written, from 1 JSON file.'])
  })

  it('emits per-file progress updates for a writable adapter and only overall notice at the end', async () => {
    const progress: ImportProgress[] = []
    const notices: string[] = []
    const adapter = new WritableAdapter()
    await new FiveEToolsImportCoordinator(adapter, message => notices.push(message)).import(
      'spells.json',
      'spells',
      p => progress.push(p),
    )

    expect(progress).toEqual([
      { file: 'spells.json', current: 0, total: 1 },
      { file: 'spells.json', current: 1, total: 1 },
    ])
    expect(notices).toEqual(['5etools import: 1 note written, from 1 JSON file.'])
  })

  it('reports what it wrote and what it skipped: an SRD 5.2.1 record, and a name whose note exists', async () => {
    const files: Record<string, string> = {
      'spells.json': JSON.stringify({
        spell: [
          { name: 'Light', level: 0, source: 'XPHB' },
          { name: 'Fire Bolt', level: 0, source: 'XPHB', srd52: true },
          { name: 'Mage Hand', level: 0, source: 'XPHB' },
        ],
      }),
      'Homebrew/5etools/spells/mage-hand.md': '',
    }
    const created: string[] = []
    const adapter: WritableVault = {
      exists: async path => path in files,
      list: async () => ({ files: [], folders: [] }),
      read: async path => files[path],
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }
    const notices: string[] = []

    const report = await new FiveEToolsImportCoordinator(adapter, message => notices.push(message)).import('spells.json', 'spells')

    expect(report).toEqual({ files: 1, records: 3, imported: 1, updated: 0, skipped: 2, reprinted: 0, unresolved: 0 })
    expect(created).toEqual(['Homebrew/5etools/spells/light.md'])
    expect(notices).toEqual([
      '5etools import: 1 note written, 2 records skipped (in SRD 5.2.1, already up to date, or a note you edited or wrote yourself is kept), from 1 JSON file.',
    ])
  })

  it('counts a reprint on its own, so every record read is accounted for, and progresses through it (MYDND-302)', async () => {
    const files: Record<string, string> = {
      'spells.json': JSON.stringify({
        spell: [
          { name: 'Light', level: 0, source: 'XPHB' },
          { name: 'Fire Bolt', level: 0, source: 'XPHB', srd52: true },
          { name: 'Shield', level: 1, source: 'PHB', reprintedAs: ['Shield|XPHB'] },
          { name: 'Shield', level: 1, source: 'XPHB', srd52: true },
          { name: 'Sleep', level: 1, source: 'PHB', reprintedAs: ['Sleep|XPHB'] },
          { name: 'Mage Hand', level: 0, source: 'PHB', reprintedAs: [] },
        ],
      }),
    }
    const created: string[] = []
    const adapter: WritableVault = {
      exists: async path => path in files,
      list: async () => ({ files: [], folders: [] }),
      read: async path => files[path],
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }
    const notices: string[] = []
    const progress: ImportProgress[] = []

    const report = await new FiveEToolsImportCoordinator(adapter, message => notices.push(message)).import('spells.json', 'spells', p => progress.push(p))

    // Shield's newer printing is in the file, so the 2014 one is a reprint.
    // Sleep's is not, so the 2014 Sleep is imported (MYDND-294).
    expect(report).toEqual({ files: 1, records: 6, imported: 3, updated: 0, skipped: 2, reprinted: 1, unresolved: 0 })
    expect(report.imported + report.updated + report.skipped + report.reprinted + report.unresolved).toBe(report.records)
    expect(created).toEqual(['Homebrew/5etools/spells/light.md', 'Homebrew/5etools/spells/sleep.md', 'Homebrew/5etools/spells/mage-hand.md'])
    expect(progress.at(-1)).toEqual({ file: 'spells.json', current: 6, total: 6 })
    expect(notices).toEqual([
      '5etools import: 3 notes written, 1 reprint skipped (superseded by a newer printing), 2 records skipped (in SRD 5.2.1, already up to date, or a note you edited or wrote yourself is kept), from 1 JSON file.',
    ])
  })

  it('finds a reprint\'s newer printing in another file of the import (MYDND-294)', async () => {
    const files: Record<string, string> = {
      'data/spells-phb.json': JSON.stringify({ spell: [{ name: 'Shield', level: 1, source: 'PHB', reprintedAs: ['Shield|XPHB'] }] }),
      'data/spells-xphb.json': JSON.stringify({ spell: [{ name: 'Shield', level: 1, source: 'XPHB', srd52: true }] }),
    }
    const adapter: WritableVault = {
      exists: async path => path === 'data' || path in files,
      list: async () => ({ files: Object.keys(files), folders: [] }),
      read: async path => files[path],
      process: async () => { throw new Error('no update expected') },
      create: async () => { throw new Error('no note expected') },
    }

    const report = await new FiveEToolsImportCoordinator(adapter).import('data')

    expect(report).toMatchObject({ records: 2, imported: 0, skipped: 1, reprinted: 1 })
  })

  it('says how many notes a re-import updated (MYDND-294)', () => {
    expect(describeImport({ files: 2, records: 9, imported: 1, updated: 3, skipped: 5, reprinted: 0, unresolved: 0 })).toBe(
      '5etools import: 1 note written, 3 notes updated, 5 records skipped (in SRD 5.2.1, already up to date, or a note you edited or wrote yourself is kept), from 2 JSON files.',
    )
  })

  it('resolves a copy whose base is in another file, joins spell classes, and counts an unresolvable copy (MYDND-291)', async () => {
    const files: Record<string, string> = {
      'data/bestiary/bestiary-xmm.json': JSON.stringify({
        monster: [
          { name: 'Goblin Boss', source: 'XMM', _copy: { name: 'Goblin', source: 'MM', _mod: { '*': { mode: 'replaceTxt', replace: 'the goblin', with: 'the boss', flags: 'i' } } } },
          { name: 'Lost Copy', source: 'XMM', _copy: { name: 'Missing', source: 'MM' } },
        ],
      }),
      'data/bestiary/bestiary-mm.json': JSON.stringify({
        monster: [{ name: 'Goblin', source: 'MM', cr: '1/4', str: 8, trait: [{ name: 'Nimble', entries: ['The goblin hides.'] }] }],
      }),
      'data/spells/spells-xphb.json': JSON.stringify({ spell: [{ name: 'Acid Splash', source: 'XPHB', level: 0 }] }),
      'data/spells/sources.json': JSON.stringify({ XPHB: { 'Acid Splash': { class: [{ name: 'Wizard', source: 'XPHB' }] } } }),
    }
    const written = new Map<string, string>()
    const folders = ['data', 'data/bestiary', 'data/spells']
    const adapter: WritableVault = {
      exists: async path => folders.includes(path) || path in files || written.has(path),
      list: async path => ({
        files: Object.keys(files).filter(file => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/')),
        folders: folders.filter(folder => folder.startsWith(`${path}/`) && !folder.slice(path.length + 1).includes('/')),
      }),
      read: async path => files[path],
      process: async () => { throw new Error('no update expected') },
      create: async (path, content) => {
        written.set(path, content)
      },
    }
    const notices: string[] = []
    const report = await new FiveEToolsImportCoordinator(adapter, message => notices.push(message)).import('data')

    expect(report).toEqual({ files: 4, records: 4, imported: 3, updated: 0, skipped: 0, reprinted: 0, unresolved: 1 })
    const boss = written.get('Homebrew/5etools/bestiary/goblin-boss.md') ?? ''
    expect(boss).toContain('title: "Goblin Boss"')
    expect(boss).toContain('the boss hides.')
    expect([...written.keys()]).not.toContain('Homebrew/5etools/bestiary/lost-copy.md')
    expect(written.get('Homebrew/5etools/spells/acid-splash.md')).toContain('Wizard')
    expect(notices).toEqual([
      '5etools import: 3 notes written, 1 copy not written (the record it copies is not in the imported files), from 4 JSON files.',
    ])
  })

  it('reads each file only once during import and skips unrecognized folder JSON', async () => {
    const files: Record<string, string> = {
      'data/spells.json': '{"spell":[{"name":"Light","level":0}]}',
      'data/fluff.json': '{"fluff":[{"name":"Ignore"}]}',
    }
    const created: string[] = []
    const adapter: WritableVault = {
      exists: async path => path === 'data' || path in files,
      list: async () => ({ files: Object.keys(files), folders: [] }),
      read: async path => files[path],
      process: async () => { throw new Error('no update expected') },
      create: async path => {
        created.push(path)
      },
    }
    const readSpy = vi.spyOn(adapter, 'read')

    const report = await new FiveEToolsImportCoordinator(adapter).import('data')

    expect(report).toEqual({ files: 1, records: 1, imported: 1, updated: 0, skipped: 0, reprinted: 0, unresolved: 0 })
    expect(created).toEqual(['Homebrew/5etools/spells/light.md'])
    expect(readSpy).toHaveBeenCalledTimes(2)
    expect(readSpy).toHaveBeenNthCalledWith(1, 'data/spells.json')
    expect(readSpy).toHaveBeenNthCalledWith(2, 'data/fluff.json')
  })

  it('shares itemGroup and itemEntry definitions across item JSON files in a folder', async () => {
    const files: Record<string, string> = {
      'data/items.json': JSON.stringify({
        item: [],
        itemGroup: [
          {
            name: 'Armor of Resistance',
            source: 'XDMG',
            entries: ['You have Resistance to one damage type while you wear this armor.'],
          },
        ],
      }),
      'data/magicvariants.json': JSON.stringify({
        magicvariant: [
          {
            name: 'Armor of Acid Resistance',
            type: 'GV|XDMG',
            requires: [{ type: 'LA|XPHB' }],
            inherits: {
              source: 'XDMG',
              rarity: 'rare',
              reqAttune: true,
              entries: ['{#itemEntry Armor of Resistance|XDMG}'],
            },
          },
        ],
      }),
    }
    const created: Record<string, string> = {}
    const adapter: WritableVault = {
      exists: async path => path === 'data' || path in files || path in created,
      process: async () => { throw new Error('no update expected') },
      list: async () => ({ files: ['data/magicvariants.json', 'data/items.json'], folders: [] }),
      read: async path => files[path],
      create: async (path, content) => {
        created[path] = content
      },
    }

    const report = await new FiveEToolsImportCoordinator(adapter).import('data')

    // The item group is written too, as a variant group (MYDND-292).
    expect(report.imported).toBe(2)
    expect(created['Homebrew/5etools/magic-items/armor-of-acid-resistance.md']).toContain(
      'You have Resistance to one damage type while you wear this armor.',
    )
  })
})

// MYDND-292: an itemGroup record is written, as a variant group.
describe('5etools import pipeline: item groups', () => {
  it('writes itemGroup records beside items, tagged variant-group', async () => {
    const written = new Map<string, string>()
    const adapter: WritableVault = {
      exists: async path => path === 'items.json',
      list: async () => ({ files: [], folders: [] }),
      read: async () => JSON.stringify({
        item: [{ name: 'Torch', source: 'XPHB', type: 'G|XPHB', rarity: 'none' }],
        itemGroup: [{ name: 'Armor of Resistance', source: 'XDMG', type: 'GV|XDMG', rarity: 'rare', reqAttune: true, items: ['Armor of Resistance (Plate)|XDMG'], entries: ['Resistance.'] }],
      }),
      process: async () => { throw new Error('no update expected') },
      create: async (path, content) => { written.set(path, content) },
    }
    const report = await new FiveEToolsImportCoordinator(adapter, () => {}).import('items.json', 'items')

    expect(report.records).toBe(2)
    expect(report.imported).toBe(2)
    const group = [...written.entries()].find(([path]) => path.endsWith('armor-of-resistance.md'))?.[1] ?? ''
    expect(group).toContain('- "variant-group"')
    const torch = [...written.entries()].find(([path]) => path.endsWith('torch.md'))?.[1] ?? ''
    expect(torch).not.toContain('variant-group')
    expect(group).not.toContain('__itemGroup')
  })
})

describe('5etools import pipeline: conditions and diseases (MYDND-330)', () => {
  it('writes a condition into conditions and a disease into diseases, from the one file', async () => {
    const files: Record<string, string> = {
      'conditionsdiseases.json': JSON.stringify({
        condition: [{ name: 'Smouldering', source: 'XPHB', entries: ['You smoulder.'] }],
        disease: [{ name: 'Ashlung', source: 'XDMG', type: 'Magical Contagion', entries: ['You cough.'] }],
        status: [{ name: 'Surprised', source: 'XPHB', entries: ['You are surprised.'] }],
      }),
    }
    const adapter: WritableVault = {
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
    const report = await new FiveEToolsImportCoordinator(adapter).import('conditionsdiseases.json')

    expect(report).toMatchObject({ records: 2, imported: 2 })
    expect(files['Homebrew/5etools/conditions/smouldering.md']).toContain('type: "condition"')
    expect(files['Homebrew/5etools/diseases/ashlung.md']).toContain('type: "disease"')
    expect(files['Homebrew/5etools/diseases/ashlung.md']).toContain('disease_type: "Magical Contagion"')
  })

  it('reads optionalfeatures.json as optional features', async () => {
    const files: Record<string, string> = {
      'optionalfeatures.json': JSON.stringify({ optionalfeature: [{ name: 'Lantern Gaze', source: 'XPHB', featureType: ['EI'], entries: ['Glow.'] }] }),
    }
    const adapter: WritableVault = {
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
    expect(await new FiveEToolsImportCoordinator(adapter).import('optionalfeatures.json')).toMatchObject({ records: 1, imported: 1 })
    expect(Object.keys(files)).toContain('Homebrew/5etools/optional-features/lantern-gaze.md')
  })

  it("labels a homebrew book's own feature types from its file's _meta", async () => {
    const files: Record<string, string> = {
      'brew.json': JSON.stringify({
        _meta: { optionalFeatureTypes: { 'KT:OR': 'Order Talent' } },
        optionalfeature: [{ name: 'Iron Oath', source: 'KT', featureType: ['KT:OR', 'EI'], entries: ['Swear.'] }],
      }),
    }
    const adapter: WritableVault = {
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
    await new FiveEToolsImportCoordinator(adapter).import('brew.json')
    const note = files['Homebrew/5etools/optional-features/iron-oath.md']
    expect(note).toContain('kind: "Order Talent · Eldritch Invocation"')
    expect(note).not.toContain('__featureTypeLabels')
  })
})

describe('records an importer looks up (MYDND-451)', () => {
  /** A data folder in memory, and what the import wrote beside it. */
  function folder(files: Record<string, unknown>) {
    const written: Record<string, string> = {}
    const texts = Object.fromEntries(Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]))
    const vault: WritableVault = {
      exists: async path => path === 'data' || path in texts || path in written,
      list: async () => ({ files: Object.keys(texts), folders: [] }),
      read: async path => written[path] ?? texts[path],
      process: async () => { throw new Error('no update expected') },
      create: async (path, content) => { written[path] = content },
    }
    return { vault, written }
  }
  const feature = { name: 'Far Sight', source: 'ZZZ', className: 'Seer', classSource: 'ZZZ', subclassShortName: 'Star', subclassSource: 'ZZZ', level: 3 }
  const seer = {
    class: [{ name: 'Seer', source: 'ZZZ', hd: { number: 1, faces: 6 } }],
    subclass: [{ name: 'Star Seer', shortName: 'Star', source: 'ZZZ', className: 'Seer', classSource: 'ZZZ', subclassFeatures: ['Far Sight|Seer|ZZZ|Star|ZZZ|3'] }],
  }
  const NOTE = 'Homebrew/5etools/subclasses/seer-star-seer.md'

  it('resolves a subclass feature that is itself a copy', async () => {
    const { vault, written } = folder({
      'data/class-seer.json': {
        ...seer,
        subclassFeature: [
          { ...feature, name: 'Old Sight', entries: ['You see for miles.'] },
          { ...feature, _copy: { ...feature, name: 'Old Sight' } },
        ],
      },
    })
    await new FiveEToolsImportCoordinator(vault).import('data')
    expect(written[NOTE]).toContain('You see for miles.')
  })

  it("keeps a feature's text when Foundry's file names it too", async () => {
    const { vault, written } = folder({
      'data/class-seer.json': { ...seer, subclassFeature: [{ ...feature, entries: ['You see for miles.'] }] },
      'data/foundry.json': { class: [{ name: 'Oracle', source: 'ZZZ', advancement: [] }], subclassFeature: [{ ...feature, effects: [] }] },
    })
    await new FiveEToolsImportCoordinator(vault).import('data')
    expect(written[NOTE]).toContain('You see for miles.')
    expect(Object.keys(written).filter(path => path.includes('oracle'))).toEqual([])
  })
})

describe('the edition each note states (MYDND-477)', () => {
  /** Imports `target` from these files and answers each note's `edition`, by slug. */
  async function editions(files: Record<string, unknown>, target: string) {
    const written: Record<string, string> = {}
    const notices: string[] = []
    const folders = new Set(Object.keys(files).flatMap(path => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))
    const adapter: WritableVault = {
      exists: async path => path in files || folders.has(path),
      list: async folder => ({
        files: Object.keys(files).filter(path => path.slice(0, path.lastIndexOf('/')) === folder),
        folders: [...folders].filter(path => path.includes('/') && path.slice(0, path.lastIndexOf('/')) === folder),
      }),
      read: async path => typeof files[path] === 'string' ? files[path] : JSON.stringify(files[path]),
      process: async () => { throw new Error('no update expected') },
      create: async (path, content) => { written[path] = content },
    }
    const report = await new FiveEToolsImportCoordinator(adapter, message => notices.push(message)).import(target)
    const bySlug = Object.fromEntries(Object.entries(written).map(([path, text]) => [
      path.split('/').pop()?.replace('.md', ''), /^edition: "(.*)"$/m.exec(text)?.[1],
    ]))
    return { bySlug, report, notice: notices[0], written }
  }
  const spell = (name: string, source: string, extra: object = {}) => ({ name, source, level: 1, school: 'V', entries: ['Text.'], ...extra })
  const books = { book: [{ source: 'NEW', published: '2027-01-05' }, { source: 'OLD', published: '2016-01-05' }] }

  it('comes from books.json inside the imported folder, or from adventures.json', async () => {
    const { bySlug, report } = await editions({
      'data/books.json': books,
      'data/adventures.json': { adventure: [{ source: 'NEWADV', published: '2027-02-05' }] },
      'data/spells/spells.json': { spell: [spell('A', 'New'), spell('B', 'Old'), spell('C', 'NewAdv')] },
    }, 'data')
    expect(bySlug).toEqual({ a: '5.5e', b: '5.0e', c: '5.5e' })
    expect(report.unknownBooks).toBeUndefined()
  })

  it.each(['5etools/data/books.json', '5etools/books.json', 'books.json'])('comes from %s, above the folder or the file imported', async at => {
    const files = { [at]: books, '5etools/data/spells/spells.json': { spell: [spell('A', 'New')] } }
    expect((await editions(files, '5etools/data/spells')).bySlug).toEqual({ a: '5.5e' })
    expect((await editions(files, '5etools/data/spells/spells.json')).bySlug).toEqual({ a: '5.5e' })
  })

  it('comes from the built-in lists when the dates cannot be read', async () => {
    const { bySlug, report } = await editions({ 'data/books.json': '{ not json', 'data/spells.json': { spell: [spell('A', 'WoW'), spell('B', 'PHB')] } }, 'data')
    expect(bySlug).toEqual({ a: '5.5e', b: '5.0e' })
    expect(report.unknownBooks).toBeUndefined()
  })

  it("comes from a homebrew file's _meta, and a record's own mark comes before it", async () => {
    const { bySlug, report } = await editions({
      'brew/new.json': { _meta: { edition: 'one' }, spell: [spell('A', 'HB1'), spell('B', 'HB1', { edition: 'classic' })] },
      'brew/old.json': { _meta: { edition: 'classic' }, spell: [spell('C', 'HB2')] },
    }, 'brew')
    expect(bySlug).toEqual({ a: '5.5e', b: '5.0e', c: '5.0e' })
    expect(report.unknownBooks).toBeUndefined()
  })

  it("is a copy's own book's, not the mark of the older record it copies", async () => {
    const { bySlug } = await editions({
      'data/spells.json': { spell: [spell('A', 'PHB', { edition: 'classic' }), { name: 'B', source: 'AU', _copy: { name: 'A', source: 'PHB' } }] },
    }, 'data')
    expect(bySlug).toEqual({ a: '5.0e', b: '5.5e' })
  })

  it('names a book nothing places in the Notice, once, and still writes 5.0e', async () => {
    const { bySlug, report, notice } = await editions({ 'data/spells.json': { spell: [spell('A', 'Mystery'), spell('B', 'Mystery'), spell('C', 'XPHB'), { name: 'D', level: 0 }] } }, 'data')
    expect(bySlug).toEqual({ a: '5.0e', b: '5.0e', c: '5.5e', d: '5.0e' })
    expect(report.unknownBooks).toEqual(['Mystery'])
    expect(notice).toContain('Edition not known, so marked 5.0e (2014 rules): Mystery.')
  })

  it('names five unknown books and counts the rest', async () => {
    const { notice } = await editions({ 'data/spells.json': { spell: ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7'].map(source => spell(source, source)) } }, 'data')
    expect(notice).toContain('U1, U2, U3, U4, U5 and 2 more.')
  })

  it('reaches every kind of note, and the class fence', async () => {
    const at = { source: 'NEW' }
    const { bySlug, written, report } = await editions({
      'data/books.json': books,
      'data/all.json': {
        spell: [spell('Spell', 'NEW')],
        monster: [{ name: 'Monster', ...at }],
        baseitem: [
          { name: 'Weapon', ...at, type: 'M', weapon: true, weaponCategory: 'simple', dmg1: '1d4', dmgType: 'P' },
          { name: 'Armor', ...at, type: 'LA', armor: true, ac: 11 }, { name: 'Shield', ...at, type: 'S', ac: 2 },
          { name: 'Tool', ...at, type: 'AT' }, { name: 'Gear', ...at, type: 'G' }, { name: 'Other', ...at, type: 'TG' },
        ],
        item: [{ name: 'Magic', ...at, rarity: 'rare', wondrous: true, entries: ['Text.'] }],
        feat: [{ name: 'Feat', ...at, entries: ['Text.'] }],
        condition: [{ name: 'Condition', ...at, entries: ['Text.'] }],
        disease: [{ name: 'Disease', ...at, entries: ['Text.'] }],
        optionalfeature: [{ name: 'Option', ...at, featureType: ['EI'], entries: ['Text.'] }],
        language: [{ name: 'Language', ...at, entries: ['Text.'] }],
        background: [{ name: 'Background', ...at, entries: ['Text.'] }],
        race: [{ name: 'Species', ...at, size: ['M'], speed: 30, entries: ['Text.'] }],
        class: [{ name: 'Class', ...at, hd: { number: 1, faces: 8 }, proficiency: ['str', 'con'], classFeatures: [] }],
        subclass: [{ name: 'Path', shortName: 'Path', ...at, className: 'Class', classSource: 'NEW', subclassFeatures: [] }],
      },
    }, 'data')
    expect(report.imported).toBe(17)
    expect(Object.entries(bySlug).filter(([, edition]) => edition !== '5.5e')).toEqual([])
    expect(written['Homebrew/5etools/classes/class.md'].match(/^edition: "5\.5e"$/gm)).toHaveLength(2)
  })
})
