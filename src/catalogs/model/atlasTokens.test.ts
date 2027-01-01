import { describe, expect, it } from 'vitest'

import { artIsNewer, ATLAS_KEEPS, type AtlasLibrary, isAnimated, libraryOf, linkedToken, type LibraryToken, wholeFrame } from './atlasTokens'

/** Atlas VTT's token library, as a monster's token reads it (MYDND-513). */
const call = () => undefined
const token = (id: string, statblockPath?: string): LibraryToken => ({ id, name: id, imagePath: `atlas-vtt/assets/${id}.webp`, statblockPath })

describe('libraryOf', () => {
  it('finds the library by its calls, and none in an older Atlas or without one', () => {
    const api = { collections: { list: call, defaultId: call }, libraryTokens: { list: call, update: call } }
    expect(libraryOf(api)).toBe(api)
    // 0.23 had `tokens.addOverlay` alone.
    for (const older of [undefined, null, 'api', {}, { tokens: { addOverlay: call } }, { ...api, libraryTokens: null }, { ...api, libraryTokens: { list: call } }]) {
      expect(libraryOf(older)).toBeNull()
    }
  })
})

describe('linkedToken', () => {
  const library = (tokens: Record<string, LibraryToken[]>): AtlasLibrary => ({
    collections: { list: () => Object.keys(tokens).map(id => ({ id, name: `The ${id}` })), defaultId: () => 'default' },
    libraryTokens: { list: id => Promise.resolve(tokens[id]), update: () => Promise.resolve(null) },
  })

  it('looks in every collection, the default one first', async () => {
    const ape = 'bestiary/ape.md'
    expect(await linkedToken(library({ srd: [token('a', ape)], default: [token('b'), token('c', 'bestiary/harpy.md')] }), ape)).toMatchObject({
      token: { id: 'a' },
      collection: 'The srd',
    })
    expect(await linkedToken(library({ srd: [token('a', ape)], default: [token('b', ape)] }), ape)).toMatchObject({ token: { id: 'b' } })
    expect(await linkedToken(library({ srd: [], default: [token('b')] }), ape)).toBeNull()
  })
})

describe('artIsNewer', () => {
  it('goes by the dates, and never offers a token its own image', () => {
    const art = { path: 'bestiary/images/ape.webp', mtime: 5 }
    expect(artIsNewer(art, { path: 'atlas-vtt/assets/ape.webp', mtime: 4 })).toBe(true)
    expect(artIsNewer(art, { path: 'atlas-vtt/assets/ape.webp', mtime: 5 })).toBe(false)
    expect(artIsNewer(art, { path: art.path, mtime: 4 })).toBe(false)
    expect(artIsNewer(null, { path: 'atlas-vtt/assets/ape.webp', mtime: 4 })).toBe(false)
    // The token's file is gone, so any art is better.
    expect(artIsNewer(art, null)).toBe(true)
  })
})

describe('wholeFrame', () => {
  it('leaves the whole image inside the square Atlas keeps', () => {
    for (const [w, h] of [[256, 256], [1024, 700], [300, 1024], [1, 1]]) {
      const { side, x, y } = wholeFrame(w, h)
      const margin = (side - side * ATLAS_KEEPS) / 2
      expect(x, `${w}×${h}`).toBeGreaterThanOrEqual(Math.floor(margin))
      expect(y, `${w}×${h}`).toBeGreaterThanOrEqual(Math.floor(margin))
      expect(x + w).toBeLessThanOrEqual(Math.ceil(side - margin))
      expect(y + h).toBeLessThanOrEqual(Math.ceil(side - margin))
    }
  })
})

describe('isAnimated', () => {
  const webp = (kind: string, flags: number) => new TextEncoder().encode(`RIFF1234WEBP${kind}1234${String.fromCharCode(flags)}rest`).buffer
  it('knows a moving WebP by its header, and takes any GIF for one', () => {
    expect(isAnimated('webp', webp('VP8X', 0x02))).toBe(true)
    expect(isAnimated('WEBP', webp('VP8X', 0x12))).toBe(true)
    expect(isAnimated('webp', webp('VP8X', 0x10))).toBe(false)
    expect(isAnimated('webp', webp('VP8 ', 0x02))).toBe(false)
    expect(isAnimated('webp', new ArrayBuffer(4))).toBe(false)
    expect(isAnimated('gif', new ArrayBuffer(4))).toBe(true)
    expect(isAnimated('png', webp('VP8X', 0x02))).toBe(false)
  })
})
