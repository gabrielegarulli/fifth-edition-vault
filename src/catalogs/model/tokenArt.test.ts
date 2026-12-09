import { describe, expect, it } from 'vitest'

import { artPath, CREATURE_TYPES, creatureTypeOf, TYPE_TOKEN_KEYS, typeTokenKey, typeTokenSvg } from './tokenArt'

describe('creatureTypeOf', () => {
  it.each([
    ['humanoid', 'humanoid'],
    ['Humanoid (Elf)', 'humanoid'],
    ['celestial or fiend', 'celestial'],
    ['swarm of Tiny beasts', 'beast'],
    ['Undead', 'undead'],
  ])('%s is drawn as %s', (type, expected) => {
    expect(creatureTypeOf(type)).toBe(expected)
  })

  it('answers null, the generic token, for no type or one outside the fourteen', () => {
    expect(creatureTypeOf(null)).toBeNull()
    expect(creatureTypeOf('')).toBeNull()
    expect(creatureTypeOf('creature')).toBeNull()
  })

  it('keys a type token by the type, or `other`', () => {
    expect(typeTokenKey('Fiend (Devil)')).toBe('fiend')
    expect(typeTokenKey('creature')).toBe('other')
    expect(typeTokenKey(null)).toBe('other')
  })
})

describe('artPath', () => {
  it('puts the art beside the note, in images/, named by its slug, as webp: where the exporter looks first', () => {
    expect(artPath('bestiary/aboleth.md')).toBe('bestiary/images/aboleth.webp')
    expect(artPath('Homebrew/monsters/mud-thing.md')).toBe('Homebrew/monsters/images/mud-thing.webp')
    expect(artPath('loose.md')).toBe('images/loose.webp')
  })
})

describe('typeTokenSvg', () => {
  it('draws a distinct, self-contained token for each type and the generic one', () => {
    const all = TYPE_TOKEN_KEYS.map(typeTokenSvg)
    expect(new Set(all).size).toBe(CREATURE_TYPES.length + 1)
    expect(TYPE_TOKEN_KEYS).toHaveLength(15)
    for (const svg of all) {
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
      // Rasterised as an <img>, so nothing it draws may depend on CSS.
      expect(svg).not.toContain('var(')
      expect(svg).not.toContain('currentColor')
    }
  })
})
