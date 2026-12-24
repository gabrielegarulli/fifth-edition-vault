import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { extractFence, FenceUnreadableError } from '../../platform'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { createActivity, LOG_FENCE, parseEntries } from './activity'

/** The log's append reads its fence strictly (MYDND-369); moved from `platform/store/fenceForWrite.test.ts` (MYDND-384). */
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
