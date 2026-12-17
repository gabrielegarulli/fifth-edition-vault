import { describe, expect, it } from 'vitest'

import { createSheetRulesWatch, resyncEach, sheetRulesKey } from './sheetRulesWatch'

describe('sheetRulesKey', () => {
  it('moves with the loadout system and the armour masteries, and with nothing else', () => {
    const base = sheetRulesKey({ loadoutSystem: false, armourMasteries: false })
    expect(sheetRulesKey({ loadoutSystem: true, armourMasteries: false })).not.toBe(base)
    expect(sheetRulesKey({ loadoutSystem: false, armourMasteries: true })).not.toBe(base)
    // Quirk costs, pricing and books in play are not in the key at all.
    expect(sheetRulesKey({ loadoutSystem: false, armourMasteries: false, quirkCosts: true } as never)).toBe(base)
    // A campaign with neither key reads as both off.
    expect(sheetRulesKey({})).toBe(base)
  })
})

describe('createSheetRulesWatch', () => {
  it('re-syncs when the rules move, and not when they stay', async () => {
    let rules = sheetRulesKey({ armourMasteries: false })
    let resyncs = 0
    const watch = createSheetRulesWatch(() => rules, async () => {
      resyncs++
    })

    await watch.check()
    expect(resyncs).toBe(0)

    rules = sheetRulesKey({ armourMasteries: true })
    await watch.check()
    expect(resyncs).toBe(1)

    // The same rules seen again: a campaign note edited elsewhere, say.
    await watch.check()
    expect(resyncs).toBe(1)

    rules = sheetRulesKey({ armourMasteries: false })
    await watch.check()
    expect(resyncs).toBe(2)
  })

  it('runs one re-sync at a time, in order', async () => {
    let rules = 'a'
    const log: string[] = []
    let release: () => void = () => {}
    const first = new Promise<void>(resolve => {
      release = resolve
    })
    const watch = createSheetRulesWatch(() => rules, async () => {
      const seen = rules
      log.push(`start ${seen}`)
      if (seen === 'b') await first
      log.push(`end ${seen}`)
    })

    rules = 'b'
    const one = watch.check()
    await Promise.resolve()
    rules = 'c'
    const two = watch.check()
    await Promise.resolve()
    expect(log).toEqual(['start b'])
    release()
    await Promise.all([one, two])
    expect(log).toEqual(['start b', 'end b', 'start c', 'end c'])
  })

  it('keeps watching after a re-sync that failed', async () => {
    let rules = 'a'
    let calls = 0
    const watch = createSheetRulesWatch(() => rules, async () => {
      calls++
      if (calls === 1) throw new Error('disk full')
    })
    rules = 'b'
    await expect(watch.check()).rejects.toThrow('disk full')
    rules = 'c'
    await watch.check()
    expect(calls).toBe(2)
  })
})

describe('resyncEach', () => {
  it('syncs every note, carries on past a failure, and names it', async () => {
    const synced: string[] = []
    const errors: string[] = []
    const failed = await resyncEach(
      ['a.md', 'b.md', 'c.md'],
      async path => {
        if (path === 'b.md') throw new Error('unreadable')
        synced.push(path)
      },
      path => errors.push(path),
    )
    expect(synced).toEqual(['a.md', 'c.md'])
    expect(failed).toEqual(['b.md'])
    expect(errors).toEqual(['b.md'])
  })
})
