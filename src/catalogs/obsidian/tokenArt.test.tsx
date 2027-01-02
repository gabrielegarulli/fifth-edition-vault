import type { App } from 'obsidian'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import { pickVaultImage } from '../../characters/host'
import { Notice } from '../../test-support/obsidian.stub.test'
import type { LibraryToken } from '../model/atlasTokens'
import { ATLAS_ONE_TOKEN, obsidianTokenArt } from './tokenArt'

vi.mock('../../characters/host', async original => ({ ...(await original<object>()), pickVaultImage: vi.fn() }))

/**
 * "Import to Atlas" right after a write (MYDND-442). Obsidian indexes a note a
 * moment after it changes, and until then has no frontmatter for it at all;
 * Atlas's command reads that, and declines in silence while
 * `executeCommandById` still answers `true`. The fake does both.
 */

const PATH = 'bestiary/ape.md'
const APE = { name: 'Ape', path: PATH, creatureType: 'beast' }
const note = (block: string) => `---\ntitle: "Ape"\nstatblock: "inline"\nimage: "bestiary/images/ape.webp"\n---\n\n\`\`\`statblock\nname: Ape\n${block}\`\`\`\n`
const BYTES = new TextEncoder().encode('RIFF1234WEBPVP8 still picture').buffer
const LINE = 'image: "[[bestiary/images/ape.webp]]"\n'

interface Library {
  collections: { id: string; name: string }[]
  tokens: (LibraryToken & { collection: string })[]
}

const ART = 'bestiary/images/ape.webp'
const STORED = 'atlas-vtt/assets/ape.webp'
const APE_TOKEN = { id: 'token-1', name: 'Ape', imagePath: STORED, statblockPath: PATH, collection: 'SRD' }

/**
 * `library` is Atlas's, as its API answers it; without one this is an Atlas
 * before 0.24. `makes` is the token the command adds, a moment after it answers.
 */
function fakeApp(text: string, { indexes = true, library, makes = true, files = {} }: { indexes?: boolean; library?: Library; makes?: boolean; files?: Record<string, number> } = {}) {
  const file = { path: PATH, extension: 'md', stat: { mtime: 1 } }
  const fileAt = (p: string) => (p === PATH ? file : p in files ? { path: p, extension: 'webp', stat: { mtime: files[p] } } : null)
  const update = vi.fn((id: string, _change: { image: ArrayBuffer }) =>
    Promise.resolve(library?.tokens.some(t => t.id === id) ? { id, imagePath: STORED } : null),
  )
  const api = library && {
    collections: { list: () => library.collections, defaultId: () => library.collections[0]?.id ?? null },
    libraryTokens: { list: (id: string) => Promise.resolve(library.tokens.filter(t => t.collection === id)), update },
  }
  const listeners = new Set<(f: unknown) => void>()
  const frontmatter = () => parse(text.split('---\n')[1]) as Record<string, unknown>
  let cached: Record<string, unknown> | undefined = frontmatter()
  const tokens: string[] = []
  const app = {
    vault: {
      getFileByPath: fileAt,
      getAbstractFileByPath: fileAt,
      readBinary: () => Promise.resolve(BYTES),
      read: () => Promise.resolve(text),
      cachedRead: () => Promise.resolve(text),
      process: (_: unknown, transform: (t: string) => string) => {
        text = transform(text)
        cached = undefined
        if (indexes) {
          setTimeout(() => {
            cached = frontmatter()
            listeners.forEach(l => l(file))
          }, 20)
        }
        return Promise.resolve(text)
      },
    },
    metadataCache: {
      getFileCache: () => (cached ? { frontmatter: cached } : null),
      on: (_: string, l: (f: unknown) => void) => {
        listeners.add(l)
        return l
      },
      offref: (l: (f: unknown) => void) => listeners.delete(l),
      getFirstLinkpathDest: () => null,
    },
    workspace: {
      getActiveViewOfType: () => null,
      getLeaf: () => ({ openFile: () => Promise.resolve(), detach: () => {} }),
      setActiveLeaf: () => {},
    },
    commands: {
      findCommand: () => ({}),
      executeCommandById: (id: string) => {
        if (id === ATLAS_ONE_TOKEN && cached?.statblock === 'inline') {
          tokens.push(text)
          if (makes) setTimeout(() => library?.tokens.push({ ...APE_TOKEN, collection: library.collections[0].id }), 300)
        }
        return true
      },
    },
    plugins: { plugins: { 'atlas-vtt': { api } } },
  }
  return { app: app as unknown as App, tokens, listeners, update }
}

describe('Import to Atlas over a note Atlas could not see the art of', () => {
  afterEach(() => vi.useRealTimers())

  it('runs Atlas’s command once the note is indexed again, with the art in its block', async () => {
    const { app, tokens, listeners } = fakeApp(note(''))
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe('made')
    expect(tokens).toEqual([note(LINE)])
    expect(listeners.size).toBe(0)
  })

  it('waits for nothing when the note needs no write', async () => {
    const { app, tokens } = fakeApp(note(LINE), { indexes: false })
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe('made')
    expect(tokens).toEqual([note(LINE)])
  })

  it('says it failed, rather than nothing, when the note is never indexed', async () => {
    vi.useFakeTimers()
    const { app, tokens } = fakeApp(note(''), { indexes: false })
    const outcome = obsidianTokenArt(app, () => ({})).importToAtlas(APE)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await outcome).toBe('failed')
    expect(tokens).toEqual([])
  })
})

