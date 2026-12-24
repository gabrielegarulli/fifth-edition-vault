// MYDND-384: the rename watcher, over a fake `App` whose index, folders and
// frontmatter follow a map of files, as Obsidian's follow the disk. What
// `renameCampaign` does to each note is `store/rename.test.ts`; this is that a
// rename in Obsidian reaches it, and only a campaign's does.

import { TFile, TFolder } from 'obsidian'
import { describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import { Notice } from '../../test-support/obsidian.stub.test'
import { LOG_DEPENDANT } from '../store/rename'
import { registerCampaignRenames } from './renames'

type Listener = (file: unknown, oldPath: string) => void

function fakeApp(seed: Record<string, string>) {
  const files = new Map(Object.entries(seed))
  const listeners: Listener[] = []

  const fileAt = (path: string): TFile => {
    const slash = path.lastIndexOf('/')
    const name = path.slice(slash + 1)
    const dot = name.lastIndexOf('.')
    return Object.assign(new TFile(), { path, basename: name.slice(0, dot), extension: name.slice(dot + 1) })
  }
  const isFolder = (path: string) => [...files.keys()].some(p => p.startsWith(`${path}/`))
  const folderAt = (path: string): TFolder => {
    const children = new Map<string, unknown>()
    for (const p of files.keys()) {
      if (!p.startsWith(`${path}/`)) continue
      const rest = p.slice(path.length + 1)
      const head = rest.split('/')[0]
      const child = `${path}/${head}`
      if (!children.has(child)) children.set(child, rest.includes('/') ? folderAt(child) : fileAt(child))
    }
    return Object.assign(new TFolder(), { path, children: [...children.values()] })
  }
  const frontmatterOf = (text: string) => {
    const m = /^---\n([\s\S]*?)\n---/.exec(text)
    return m ? (parse(m[1]) as Record<string, unknown>) : {}
  }

  const vault = {
    on: (name: string, listener: Listener) => {
      if (name === 'rename') listeners.push(listener)
      return { name }
    },
    getFileByPath: (path: string) => (files.has(path) ? fileAt(path) : null),
    getFolderByPath: (path: string) => (isFolder(path) ? folderAt(path) : null),
    getAbstractFileByPath: (path: string) => (files.has(path) ? fileAt(path) : isFolder(path) ? folderAt(path) : null),
    adapter: { exists: async (path: string) => files.has(path) || isFolder(path) },
    createFolder: async () => undefined,
    cachedRead: async (file: TFile) => files.get(file.path) ?? '',
    process: async (file: TFile, transform: (text: string) => string) => {
      files.set(file.path, transform(files.get(file.path) ?? ''))
    },
  }
  const app = {
    vault,
    metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: frontmatterOf(files.get(file.path) ?? '') }) },
    fileManager: {
      renameFile: async (item: { path: string }, to: string) => {
        for (const [p, text] of [...files]) {
          if (p !== item.path && !p.startsWith(`${item.path}/`)) continue
          files.delete(p)
          files.set(to + p.slice(item.path.length), text)
        }
      },
    },
  }

  /** What Obsidian does when the user renames a note: the move, then the event. */
  const rename = (from: string, to: string) => {
    const text = files.get(from)!
    files.delete(from)
    files.set(to, text)
    for (const listener of listeners) listener(fileAt(to), from)
  }
  const plugin = { app, registerEvent: vi.fn() }
  return { files, plugin, rename }
}

const day = (campaign: string) => `---\ncampaign: "${campaign}"\n---\n\`\`\`vault-log\nentries: []\n\`\`\`\n`

function setUp(seed: Record<string, string>, chosen: string | null) {
  const fake = fakeApp(seed)
  const settings = { activeCampaignId: chosen }
  registerCampaignRenames(fake.plugin as never, {
    campaignsFolder: () => 'campaigns',
    sessionsFolder: () => 'sessions',
    dependants: () => [LOG_DEPENDANT],
    onRenamed: r => {
      if (settings.activeCampaignId === r.from) settings.activeCampaignId = r.to
    },
  })
  return { ...fake, settings }
}

describe('registerCampaignRenames (MYDND-384)', () => {
  it('registers its listener with the plugin, so it goes when the plugin does', () => {
    const { plugin } = setUp({}, null)
    expect(plugin.registerEvent).toHaveBeenCalledTimes(1)
  })

  it('rebinds the choice and moves the log when a campaign note is renamed', async () => {
    const { files, rename, settings } = setUp(
      { 'campaigns/Rimeholt.md': '---\ntitle: "Rimeholt"\n---\n', 'log/Rimeholt/2026-12-14.md': day('Rimeholt') },
      'Rimeholt',
    )

    rename('campaigns/Rimeholt.md', 'campaigns/Reaches.md')

    // The choice first, synchronously, before anything moves.
    expect(settings.activeCampaignId).toBe('Reaches')
    await vi.waitFor(() => expect(Notice.shown).toEqual(['Campaign renamed to "Reaches": moved the log with it.']))
    expect([...files.keys()].sort()).toEqual(['campaigns/Reaches.md', 'log/Reaches/2026-12-14.md'])
    expect(files.get('log/Reaches/2026-12-14.md')).toContain('campaign: "Reaches"')
  })

  it('leaves another chosen campaign chosen', () => {
    const { rename, settings } = setUp({ 'campaigns/A.md': '', 'campaigns/B.md': '' }, 'B')
    rename('campaigns/A.md', 'campaigns/C.md')
    expect(settings.activeCampaignId).toBe('B')
  })

  it('ignores a note renamed anywhere but directly in the campaigns folder', async () => {
    const seed = { 'notes/Rimeholt.md': '', 'log/Rimeholt/2026-12-14.md': day('Rimeholt'), 'campaigns/A.md': '' }
    const { files, rename, settings } = setUp(seed, 'Rimeholt')

    rename('notes/Rimeholt.md', 'notes/Reaches.md')
    rename('campaigns/A.md', 'archive/A.md')
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(settings.activeCampaignId).toBe('Rimeholt')
    expect(files.has('log/Rimeholt/2026-12-14.md')).toBe(true)
    expect(Notice.shown).toEqual([])
  })
})
