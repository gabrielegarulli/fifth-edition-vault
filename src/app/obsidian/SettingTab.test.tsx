// The settings tab's one list of definitions, drawn two ways (MYDND-210):
// Obsidian 1.13+ reads `getSettingDefinitions()`, and before it `display()`
// walks the same list. A `ui` suite because the tab imports `obsidian`'s
// values; `obsidian` is the harness, with the three classes the tab draws
// with swapped for ones that record what they were asked to draw.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_LOOK, DEFAULT_NOTE_FOLDERS } from '../../platform'
import type { OnlineSettings, SettingsGroup } from '../../platform/host'
import type MyDndVaultPlugin from '../../main'

/** Whatever a control's builder calls on it, it gets the control back. */
function control(): unknown {
  const self: unknown = new Proxy(() => self, {
    get: (_, key) => (key === 'inputEl' ? { style: {} } : () => self),
  })
  return self
}

/** A text box as Obsidian's `TextComponent` is: `onChange` hears the user's typing, never `setValue`. */
class Text {
  readonly inputEl = document.createElement('input')
  setValue(value: string) {
    this.inputEl.value = value
    return this
  }
  setPlaceholder(value: string) {
    this.inputEl.placeholder = value
    return this
  }
  onChange(heard: (value: string) => unknown) {
    this.inputEl.addEventListener('input', () => heard(this.inputEl.value))
    return this
  }
}

/** Every text box drawn, by its row's name. */
let boxes = new Map<string, HTMLInputElement>()

/** What the fallback drew: a heading per group, a name per row. */
let drawn: string[] = []

/** The Obsidian a test pretends to be. 1.13 has `update()`; before it, the tab draws itself. */
let obsidianVersion = '1.13.1'
const atLeast = (version: string): boolean => {
  const [a, b] = [version, obsidianVersion].map(v => v.split('.').map(Number))
  const i = a.findIndex((n, k) => n !== b[k])
  return i === -1 || b[i] > a[i]
}

vi.mock('obsidian', async importOriginal => {
  class Setting {
    private name = ''
    setName(name: string) {
      this.name = name
      drawn.push(`row: ${name}`)
      return this
    }
    setDesc() {
      return this
    }
    addText(cb: (c: unknown) => unknown) {
      const text = new Text()
      boxes.set(this.name, text.inputEl)
      cb(text)
      return this
    }
    addToggle(cb: (c: unknown) => unknown) {
      cb(control())
      return this
    }
    addButton(cb: (c: unknown) => unknown) {
      cb(control())
      return this
    }
  }
  class SettingGroup {
    constructor(readonly containerEl: HTMLElement) {}
    setHeading(text: string) {
      drawn.push(`group: ${text}`)
      return this
    }
    addClass() {
      return this
    }
    addSetting(cb: (s: Setting) => void) {
      cb(new Setting())
      return this
    }
  }
  class PluginSettingTab {
    containerEl = Object.assign(document.createElement('div'), { empty: vi.fn() })
    constructor(readonly app: unknown) {}
  }
  return {
    ...(await importOriginal<object>()),
    Setting,
    SettingGroup,
    PluginSettingTab,
    requireApiVersion: (version: string) => atLeast(version),
  }
})

const { MyDndVaultSettingTab, drawSettingGroups } = await import('./SettingTab')

function pluginWith(edition: { online?: OnlineSettings; srdNotes?: SettingsGroup; updates?: SettingsGroup }) {
  const refreshes: (() => void)[] = []
  const plugin = {
    settings: {
      ddb: {
        folder: 'characters',
        exposeToAtlas: true,
        atlasTemplateId: '',
        tokenFolder: 'characters/portraits',
        downloadAvatar: true,
        relayUrl: '',
      },
      folders: DEFAULT_NOTE_FOLDERS,
      look: DEFAULT_LOOK,
      typeTokens: { fiend: 'bestiary/images/types/fiend.jpg' },
    },
    online: edition.online && {
      settingDefinitions: (refresh: () => void) => {
        refreshes.push(refresh)
        return edition.online
      },
    },
    srdNotes: edition.srdNotes && { settingsGroup: () => edition.srdNotes },
    updates: edition.updates && { settingsGroup: () => edition.updates },
  } as unknown as MyDndVaultPlugin
  return { tab: new MyDndVaultSettingTab({} as never, plugin), refreshes }
}

