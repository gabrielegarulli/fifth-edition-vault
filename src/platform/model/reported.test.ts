import { afterEach, describe, expect, it, vi } from 'vitest'

import { reasonOf, REPORT_CODE, reported } from './reported'

describe('reported', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ends the message with the code, and logs the error under it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('disk full')
    expect(reported('K7P2QX', 'Could not save Ape: disk full', error)).toBe('Could not save Ape: disk full. Report code K7P2QX.')
    expect(log).toHaveBeenCalledExactlyOnceWith('[my-dnd-vault] K7P2QX Could not save Ape: disk full', error)
  })

  it('adds no second full stop, and logs no error when there was none', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(reported('K7P2QX', 'Atlas is off.')).toBe('Atlas is off. Report code K7P2QX.')
    expect(log).toHaveBeenCalledExactlyOnceWith('[my-dnd-vault] K7P2QX Atlas is off.')
  })

  it('reads a reason from an Error and from anything else thrown', () => {
    expect(reasonOf(new Error('no'))).toBe('no')
    expect(reasonOf('plain')).toBe('plain')
  })

  it.each(['K7P2QX', '2ABCDE', 'ZZZZZ9'])('takes %s for a code', code => expect(code).toMatch(REPORT_CODE))
  it.each(['K7P2Q', 'K7P2QXX', 'k7p2qx', 'K7P2Q0', 'KOP2QX', 'ABCDEF', '234567'])('refuses %s', code =>
    expect(code).not.toMatch(REPORT_CODE),
  )
})
