import { describe, expect, it } from 'vitest'
import type { App } from 'obsidian'

import { obsidianImportedNotes, type HomebrewPlugin } from './host'

/**
 * A conversion's notes are answered for once Obsidian has indexed them
 * (MYDND-459): the character is baked from them next, through the catalogs,
 * which list a note by the tags in Obsidian's cache.
 */
describe('obsidianImportedNotes', () => {
  it('answers after the note it created is in the metadata cache, not before', async () => {
    const files = new Map<string, { path: string }>()
    const cached = new Set<string>()
    let onChanged: ((file: { path: string }) => void) | null = null
    const app = {
      vault: {
        getFileByPath: (path: string) => files.get(path) ?? null,
        getAbstractFileByPath: (path: string) => files.get(path) ?? null,
        getFolderByPath: () => null,
        createFolder: () => Promise.resolve(),
        adapter: { exists: () => Promise.resolve(false) },
        create: (path: string) => {
          files.set(path, { path })
          return Promise.resolve(files.get(path))
        },
      },
      metadataCache: {
        getFileCache: (file: { path: string }) => (cached.has(file.path) ? {} : null),
        on: (_event: string, fn: (file: { path: string }) => void) => {
          onChanged = fn
          return {}
        },
        offref: () => {},
      },
    } as unknown as App
    const plugin: HomebrewPlugin = {
      app,
      noteFolders: () => ({ rulesRoot: '', overrides: {}, campaigns: 'campaigns', sessions: 'sessions', homebrew: 'Homebrew' }),
      settings: { homebrewBuilders: {} },
      setBuilderDefaults: () => Promise.resolve(),
    }

    let done = false
    const wait = obsidianImportedNotes(plugin)([{ kind: 'feat', prefill: { name: 'Lucky Streak' } }], () => [])
    void wait.then(() => {
      done = true
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    const [path] = files.keys()
    expect(path).toMatch(/lucky-streak\.md$/)
    expect(done).toBe(false)

    cached.add(path)
    onChanged!({ path })
    expect(await wait).toMatchObject([{ outcome: 'created', path }])
  })
})
