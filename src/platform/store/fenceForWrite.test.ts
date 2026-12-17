import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { MemoryVault } from './__fixtures__/memoryVault'
import { createActivity, LOG_FENCE, parseEntries } from './activity'
import { FenceUnreadableError, mappingForWrite, mappingListForWrite, readFenceForWrite } from './fenceForWrite'
import { extractFence } from '../model/fence'

/** Reading a fence for a write, and the log's append over it (MYDND-369). */

const fenced = (lang: string, lines: string[]): string => ['# Note', '', '```' + lang, ...lines, '```', ''].join('\n')

describe('readFenceForWrite', () => {
  it('answers null for a fence that is absent, blank or null', () => {
    expect(readFenceForWrite('# Note\n', 'vault-x')).toBeNull()
    expect(readFenceForWrite(fenced('vault-x', []), 'vault-x')).toBeNull()
    expect(readFenceForWrite(fenced('vault-x', ['   ']), 'vault-x')).toBeNull()
    expect(readFenceForWrite(fenced('vault-x', ['~']), 'vault-x')).toBeNull()
  })

  it('parses the YAML it can read', () => {
    expect(readFenceForWrite(fenced('vault-x', ['a: 1']), 'vault-x')).toEqual({ a: 1 })
  })

  it('throws, naming the block and the note, on YAML it cannot', () => {
    expect(() => readFenceForWrite(fenced('vault-x', ['a: [1']), 'vault-x', 'notes/A.md')).toThrow(FenceUnreadableError)
    expect(() => readFenceForWrite(fenced('vault-x', ['a: [1']), 'vault-x', 'notes/A.md')).toThrow(
      /^The `vault-x` block in notes\/A\.md is not valid YAML \(/,
    )
  })
})

describe('mappingForWrite and mappingListForWrite', () => {
  it('pass absent as null', () => {
    expect(mappingForWrite(undefined, 'vault-x', '`a`')).toBeNull()
    expect(mappingListForWrite(null, 'vault-x', '`a`')).toBeNull()
  })

  it('refuse a value of the wrong shape', () => {
    expect(() => mappingForWrite([1], 'vault-x', '`a`')).toThrow('has a list where `a` should be a set of keys')
    expect(() => mappingForWrite('x', 'vault-x', '`a`')).toThrow('has the string "x" where `a` should be a set of keys')
    expect(() => mappingListForWrite({}, 'vault-x', '`a`')).toThrow('has a mapping where `a` should be a list')
  })

  it('refuse a list with an entry that is not a mapping, naming which', () => {
    expect(() => mappingListForWrite([{ a: 1 }, null], 'vault-x', '`items`')).toThrow('has empty as entry 2 of `items`')
    expect(() => mappingListForWrite([[1]], 'vault-x', '`items`')).toThrow('has a list as entry 1 of `items`')
    expect(mappingListForWrite([{ a: 1 }], 'vault-x', '`items`')).toEqual([{ a: 1 }])
  })
})

describe("the log's append", () => {
  const AT = new Date('2026-12-14T10:00:00.000Z')
  const PATH = 'log/rimeholt/2026-12-14.md'
  const day = (lines: string[]) =>
    ['---', 'title: "2026-12-14"', '---', '', '```' + LOG_FENCE, ...lines, '```', ''].join('\n')

  const BROKEN: [string, string][] = [
    ['YAML that does not parse', day(['entries: [unclosed', '  - text: x'])],
    ['entries that is not a list', day(['entries: "rolled a 20"'])],
    ['a scalar where the block should be', day(['"rolled a 20"'])],
    ['a bare `-` among the entries', day(['entries:', '  - at: "2026-12-14T09:00:00.000Z"', '    kind: "roll"', '    text: "d20: 20"', '  -'])],
  ]

  for (const [label, md] of BROKEN) {
    it(`refuses ${label}, leaving the day as it was`, async () => {
      const vault = new MemoryVault({ [PATH]: md })
      await expect(createActivity(vault, () => AT).append('rimeholt', { kind: 'roll', text: 'd20: 4' })).rejects.toThrow(
        FenceUnreadableError,
      )
      expect(vault.files.get(PATH)).toBe(md)
    })
  }

  it('keeps a row the reader skips and a kind it does not know, as written', async () => {
    const md = day([
      'entries:',
      '  - at: "2026-12-14T08:00:00.000Z"',
      '    kind: "whisper"',
      '    text: "the GM saw that"',
      '  - at: "2026-12-14T08:30:00.000Z"',
      '    kind: "roll"',
      '    detail: {total: 17}',
    ])
    const vault = new MemoryVault({ [PATH]: md })
    await createActivity(vault, () => AT).append('rimeholt', { kind: 'roll', text: 'd20: 4' })

    const rows = (parse(extractFence(vault.files.get(PATH)!, LOG_FENCE)!) as { entries: Record<string, unknown>[] }).entries
    expect(rows).toEqual([
      { at: '2026-12-14T08:00:00.000Z', kind: 'whisper', text: 'the GM saw that' },
      { at: '2026-12-14T08:30:00.000Z', kind: 'roll', detail: { total: 17 } },
      { at: '2026-12-14T10:00:00.000Z', kind: 'roll', text: 'd20: 4' },
    ])
    // The reader still reads them as before: the row with no text skipped, the kind a note.
    expect(parseEntries(extractFence(vault.files.get(PATH)!, LOG_FENCE)).map(e => e.kind)).toEqual(['note', 'roll'])
  })

  it('appends to a day written as a bare list, and keeps keys beside entries', async () => {
    for (const [md, rest] of [
      [day(['- at: "2026-12-14T08:00:00.000Z"', '  kind: "roll"', '  text: "d20: 9"']), {}],
      [day(['source: "hand"', 'entries:', '  - at: "2026-12-14T08:00:00.000Z"', '    kind: "roll"', '    text: "d20: 9"']), { source: 'hand' }],
    ] as const) {
      const vault = new MemoryVault({ [PATH]: md })
      await createActivity(vault, () => AT).append('rimeholt', { kind: 'roll', text: 'd20: 4' })
      const fence = parse(extractFence(vault.files.get(PATH)!, LOG_FENCE)!) as Record<string, unknown>
      expect(fence).toEqual({ ...rest, entries: [expect.objectContaining({ text: 'd20: 9' }), expect.objectContaining({ text: 'd20: 4' })] })
    }
  })
})
