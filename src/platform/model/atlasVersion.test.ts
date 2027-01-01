import { describe, expect, it } from 'vitest'

import { atlasIsAtLeast, atlasVersion } from './atlasVersion'

describe('atlasVersion', () => {
  it('is the running Atlas\'s, from its manifest', () => {
    expect(atlasVersion({ plugins: { plugins: { 'atlas-vtt': { manifest: { version: '0.25.0' } } } } })).toBe('0.25.0')
  })

  it('is null with no Atlas running, and in the web build, which has no plugins', () => {
    expect(atlasVersion({ plugins: { plugins: {} } })).toBeNull()
    expect(atlasVersion({})).toBeNull()
  })
})

describe('atlasIsAtLeast', () => {
  it('compares each part as a number', () => {
    expect(atlasIsAtLeast('0.25.0', '0.25.0')).toBe(true)
    expect(atlasIsAtLeast('0.25.1', '0.25.0')).toBe(true)
    expect(atlasIsAtLeast('0.100.0', '0.25.0')).toBe(true)
    expect(atlasIsAtLeast('1.0.0', '0.25.0')).toBe(true)
    expect(atlasIsAtLeast('0.24.9', '0.25.0')).toBe(false)
    expect(atlasIsAtLeast('0.9.0', '0.25.0')).toBe(false)
  })

  // Atlas 0.25.0-beta.0 still had 0.24's limits.
  it('puts a beta before the release it is named after, and after the one before', () => {
    expect(atlasIsAtLeast('0.25.0-beta.0', '0.25.0')).toBe(false)
    expect(atlasIsAtLeast('0.25.1-beta.0', '0.25.0')).toBe(true)
  })

  it('takes the betas too where the minimum names one', () => {
    expect(atlasIsAtLeast('0.22.0-beta.1', '0.22.0-beta.0')).toBe(true)
    expect(atlasIsAtLeast('0.22.0', '0.22.0-beta.0')).toBe(true)
    expect(atlasIsAtLeast('0.21.9', '0.22.0-beta.0')).toBe(false)
  })

  it('is no for anything unreadable', () => {
    for (const version of [undefined, null, 25, '', 'latest', '0.25']) expect(atlasIsAtLeast(version, '0.25.0')).toBe(false)
  })
})
