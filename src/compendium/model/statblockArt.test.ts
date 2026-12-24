import { describe, expect, it } from 'vitest'

import { statblockArt, statblockImage, withStatblockImage } from './statblockArt'

/** The one line that lets Atlas see a monster's art (MYDND-442). */

const note = (block: string) => `---\ntitle: Ape\n---\n\n\`\`\`statblock\n${block}\n\`\`\`\n\nLore under it.\n`
const PATH = 'bestiary/images/ape.webp'
const LINE = 'image: "[[bestiary/images/ape.webp]]"'

describe('statblockArt', () => {
  it('says whether the block names art, by any key Atlas reads', () => {
    expect(statblockArt(note('name: Ape'))).toBe('missing')
    expect(statblockArt(note('name: Ape\nimage:'))).toBe('missing')
    expect(statblockArt(note('name: Ape\nimage: ape.webp'))).toBe('named')
    expect(statblockArt(note('name: Ape\ntoken: ape.webp'))).toBe('named')
    // YAML reads a bare link as a list in a list.
    expect(statblockArt(note('name: Ape\nimage: [[ape.webp]]'))).toBe('named')
  })

  it('tells no block from a block it cannot read', () => {
    expect(statblockArt('---\nstatblock: true\nimage: ape.webp\n---\n')).toBe('none')
    expect(statblockArt(note(''))).toBe('none')
    expect(statblockArt(note('name: [unclosed'))).toBe('unreadable')
  })
})

describe('statblockImage', () => {
  it('links a path, and leaves a link, an address and an unlinkable path as they are', () => {
    expect(statblockImage(PATH)).toBe('[[bestiary/images/ape.webp]]')
    for (const same of ['[[ape.webp]]', 'https://example.com/ape.webp', 'art/ape #2.webp']) expect(statblockImage(same)).toBe(same)
  })
})

describe('withStatblockImage', () => {
  it('adds one line after cr, and changes nothing else', () => {
    const block = 'name: Ape\nstats: [16, 14, 14, 6, 12, 7]\ncr: "1/2"\ntraits:\n  - name: Climb\n    desc: "It climbs."'
    expect(withStatblockImage(note(block), PATH, { replace: false })).toBe(note(block.replace('cr: "1/2"', `cr: "1/2"\n${LINE}`)))
  })

  it('goes past a cr of several lines, and to the end of a block without one', () => {
    expect(withStatblockImage(note('cr:\n  base: 5\n  lair: 6\nhp: 10'), PATH, { replace: false })).toBe(note(`cr:\n  base: 5\n  lair: 6\n${LINE}\nhp: 10`))
    expect(withStatblockImage(note('name: Ape'), PATH, { replace: false })).toBe(note(`name: Ape\n${LINE}`))
  })

  it('keeps art the block names, unless asked to replace it', () => {
    const curated = note('name: Ape\nimage: "[[Ape.webp]]"\nhp: 10')
    expect(withStatblockImage(curated, PATH, { replace: false })).toBe(curated)
    expect(withStatblockImage(curated, PATH, { replace: true })).toBe(note(`name: Ape\nhp: 10\n${LINE}`))
  })

  it('fills an empty image: rather than writing a second one', () => {
    expect(withStatblockImage(note('name: Ape\nimage:\nhp: 10'), PATH, { replace: false })).toBe(note(`name: Ape\nhp: 10\n${LINE}`))
  })

  it('refuses a block it cannot read, and leaves a note with none as it is', () => {
    expect(withStatblockImage(note('name: [unclosed'), PATH, { replace: true })).toBeNull()
    const properties = '---\nstatblock: true\n---\nText.\n'
    expect(withStatblockImage(properties, PATH, { replace: true })).toBe(properties)
  })
})
