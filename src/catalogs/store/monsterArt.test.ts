import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { bodyHash } from '../../compendium'
import { completeMonsterImage, setMonsterImage } from './monsterArt'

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

const PATH = 'bestiary/goblin-warrior.md'
const ART = 'bestiary/images/goblin-warrior.webp'

const frontmatterOf = (text: string) => parse(text.split('---\n')[1]) as Record<string, unknown>

describe('setMonsterImage', () => {
  it('names the art in the properties and in the block, in one write, and changes nothing else', async () => {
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
    // The block is where Atlas looks (MYDND-442): one line more, the rest as it was.
    expect(text.slice(text.indexOf('```statblock'))).toBe('```statblock\nname: Goblin Warrior\nhp: 10\nimage: "[[bestiary/images/goblin-warrior.webp]]"\n```\n')
  })

  it('keeps a note that already has art unless asked to replace it', async () => {
    const curated = NOTE.replace('type: humanoid', 'type: humanoid\nimage: attachments/Goblin.webp').replace('hp: 10', 'hp: 10\nimage: "[[attachments/Goblin.webp]]"')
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

  it('refuses a block it cannot read, and writes nothing', async () => {
    const broken = NOTE.replace('hp: 10', 'hp: [unclosed')
    const vault = new MemoryVault({ [PATH]: broken })
    await expect(setMonsterImage(vault, PATH, ART, { replace: true })).rejects.toThrow(/`statblock` block in bestiary\/goblin-warrior.md cannot be read/)
    expect(vault.files.get(PATH)).toBe(broken)
  })

  it('moves the stamp of an unedited note with its body, and leaves an edited one’s stale', async () => {
    const body = NOTE.slice(NOTE.indexOf('---\n', 4) + 4)
    const unedited = NOTE.replace('sha256-abc', await bodyHash(body))
    const vault = new MemoryVault({ [PATH]: unedited, 'bestiary/edited.md': NOTE })
    await setMonsterImage(vault, PATH, ART, { replace: false })
    await setMonsterImage(vault, 'bestiary/edited.md', ART, { replace: false })

    const text = vault.files.get(PATH)!
    expect(frontmatterOf(text).export_hash).toBe(await bodyHash(text.slice(text.indexOf('---\n', 4) + 4)))
    expect(frontmatterOf(text).export_hash).not.toBe(await bodyHash(body))
    expect(frontmatterOf(vault.files.get('bestiary/edited.md')!).export_hash).toBe('sha256-abc')
  })

  it('works the write out again over a note that changed under it', async () => {
    const vault = new MemoryVault({ [PATH]: NOTE })
    const write = vault.write.bind(vault)
    let meddled = false
    vault.write = (path, transform) => {
      if (!meddled) vault.files.set(path, NOTE.replace('hp: 10', 'hp: 12'))
      meddled = true
      return write(path, transform)
    }
    expect(await setMonsterImage(vault, PATH, ART, { replace: false })).toBe('written')
    expect(vault.files.get(PATH)).toContain('hp: 12\nimage: "[[bestiary/images/goblin-warrior.webp]]"')
  })
})

describe('completeMonsterImage', () => {
  it('shows Atlas the note’s own art, once', async () => {
    const vault = new MemoryVault({ [PATH]: NOTE.replace('type: humanoid', 'type: humanoid\nimage: attachments/Goblin.webp') })
    expect(await completeMonsterImage(vault, PATH)).toBe('written')
    expect(vault.files.get(PATH)).toContain('hp: 10\nimage: "[[attachments/Goblin.webp]]"')
    expect(await completeMonsterImage(vault, PATH)).toBe('kept')
    expect(vault.writes).toEqual([PATH])
  })

  it('leaves a note with no art alone', async () => {
    const vault = new MemoryVault({ [PATH]: NOTE })
    expect(await completeMonsterImage(vault, PATH)).toBe('kept')
    expect(vault.writes).toEqual([])
  })
})
