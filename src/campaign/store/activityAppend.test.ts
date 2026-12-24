// MYDND-379: the log's append adds its lines to a fence it wrote itself, and
// reads anything else strictly.

import { afterEach, describe, expect, it, vi } from 'vitest'

import { extractFence } from '../../platform'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { createActivity, LOG_FENCE, parseEntries, type ActivityEntry } from './activity'
import { FenceUnreadableError } from '../../platform/store/fenceForWrite'
import * as fenceForWrite from '../../platform/store/fenceForWrite'
import { fromYaml, parseNote } from '../../platform/store/note'

vi.mock('../../platform/store/fenceForWrite', async importOriginal => {
  const actual = await importOriginal<typeof import('../../platform/store/fenceForWrite')>()
  return { ...actual, readFenceForWrite: vi.fn(actual.readFenceForWrite) }
})

const strictReads = (): number => vi.mocked(fenceForWrite.readFenceForWrite).mock.calls.length

afterEach(() => {
  vi.mocked(fenceForWrite.readFenceForWrite).mockClear()
})

const AT = new Date('2026-11-06T20:00:00.000Z')
const DAY = 'log/Disposable Heroes/2026-11-06.md'

type Input = Omit<ActivityEntry, 'at'> & { at?: string }

/** Entries that stress the layout: quotes, a newline, unicode, nesting, a party event. */
function entryAt(i: number): Input {
  switch (i % 6) {
    case 0:
      return {
        kind: 'roll',
        text: `Bakuryō's Blessèd Blizzard damage: 4 3 7 = ${i}`,
        character: 'Mordecai Vane',
        detail: { formula: '3d10', mode: 'normal', modifier: 0, total: i, dice: [{ face: 4, sides: 10 }, { face: 3, sides: 10 }] },
      }
    case 1:
      return { kind: 'rest', text: 'Long rest: "everyone" slept\nand woke', character: null }
    case 2:
      return { kind: 'buy', text: `Bought ${i} arrows: 1/4 gp, no change`, character: 'Gibbs', detail: { cp: 25, item: 'yes' } }
    case 3:
      return { kind: 'note', text: 'x'.repeat(300), detail: {} }
    case 4:
      return { kind: 'damage', text: '- starts with a dash: and a colon', character: '[[Gibbs]]', detail: { empty: [], nested: { deeper: { n: null } } } }
    default:
      return { kind: 'heal', text: '#tag and `code`', at: `2026-11-06T0${i % 10}:00:00.000Z` }
  }
}

/** Today's behaviour: a fresh store per append always reads and rewrites the whole day. */
async function appendedTheFullWay(start: Record<string, string>, n: number): Promise<string> {
  const vault = new MemoryVault(start)
  for (let i = 0; i < n; i += 1) await createActivity(vault, () => AT).append('Disposable Heroes', entryAt(i))
  return vault.files.get(DAY) ?? ''
}

async function appendedByOneStore(start: Record<string, string>, n: number): Promise<{ vault: MemoryVault; note: string }> {
  const vault = new MemoryVault(start)
  const activity = createActivity(vault, () => AT)
  for (let i = 0; i < n; i += 1) await activity.append('Disposable Heroes', entryAt(i))
  return { vault, note: vault.files.get(DAY) ?? '' }
}