const ONLINE: OnlineSettings = {
  importRows: [{ name: 'Portrait folder', desc: 'Where portraits go.', render: () => {} }],
  webSync: { type: 'group', heading: 'Web sync', items: [{ name: 'Email', desc: 'Your email.', render: () => {} }] },
}
const SRD: SettingsGroup = {
  type: 'group',
  heading: 'SRD 5.2.1 rules notes',
  items: [{ name: 'Install or update the notes', desc: 'Writes the notes.', render: () => {} }],
}

const UPDATES: SettingsGroup = {
  type: 'group',
  heading: 'Updates',
  items: [{ name: 'Check for updates', desc: 'Once an hour.', render: () => {} }],
}

const headings = (groups: SettingsGroup[]) => groups.map(g => g.heading)

/** The clips folder row (MYDND-325): the full build's only, gone wherever `SRD_ONLY` folds to true. */
const CLIPS_ROW: string[] = []

beforeEach(() => {
  drawn = []
  boxes = new Map()
  obsidianVersion = '1.13.1'
})

describe('getSettingDefinitions', () => {
  it('gives the full build the import, its online rows and the web sign-in', () => {
    const groups = pluginWith({ online: ONLINE }).tab.getSettingDefinitions()
    expect(headings(groups)).toEqual([
      'D&D Beyond import',
      'Atlas VTT',
      'Web sync',
      'Note folders',
      'One folder at a time',
      'Monster tokens',
      'Appearance',
    ])
    expect(groups[0].items.map(r => r.name)).toEqual(['Character folder', 'Portrait folder'])
  })

  it('puts the Atlas rows in a group of their own, in both editions (MYDND-299)', () => {
    for (const edition of [{ online: ONLINE }, { srdNotes: SRD }]) {
      const group = pluginWith(edition).tab.getSettingDefinitions().find(g => g.heading === 'Atlas VTT')
      expect(group?.items.map(r => r.name)).toEqual([
        ...CLIPS_ROW,
        'Make characters linkable from Atlas VTT',
        'Atlas statblock template',
        'Apply to every character now',
      ])
    }
  })

  it('gives the SRD edition no network rows, its notes and its update check', () => {
    const groups = pluginWith({ srdNotes: SRD, updates: UPDATES }).tab.getSettingDefinitions()
    expect(headings(groups)).toEqual([
      'Characters',
      'Atlas VTT',
      'Note folders',
      'One folder at a time',
      'SRD 5.2.1 rules notes',
      'Updates',
      'Monster tokens',
      'Appearance',
    ])
  })

  it('names every row search can find, and draws every other one', () => {
    const groups = pluginWith({ online: ONLINE, srdNotes: SRD }).tab.getSettingDefinitions()
    for (const row of groups.flatMap(g => g.items)) {
      if (row.searchable === false) expect(row.desc, 'an unsearchable row is a line of text').toBeTruthy()
      else expect(row.name, JSON.stringify(row.desc)).not.toBe('')
      // What Obsidian 1.13+ keeps before drawing a group (1.15.1's `app.js`):
      // a row with none of these four is dropped, unseen (MYDND-298).
      const kept = Boolean(row.name || row.render || row.control || row.action)
      expect(kept, `dropped by 1.13: ${JSON.stringify(row.desc)}`).toBe(true)
    }
    // The fourteen rules folders are the rows a search for "folder" is for
    // (`optional-features`, MYDND-330; `languages`, MYDND-332).
    expect(groups.find(g => g.heading === 'One folder at a time')?.items.filter(r => r.name.endsWith(' folder'))).toHaveLength(14)
  })

  it('has a homebrew folder row, which saves to folders.homebrew (MYDND-234)', () => {
    const groups = pluginWith({ online: ONLINE }).tab.getSettingDefinitions()
    const row = groups.find(g => g.heading === 'Note folders')?.items.find(r => r.name === 'Homebrew folder')
    expect(row?.desc).toMatch(/tag/)
    expect(row?.aliases).toContain('homebrew')
  })

  it('has a token row for each creature type and one for the rest, in both editions (MYDND-290)', () => {
    for (const edition of [{ online: ONLINE }, { srdNotes: SRD }]) {
      const group = pluginWith(edition).tab.getSettingDefinitions().find(g => g.heading === 'Monster tokens')
      const rows = group?.items.filter(r => r.searchable !== false) ?? []
      expect(rows.map(r => r.name)).toEqual([
        'Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental', 'Fey',
        'Fiend', 'Giant', 'Humanoid', 'Monstrosity', 'Ooze', 'Plant', 'Undead', 'Other creatures',
      ])
      expect(rows.every(r => r.aliases?.includes('token'))).toBe(true)
    }
  })
})