describe('Import to Atlas with Atlas’s library to ask (MYDND-513)', () => {
  afterEach(() => vi.useRealTimers())
  const library = (...tokens: Library['tokens']): Library => ({
    collections: [
      { id: 'Default', name: 'Default' },
      { id: 'SRD', name: 'SRD 5.2.1' },
    ],
    tokens,
  })

  it('makes no second token for a monster whose token is in another collection, and writes nothing', async () => {
    const { app, tokens } = fakeApp(note(''), { library: library(APE_TOKEN), files: { [ART]: 1, [STORED]: 2 } })
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe('linked')
    expect(tokens).toEqual([])
    expect(await app.vault.read({} as never)).toBe(note(''))
    expect(Notice.shown).toEqual(['Ape already has a token in Atlas VTT, in the collection SRD 5.2.1.'])
  })

  it('runs Atlas’s command for a monster without one, and waits until its token is there', async () => {
    const { app, tokens } = fakeApp(note(LINE), { library: library({ ...APE_TOKEN, statblockPath: 'bestiary/harpy.md' }) })
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe('made')
    expect(tokens).toHaveLength(1)
    expect(Notice.shown).toEqual([])
  })

  it('joins an import that is running, so a second press makes no second token', async () => {
    const { app, tokens } = fakeApp(note(''), { library: library() })
    const host = obsidianTokenArt(app, () => ({}))
    expect(await Promise.all([host.importToAtlas(APE), host.importToAtlas(APE)])).toEqual(['made', 'made'])
    expect(tokens).toHaveLength(1)
    // And it is over afterwards: the next press looks again.
    expect(await host.importToAtlas(APE)).toBe('linked')
  })

  it('says so when Atlas’s command made no token', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { app } = fakeApp(note(LINE), { library: library(), makes: false })
    const outcome = obsidianTokenArt(app, () => ({})).importToAtlas(APE)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(await outcome).toBe('failed')
    expect(Notice.shown).toEqual([expect.stringMatching(/^No token for Ape appeared in Atlas VTT\./)])
  })

  it('runs nothing while Atlas is still loading its library', async () => {
    const { app, tokens } = fakeApp(note(LINE), { library: { collections: [], tokens: [] } })
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe('failed')
    expect(tokens).toEqual([])
  })

  it('answers that the token is behind when the art is newer, and changes nothing until asked', async () => {
    const { app, tokens, update } = fakeApp(note(LINE), { library: library(APE_TOKEN), files: { [ART]: 3, [STORED]: 2 } })
    const host = obsidianTokenArt(app, () => ({}))
    expect(await host.importToAtlas(APE)).toBe('behind')
    expect([tokens, update.mock.calls, Notice.shown]).toEqual([[], [], []])
    expect(await host.updateAtlasToken(APE)).toBe(true)
    expect(update.mock.calls).toEqual([['token-1', { image: BYTES }]])
  })

  it('never writes a token’s own image back over itself', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { app, update } = fakeApp(note(LINE), { library: library({ ...APE_TOKEN, imagePath: ART }), files: { [ART]: 3 } })
    const host = obsidianTokenArt(app, () => ({}))
    expect(await host.importToAtlas(APE)).toBe('linked')
    expect(await host.updateAtlasToken(APE)).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })

  it('gives Atlas’s reason when an update is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { app, update } = fakeApp(note(LINE), { library: library(APE_TOKEN), files: { [ART]: 3, [STORED]: 2 } })
    update.mockRejectedValue(new Error('Atlas VTT has unloaded.'))
    expect(await obsidianTokenArt(app, () => ({})).updateAtlasToken(APE)).toBe(false)
    expect(Notice.shown).toEqual([expect.stringContaining('Atlas VTT has unloaded.')])
  })
})

describe('art written where no folder is yet (MYDND-466)', () => {
  it('makes each missing folder, one level at a time', async () => {
    const picked = { path: 'art/ape.webp', extension: 'webp' }
    const monster = { path: 'Homebrew/Beasts/ape.md', extension: 'md' }
    const folders = new Set<string>()
    const made: string[] = []
    const written: string[] = []
    let text = note('')
    const app = {
      vault: {
        adapter: { exists: () => Promise.resolve(false) },
        getFileByPath: (p: string) => [picked, monster].find(f => f.path === p) ?? null,
        getAbstractFileByPath: () => null,
        getFolderByPath: (p: string) => (folders.has(p) ? { path: p } : null),
        // As on a disk that makes one level only.
        createFolder: (p: string) => {
          const parent = p.split('/').slice(0, -1).join('/')
          if (parent && !folders.has(parent)) return Promise.reject(new Error(`ENOENT ${p}`))
          folders.add(p)
          made.push(p)
          return Promise.resolve()
        },
        readBinary: () => Promise.resolve(new ArrayBuffer(1)),
        createBinary: (p: string) => {
          written.push(p)
          return Promise.resolve()
        },
        cachedRead: () => Promise.resolve(text),
        process: (_: unknown, transform: (t: string) => string) => Promise.resolve((text = transform(text))),
      },
      metadataCache: { getFileCache: () => null },
    } as unknown as App
    vi.mocked(pickVaultImage).mockResolvedValue(picked.path)

    expect(await obsidianTokenArt(app, () => ({})).pickArt({ name: 'Ape', path: monster.path, creatureType: 'beast' }, [])).toBe(true)
    expect(made).toEqual(['Homebrew', 'Homebrew/Beasts', 'Homebrew/Beasts/images'])
    expect(written).toEqual(['Homebrew/Beasts/images/ape.webp'])
  })
})
