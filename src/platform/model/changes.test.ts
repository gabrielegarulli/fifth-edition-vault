import { describe, expect, it, vi } from 'vitest'

import { ChangeJournal, memoOnChanges } from './changes'

describe('ChangeJournal (MYDND-374)', () => {
  it('answers the paths recorded after a generation, and nothing for the current one', () => {
    const journal = new ChangeJournal()
    const start = journal.generation()
    journal.record(['spells/fireball.md'])
    journal.record(['characters/Mordecai.md', 'spells/light.md'])

    expect(journal.generation()).toBe(start + 2)
    expect(journal.since(start)).toEqual(new Set(['spells/fireball.md', 'characters/Mordecai.md', 'spells/light.md']))
    expect(journal.since(start + 1)).toEqual(new Set(['characters/Mordecai.md', 'spells/light.md']))
    expect(journal.since(journal.generation())).toEqual(new Set())
  })

  it('answers all for a change with no path, null or empty', () => {
    const journal = new ChangeJournal()
    journal.record(['spells/fireball.md'])
    const gen = journal.generation()
    journal.record(null)
    expect(journal.since(gen)).toBe('all')

    const later = journal.generation()
    journal.record([])
    expect(journal.since(later)).toBe('all')
  })

  it('answers all for a generation older than it keeps', () => {
    const journal = new ChangeJournal()
    for (let i = 0; i < 600; i++) journal.record([`log/${i}.md`])
    expect(journal.since(0)).toBe('all')
    // The recent past is still exact.
    expect(journal.since(journal.generation() - 1)).toEqual(new Set(['log/599.md']))
  })

  it('tells its subscribers at once, with the immediate flag, until they leave', () => {
    const journal = new ChangeJournal()
    const listener = vi.fn()
    const unsubscribe = journal.subscribe(listener)
    journal.record(['spells/fireball.md'])
    journal.record(null, true)
    expect(listener.mock.calls).toEqual([
      [['spells/fireball.md'], false],
      [null, true],
    ])
    unsubscribe()
    journal.record(['spells/light.md'])
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('memoOnChanges (MYDND-382)', () => {
  const setup = (journal: ChangeJournal | null) => {
    let key = 'campaign-a'
    const build = vi.fn(() => ({ built: build.mock.calls.length }))
    const read = memoOnChanges({
      changes: () => journal,
      key: () => key,
      touches: path => path.startsWith('campaigns/'),
      build,
    })
    return { read, build, setKey: (k: string) => (key = k) }
  }

  it('builds once per change to what it reads, as campaignRules is asked on every character read', () => {
    const journal = new ChangeJournal()
    const { read, build } = setup(journal)

    const first = read()
    expect(read()).toBe(first)
    expect(build).toHaveBeenCalledTimes(1)

    // A roll's log append and a character edit touch no campaign.
    journal.record(['log/Campaign/2026-12-16.md'])
    journal.record(['characters/Ali.md'])
    expect(read()).toBe(first)
    expect(build).toHaveBeenCalledTimes(1)

    journal.record(['campaigns/Campaign.md'])
    expect(read()).not.toBe(first)
    expect(build).toHaveBeenCalledTimes(2)

    // Everything changed: a folder setting, say.
    journal.record(null)
    read()
    expect(build).toHaveBeenCalledTimes(3)
  })

  it('builds again when the key moves with no file changed: another active campaign', () => {
    const journal = new ChangeJournal()
    const { read, build, setKey } = setup(journal)
    read()
    setKey('campaign-b')
    read()
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('keeps nothing without a journal, since nothing would say when it went stale', () => {
    const { read, build } = setup(null)
    read()
    read()
    expect(build).toHaveBeenCalledTimes(2)
  })
})
