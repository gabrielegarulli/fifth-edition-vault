import { afterEach, describe, expect, it, vi } from 'vitest'

import { warnOnObjectDeps } from './useCatalogPage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('warnOnObjectDeps (MYDND-382)', () => {
  it('warns for a Set, a Map or an array among the deps, which JSON.stringify keys badly or slowly', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnOnObjectDeps([true, new Set(['a'])])
    warnOnObjectDeps([new Map()])
    warnOnObjectDeps([[{ name: 'Rope' }]])
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('stays quiet for primitives, null and undefined included', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnOnObjectDeps(['key', 3, false, null, undefined])
    expect(warn).not.toHaveBeenCalled()
  })
})
