import type { App } from 'obsidian'
import { describe, expect, it } from 'vitest'

import { ATLAS_TEMPLATE_ID, VAULT_SHEET_TEMPLATE_ID } from '../store/atlasMirror'
import { ATLAS_TEMPLATE_FOLDER, ATLAS_TEMPLATE_PATH, atlasHost, atlasTemplateReader, installVaultSheetTemplate, vaultSheetTemplate } from './atlasTemplate'
import { SHEET_FENCE } from './sheetFenceName'

/** Just the vault calls the installer makes, over a map of path → text. */
function fakeApp(files: Record<string, string> = {}, folders: string[] = []) {
  const file = new Map(Object.entries(files))
  const folder = new Set(folders)
  const calls: string[] = []
  const vault = {
    getFolderByPath: (p: string) => (folder.has(p) ? { path: p } : null),
    createFolder: async (p: string) => {
      calls.push(`mkdir ${p}`)
      folder.add(p)
    },
    getFileByPath: (p: string) => (file.has(p) ? { path: p } : null),
    create: async (p: string, text: string) => {
      calls.push(`create ${p}`)
      file.set(p, text)
    },
    read: async (f: { path: string }) => file.get(f.path) ?? '',
    modify: async (f: { path: string }, text: string) => {
      calls.push(`modify ${f.path}`)
      file.set(f.path, text)
    },
  }
  return { app: { vault } as unknown as App, file, calls }
}

describe('the vault-sheet template', () => {
  it('is one full-width text block holding our fence, under our fixed id', () => {
    const t = JSON.parse(vaultSheetTemplate()) as {
      format: string
      id: string
      header: { hidden: string[] }
      layout: { maxColumns: number; blocks: { type: string; text: string; field?: string }[] }
    }
    expect(t.format).toBe('atlas-statblock-template')
    expect(t.id).toBe(VAULT_SHEET_TEMPLATE_ID)
    // Atlas refuses an id outside its grammar, and the card says "Template not found".
    expect(t.id).toMatch(ATLAS_TEMPLATE_ID)
    expect(t.layout.maxColumns).toBe(1)
    // Our hit-point panel sits right under the header, so Atlas's HP line is hidden.
    expect(t.header.hidden).toEqual(['level', 'hp', 'description'])
    // No `field`: Atlas draws the block's own text, not a frontmatter key.
    expect(t.layout.blocks).toEqual([{ type: 'text', text: '```' + SHEET_FENCE + '\n```' }])
  })

  it('creates the folders and the file in a vault without Atlas data', async () => {
    const { app, file, calls } = fakeApp()
    expect(await installVaultSheetTemplate(app)).toBe('created')
    expect(calls).toEqual(['mkdir atlas-vtt', 'mkdir atlas-vtt/statblock-templates', `create ${ATLAS_TEMPLATE_PATH}`])
    expect(file.get(ATLAS_TEMPLATE_PATH)).toBe(vaultSheetTemplate())
  })

  it('writes nothing when the file is already current, and updates a stale one', async () => {
    const folders = ['atlas-vtt', 'atlas-vtt/statblock-templates']
    const current = fakeApp({ [ATLAS_TEMPLATE_PATH]: vaultSheetTemplate() }, folders)
    expect(await installVaultSheetTemplate(current.app)).toBe('unchanged')
    expect(current.calls).toEqual([])

    const stale = fakeApp({ [ATLAS_TEMPLATE_PATH]: '{}' }, folders)
    expect(await installVaultSheetTemplate(stale.app)).toBe('updated')
    expect(stale.calls).toEqual([`modify ${ATLAS_TEMPLATE_PATH}`])
  })
})

describe('atlasHost', () => {
  it('asks for the version each time, since Atlas updates while we run', () => {
    const plugins = { plugins: { 'atlas-vtt': { manifest: { version: '0.24.0' } } } }
    const host = atlasHost({ plugins } as unknown as App)
    expect(host.version()).toBe('0.24.0')
    plugins.plugins['atlas-vtt'].manifest.version = '0.25.0'
    expect(host.version()).toBe('0.25.0')
  })
})

describe('atlasTemplateReader', () => {
  /** A folder tree by path, as Obsidian holds it, in the order given. */
  const appOf = (files: Record<string, string>) => {
    const folder = { path: ATLAS_TEMPLATE_FOLDER, children: [] as unknown[] }
    for (const path of Object.keys(files)) {
      const [sub, name] = path.split('/')
      const file = { path: `${ATLAS_TEMPLATE_FOLDER}/${path}` }
      folder.children.push(name ? { path: `${ATLAS_TEMPLATE_FOLDER}/${sub}`, children: [file] } : file)
    }
    const vault = {
      getFolderByPath: (p: string) => (p === ATLAS_TEMPLATE_FOLDER && Object.keys(files).length > 0 ? folder : null),
      getFileByPath: (path: string) => ({ path }),
      cachedRead: async (f: { path: string }) => files[f.path.slice(ATLAS_TEMPLATE_FOLDER.length + 1)],
    }
    return { vault } as unknown as App
  }
  const file = (id: string, version: number) => JSON.stringify({ id, version })

  it('finds the file by its id, in a subfolder too, past one that does not parse', async () => {
    const read = atlasTemplateReader(appOf({ 'a.atlastemplate': '{ broken', 'b.atlastemplate': file('other', 1), 'mine/c.atlastemplate': file('sheet', 6) }))
    expect(await read('sheet')).toEqual({ id: 'sheet', version: 6 })
  })

  it('takes the first by path of two with one id, as Atlas does', async () => {
    // By code unit a capital comes first, where a locale would put `alt` before `Zed`.
    const read = atlasTemplateReader(appOf({ 'alt.atlastemplate': file('sheet', 6), 'Zed.atlastemplate': file('sheet', 5) }))
    expect(await read('sheet')).toEqual({ id: 'sheet', version: 5 })
  })

  it('answers null for an id nobody has, a file of another kind, and a vault without the folder', async () => {
    expect(await atlasTemplateReader(appOf({ 'a.json': file('sheet', 6) }))('sheet')).toBeNull()
    expect(await atlasTemplateReader(appOf({}))('sheet')).toBeNull()
  })
})
