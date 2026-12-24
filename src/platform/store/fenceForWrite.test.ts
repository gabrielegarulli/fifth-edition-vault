import { describe, expect, it } from 'vitest'

import { FenceUnreadableError, mappingForWrite, mappingListForWrite, readFenceForWrite } from './fenceForWrite'

/** Reading a fence for a write (MYDND-369). The log's append over it is `campaign/store/activityForWrite.test.ts`. */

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
