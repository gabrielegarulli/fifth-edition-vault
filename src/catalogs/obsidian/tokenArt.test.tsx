import type { App } from 'obsidian'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import { ATLAS_ONE_TOKEN, obsidianTokenArt } from './tokenArt'

/**
 * "Import to Atlas" right after a write (MYDND-442). Obsidian indexes a note a
 * moment after it changes, and until then has no frontmatter for it at all;
 * Atlas's command reads that, and declines in silence while
 * `executeCommandById` still answers `true`. The fake does both.
 */

const PATH = 'bestiary/ape.md'
const APE = { name: 'Ape', path: PATH, creatureType: 'beast' }
const note = (block: string) => `---\ntitle: "Ape"\nstatblock: "inline"\nimage: "bestiary/images/ape.webp"\n---\n\n\`\`\`statblock\nname: Ape\n${block}\`\`\`\n`
const LINE = 'image: "[[bestiary/images/ape.webp]]"\n'

function fakeApp(text: string, { indexes = true } = {}) {
  const file = { path: PATH, extension: 'md', stat: { mtime: 1 } }
  const listeners = new Set<(f: unknown) => void>()
  const frontmatter = () => parse(text.split('---\n')[1]) as Record<string, unknown>
  let cached: Record<string, unknown> | undefined = frontmatter()
  const tokens: string[] = []
  const app = {
    vault: {
      getFileByPath: (p: string) => (p === PATH ? file : null),
      getAbstractFileByPath: (p: string) => (p === PATH ? file : null),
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
    },
    workspace: {
      getActiveViewOfType: () => null,
      getLeaf: () => ({ openFile: () => Promise.resolve(), detach: () => {} }),
      setActiveLeaf: () => {},
    },
    commands: {
      findCommand: () => ({}),
      executeCommandById: (id: string) => {
        if (id === ATLAS_ONE_TOKEN && cached?.statblock === 'inline') tokens.push(text)
        return true
      },
    },
  }
  return { app: app as unknown as App, tokens, listeners }
}

describe('Import to Atlas over a note Atlas could not see the art of', () => {
  afterEach(() => vi.useRealTimers())

  it('runs Atlas’s command once the note is indexed again, with the art in its block', async () => {
    const { app, tokens, listeners } = fakeApp(note(''))
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe(true)
    expect(tokens).toEqual([note(LINE)])
    expect(listeners.size).toBe(0)
  })

  it('waits for nothing when the note needs no write', async () => {
    const { app, tokens } = fakeApp(note(LINE), { indexes: false })
    expect(await obsidianTokenArt(app, () => ({})).importToAtlas(APE)).toBe(true)
    expect(tokens).toEqual([note(LINE)])
  })

  it('says it failed, rather than nothing, when the note is never indexed', async () => {
    vi.useFakeTimers()
    const { app, tokens } = fakeApp(note(''), { indexes: false })
    const outcome = obsidianTokenArt(app, () => ({})).importToAtlas(APE)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await outcome).toBe(false)
    expect(tokens).toEqual([])
  })
})