describe('append adds its lines to a fence it wrote (MYDND-379)', () => {
  it('writes the same bytes as rewriting the whole day, append after append', async () => {
    const { note } = await appendedByOneStore({}, 60)
    expect(note).toBe(await appendedTheFullWay({}, 60))
    expect(parseNote(note).frontmatter.entry_count).toBe(60)
  })

  it('reads back as the same entries, through the reader and the YAML', async () => {
    const { note } = await appendedByOneStore({}, 60)
    const full = await appendedTheFullWay({}, 60)
    expect(parseEntries(extractFence(note, LOG_FENCE))).toEqual(parseEntries(extractFence(full, LOG_FENCE)))
    expect(fromYaml(extractFence(note, LOG_FENCE) ?? '')).toEqual(fromYaml(extractFence(full, LOG_FENCE) ?? ''))
    expect(parseEntries(extractFence(note, LOG_FENCE))).toHaveLength(60)
  })

  it('matches the full rewrite on a day with prose, keys beside `entries`, and a bare list', async () => {
    const withRest = {
      [DAY]: '---\ntitle: "2026-11-06"\nmood: "tense"\n---\n# The day\n\nProse above.\n\n```vault-log\nsession: 12\nentries:\n  - at: "a"\n    kind: "odd"\n    text: "kept"\n```\n\nProse below.\n',
    }
    expect((await appendedByOneStore(withRest, 12)).note).toBe(await appendedTheFullWay(withRest, 12))

    const bareList = { [DAY]: '```vault-log\n- at: "a"\n  kind: "note"\n  text: "one"\n```\n' }
    expect((await appendedByOneStore(bareList, 12)).note).toBe(await appendedTheFullWay(bareList, 12))
  })

  it('reads the fence strictly once, then not while the fence is its own', async () => {
    await appendedByOneStore({}, 10)
    expect(strictReads()).toBe(1)
  })

  it('reads strictly again after the fence is edited outside it, and keeps the edit', async () => {
    const { vault } = await appendedByOneStore({}, 3)
    const activity = createActivity(vault, () => AT)
    await activity.append('Disposable Heroes', entryAt(0))
    vi.mocked(fenceForWrite.readFenceForWrite).mockClear()

    // A hand-written row, added in Obsidian between two rolls.
    const before = vault.files.get(DAY) ?? ''
    vault.files.set(DAY, before.replace(/\n```\n/, '\n  - at: "hand"\n    kind: "note"\n    text: "typed by the GM"\n```\n'))
    await activity.append('Disposable Heroes', entryAt(1))
    expect(strictReads()).toBe(1)

    const note = vault.files.get(DAY) ?? ''
    const texts = parseEntries(extractFence(note, LOG_FENCE)).map(e => e.text)
    expect(texts).toContain('typed by the GM')
    expect(texts).toHaveLength(6)
    expect(parseNote(note).frontmatter.entry_count).toBe(6)

    // And the fence is its own again from there.
    await activity.append('Disposable Heroes', entryAt(2))
    expect(strictReads()).toBe(1)
  })

  it('keeps the fast path across an edit outside the fence, and keeps that edit', async () => {
    const vault = new MemoryVault({})
    const activity = createActivity(vault, () => AT)
    await activity.append('Disposable Heroes', entryAt(0))
    const note = vault.files.get(DAY) ?? ''
    vault.files.set(DAY, note.replace('entry_count: 1', 'entry_count: 99\nmood: "grim"') + '\nWritten after the block.\n')
    await activity.append('Disposable Heroes', entryAt(1))

    expect(strictReads()).toBe(1)
    const after = vault.files.get(DAY) ?? ''
    expect(parseNote(after).frontmatter).toMatchObject({ entry_count: 2, mood: 'grim' })
    expect(after).toContain('Written after the block.')
  })

  it('still refuses a fence broken between two appends, and leaves the note as it was', async () => {
    const vault = new MemoryVault({})
    const activity = createActivity(vault, () => AT)
    await activity.append('Disposable Heroes', entryAt(0))
    await activity.append('Disposable Heroes', entryAt(1))

    const broken = (vault.files.get(DAY) ?? '').replace('\n```\n', '\n  - [unclosed\n```\n')
    vault.files.set(DAY, broken)
    await expect(activity.append('Disposable Heroes', entryAt(2))).rejects.toBeInstanceOf(FenceUnreadableError)
    expect(vault.files.get(DAY)).toBe(broken)

    // A row that is not a mapping is refused the same way.
    const scalarRow = broken.replace('  - [unclosed\n', '  - "just a string"\n')
    vault.files.set(DAY, scalarRow)
    await expect(activity.append('Disposable Heroes', entryAt(2))).rejects.toBeInstanceOf(FenceUnreadableError)
    expect(vault.files.get(DAY)).toBe(scalarRow)
  })

  it('two stores on one day keep each other’s rows', async () => {
    const vault = new MemoryVault({})
    const a = createActivity(vault, () => AT)
    const b = createActivity(vault, () => AT)
    await a.append('Disposable Heroes', { kind: 'note', text: 'a1' })
    await b.append('Disposable Heroes', { kind: 'note', text: 'b1' })
    await a.append('Disposable Heroes', { kind: 'note', text: 'a2' })
    await b.append('Disposable Heroes', { kind: 'note', text: 'b2' })

    const note = vault.files.get(DAY) ?? ''
    expect(parseEntries(extractFence(note, LOG_FENCE)).map(e => e.text)).toEqual(['a1', 'b1', 'a2', 'b2'])
    expect(parseNote(note).frontmatter.entry_count).toBe(4)
  })

  it('remembers the transform’s last run when the vault runs it twice', async () => {
    // `Vault.process` re-runs a transform when the file changed underneath; the
    // first run's result is thrown away.
    class RerunVault extends MemoryVault {
      override async write(path: string, transform: (markdown: string) => string): Promise<void> {
        transform((this.files.get(path) ?? '') + '\nSomething else wrote first.\n')
        return super.write(path, transform)
      }
    }
    const vault = new RerunVault({})
    const activity = createActivity(vault, () => AT)
    for (let i = 0; i < 4; i += 1) await activity.append('Disposable Heroes', entryAt(i))

    const note = vault.files.get(DAY) ?? ''
    expect(parseEntries(extractFence(note, LOG_FENCE))).toHaveLength(4)
    expect(parseNote(note).frontmatter.entry_count).toBe(4)
    expect(note).toBe(await appendedTheFullWay({}, 4))
  })

  it('a refused append does not poison the next one', async () => {
    const vault = new MemoryVault({})
    const activity = createActivity(vault, () => AT)
    await activity.append('Disposable Heroes', entryAt(0))
    const good = vault.files.get(DAY) ?? ''
    vault.files.set(DAY, good.replace('\n```\n', '\n  - [unclosed\n```\n'))
    await expect(activity.append('Disposable Heroes', entryAt(1))).rejects.toThrow()

    vault.files.set(DAY, good) // the GM fixes it back by hand
    await activity.append('Disposable Heroes', entryAt(1))
    expect(vault.files.get(DAY)).toBe(await appendedTheFullWay({}, 2))
  })
})
