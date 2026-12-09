import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { setMonsterImage } from './monsterArt'

const NOTE = `---
title: Goblin Warrior
type: humanoid
cr: 1/4
tags:
  - monster
export_hash: sha256-abc
---

\`\`\`statblock
name: Goblin Warrior
hp: 10
\`\`\`
`

const frontmatterOf = (text: string) => parse(text.split('---\n')[1]) as Record<string, unknown>

describe('setMonsterImage', () => {
  it('writes image: in one write, leaving the body and every other key as they were', async () => {
    const vault = new MemoryVault({ 'bestiary/goblin-warrior.md': NOTE })
    const outcome = await setMonsterImage(vault, 'bestiary/goblin-warrior.md', 'bestiary/images/goblin-warrior.webp', { replace: false })

    expect(outcome).toBe('written')
    expect(vault.writes).toEqual(['bestiary/goblin-warrior.md'])
    const text = vault.files.get('bestiary/goblin-warrior.md')!
    const fm = frontmatterOf(text)
    expect(fm.image).toBe('bestiary/images/goblin-warrior.webp')
    // `1/4` stays a string, quoted on the way out, and the hash is untouched.
    expect(fm.cr).toBe('1/4')
    expect(fm.export_hash).toBe('sha256-abc')
    expect(fm.tags).toEqual(['monster'])
    expect(text).toContain('image: "bestiary/images/goblin-warrior.webp"')
    expect(text.slice(text.indexOf('```statblock'))).toBe(NOTE.slice(NOTE.indexOf('```statblock')))
  })

  it('keeps a note that already has art unless asked to replace it', async () => {
    const curated = NOTE.replace('type: humanoid', 'type: humanoid\nimage: attachments/Goblin.webp')
    const vault = new MemoryVault({ 'bestiary/goblin-warrior.md': curated })

    expect(await setMonsterImage(vault, 'bestiary/goblin-warrior.md', 'bestiary/images/goblin-warrior.webp', { replace: false })).toBe('kept')
    expect(vault.writes).toEqual([])
    expect(vault.files.get('bestiary/goblin-warrior.md')).toBe(curated)

    expect(await setMonsterImage(vault, 'bestiary/goblin-warrior.md', 'bestiary/images/goblin-warrior.webp', { replace: true })).toBe('written')
    expect(frontmatterOf(vault.files.get('bestiary/goblin-warrior.md')!).image).toBe('bestiary/images/goblin-warrior.webp')
  })

  it('refuses a note that is not there rather than creating one', async () => {
    const vault = new MemoryVault({})
    await expect(setMonsterImage(vault, 'bestiary/nobody.md', 'x.webp', { replace: true })).rejects.toThrow(/no note/)
    expect(vault.files.size).toBe(0)
  })

  it('refuses frontmatter it cannot read, and writes nothing', async () => {
    const broken = '---\ntitle: [unclosed\n---\nbody\n'
    const vault = new MemoryVault({ 'bestiary/broken.md': broken })
    await expect(setMonsterImage(vault, 'bestiary/broken.md', 'x.webp', { replace: true })).rejects.toThrow(/not valid YAML/)
    expect(vault.files.get('bestiary/broken.md')).toBe(broken)
  })
})