describe('display(), before Obsidian 1.13', () => {
  it('draws exactly the definitions, in order', () => {
    const { tab } = pluginWith({ online: ONLINE, srdNotes: SRD })
    const expected = tab
      .getSettingDefinitions()
      .flatMap(g => [`group: ${g.heading}`, ...g.items.map(r => `row: ${r.name}`)])

    tab.display()

    expect(drawn).toEqual(expected)
    // Eight groups; 1 + 1 import rows, 3 Atlas (MYDND-299) and the full build's clips folder, 1 web, 5 note folders (the homebrew one
    // since MYDND-234), 1 + 14 one at a time (MYDND-330, MYDND-332), 1 SRD, 1 + 15 monster tokens
    // (MYDND-290), 2 appearance.
    expect(drawn).toHaveLength(8 + 2 + 3 + CLIPS_ROW.length + 1 + 5 + 15 + 1 + 16 + 2)
  })

  it('leaves out what is not visible', () => {
    drawSettingGroups(document.createElement('div'), [
      { type: 'group', heading: 'Hidden', visible: () => false, items: [{ name: 'A', render: () => {} }] },
      {
        type: 'group',
        heading: 'Shown',
        items: [
          { name: 'B', visible: false, render: () => {} },
          { name: 'C', render: () => {} },
        ],
      },
    ])
    expect(drawn).toEqual(['group: Shown', 'row: C'])
  })
})

// MYDND-460: each box saved, and most re-read every open pane, on every key.
describe('a text box in the tab', () => {
  it('saves when its typing is finished, not on each key, in every row that has one', () => {
    const { tab } = pluginWith({})
    const saved: unknown[] = []
    const record = (...args: unknown[]) => {
      saved.push(args)
      return Promise.resolve()
    }
    const plugin = (tab as unknown as { plugin: object }).plugin
    Object.assign(plugin, { setDdbSettings: record, setNoteFolders: record, setTypeToken: record, setClipsFolder: record })
    tab.display()
    // Character folder, the Atlas template, 4 note folders, 14 rules folders, 15 tokens and the clips folder.
    expect(boxes.size).toBe(1 + 1 + 4 + 14 + 15 + CLIPS_ROW.length)

    for (const [name, input] of boxes) {
      for (const value of ['n', 'ne', 'new']) {
        input.value = value
        input.dispatchEvent(new Event('input'))
      }
      expect(saved, `${name} saved while it was typed in`).toEqual([])
      input.dispatchEvent(new Event('blur'))
      expect(saved, `${name} on leaving it`).toHaveLength(1)
      expect(JSON.stringify(saved[0]), name).toContain('"new"')
      saved.length = 0
    }
  })
})

describe('refreshing after a sign-in or out', () => {
  it('asks Obsidian 1.13+ for the definitions again', () => {
    const { tab, refreshes } = pluginWith({ online: ONLINE })
    const update = vi.fn()
    Object.assign(tab, { update })
    tab.getSettingDefinitions()

    refreshes[0]()

    expect(update).toHaveBeenCalledOnce()
    expect(drawn).toEqual([])
  })

  it('redraws the tab itself before 1.13, which has no update()', () => {
    obsidianVersion = '1.12.7'
    const { tab, refreshes } = pluginWith({ online: ONLINE })
    tab.getSettingDefinitions()

    refreshes[0]()

    expect(vi.mocked(tab.containerEl.empty)).toHaveBeenCalledOnce()
    expect(drawn[0]).toBe('group: D&D Beyond import')
  })
})
