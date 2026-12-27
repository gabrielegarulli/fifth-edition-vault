import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { mergeNoteFolders, type NoteFoldersSettings } from '../../../platform/model/folders'
import { MemoryVault } from '../../../platform/store/__fixtures__/memoryVault'
import { packSrdNotes, SRD_FOLDERS } from '../../../../scripts/srd-pack.mjs'
import { bodyHash, decideSrdWrite, inflateSrdArchive, seededWrite, seedSrdNotes, stampedWrite, type ShippedProperties, type SrdArchive } from './seed'

/**
 * The seeder (MYDND-185). The stamp is computed here with `node:crypto`, the
 * way the dnd-rules-engine's `noteGuard.ts` computes it, so the Web Crypto port is
 * checked against an implementation it does not share.
 */
const nodeHash = (body: string) =>
  `sha256-${crypto.createHash('sha256').update(body.replace(/\r\n/g, '\n').trimEnd()).digest('hex').slice(0, 12)}`

/** A note as the exporter writes one: frontmatter, its body's stamp, the body. */
function exported(title: string, body: string): string {
  return `---\ntitle: ${title}\nsource: SRD 5.2.1\nexport_hash: ${nodeHash(body)}\n---\n${body}`
}

const BARBARIAN_BODY = '\n# Barbarian\n\n- [[barbarian-path-of-the-berserker|Path of the Berserker]]\n'
const RAGE_BODY = '\n# Rage\n\nA feature of the [[classes/barbarian|Barbarian]].\n'

const base = (Name: string, folder: string) =>
  `filters:\n  and:\n    - file.ext == "md"\n    - file.inFolder("SRD 5.2.1/${folder}")\nviews:\n  - type: table\n    name: All ${Name}\n`

const ARCHIVE: SrdArchive = {
  notes: [
    { folder: 'classes', name: 'barbarian.md', text: exported('Barbarian', BARBARIAN_BODY) },
    { folder: 'variant-rules', name: 'rage.md', text: exported('Rage', RAGE_BODY) },
    { folder: 'spells', name: 'fireball.md', text: exported('Fireball', '\n# Fireball\n') },
  ],
  bases: [
    { folder: 'classes', name: 'Classes.base', text: base('Classes', 'classes') },
    { folder: 'spells', name: 'Spells.base', text: base('Spells', 'spells') },
  ],
  shipped: {},
}

const SRD: NoteFoldersSettings = mergeNoteFolders({ rulesRoot: 'SRD 5.2.1' })

describe('the stamp', () => {
  it('is noteGuard.ts’s hash, to the character', async () => {
    for (const body of [BARBARIAN_BODY, RAGE_BODY, 'a\r\nb  \r\n\r\n', '']) {
      expect(await bodyHash(body)).toBe(nodeHash(body))
    }
  })
})

describe('seedSrdNotes', () => {
  it('writes every note and base into SRD 5.2.1 on a fresh vault', async () => {
    const vault = new MemoryVault()
    const report = await seedSrdNotes(vault, ARCHIVE, SRD)

    expect(report).toEqual({ created: 5, updated: 0, unchanged: 0, preserved: [] })
    expect([...vault.files.keys()].sort()).toEqual([
      'SRD 5.2.1/Classes.base',
      'SRD 5.2.1/Spells.base',
      'SRD 5.2.1/classes/barbarian.md',
      'SRD 5.2.1/spells/fireball.md',
      'SRD 5.2.1/variant-rules/rage.md',
    ])
    // The default layout is the export's own: nothing is rewritten.
    expect(vault.files.get('SRD 5.2.1/variant-rules/rage.md')).toBe(ARCHIVE.notes[1].text)
    expect(vault.files.get('SRD 5.2.1/Classes.base')).toContain('file.inFolder("SRD 5.2.1/classes")')
  })

  it('puts each folder where its override says, and rewrites the bases and the class links to match', async () => {
    const folders = mergeNoteFolders({ rulesRoot: '', overrides: { classes: 'Rules/Character Classes', spells: 'Magic/Spells' } })
    const vault = new MemoryVault()
    await seedSrdNotes(vault, ARCHIVE, folders)

    expect(vault.files.has('Rules/Character Classes/barbarian.md')).toBe(true)
    expect(vault.files.has('Magic/Spells/fireball.md')).toBe(true)
    expect(vault.files.has('variant-rules/rage.md')).toBe(true)
    // No rules folder: the bases are at the top of the vault.
    expect(vault.files.get('Classes.base')).toContain('file.inFolder("Rules/Character Classes")')
    expect(vault.files.get('Spells.base')).toContain('file.inFolder("Magic/Spells")')

    const rage = vault.files.get('variant-rules/rage.md') ?? ''
    expect(rage).toContain('[[Rules/Character Classes/barbarian|Barbarian]]')
    expect(rage).not.toContain('[[classes/')
    // Restamped, so the plugin's own rewrite is not mistaken for an edit.
    const body = rage.slice(rage.indexOf('---\n', 4) + 4)
    expect(rage).toContain(`export_hash: ${nodeHash(body)}`)
    // A bare link names no folder and is left alone.
    expect(vault.files.get('Rules/Character Classes/barbarian.md')).toBe(ARCHIVE.notes[0].text)
  })

  it('leaves a class link alone when the classes folder still ends in classes', async () => {
    const vault = new MemoryVault()
    await seedSrdNotes(vault, ARCHIVE, mergeNoteFolders({ rulesRoot: 'D&D' }))
    expect(vault.files.get('D&D/variant-rules/rage.md')).toBe(ARCHIVE.notes[1].text)
  })

  it('writes nothing on a second run over the same vault, custom layout included', async () => {
    const folders = mergeNoteFolders({ overrides: { classes: 'Classes Elsewhere' } })
    const vault = new MemoryVault()
    await seedSrdNotes(vault, ARCHIVE, folders)
    const writes = vault.writes.length

    const again = await seedSrdNotes(vault, ARCHIVE, folders)
    expect(again).toEqual({ created: 0, updated: 0, unchanged: 5, preserved: [] })
    expect(vault.writes.length).toBe(writes)
  })

  it('never overwrites a note the user edited, nor one that is theirs', async () => {
    const vault = new MemoryVault()
    await seedSrdNotes(vault, ARCHIVE, SRD)
    const edited = `${vault.files.get('SRD 5.2.1/spells/fireball.md')}\nMy table rules it does 10d6.\n`
    vault.files.set('SRD 5.2.1/spells/fireball.md', edited)
    vault.files.set('SRD 5.2.1/classes/barbarian.md', '# My own barbarian\n')
    vault.files.set('SRD 5.2.1/Spells.base', 'views: []\n')

    const newer: SrdArchive = {
      ...ARCHIVE,
      notes: ARCHIVE.notes.map(n => ({ ...n, text: exported(n.name, `${split(n.text)}\nErrata.\n`) })),
    }
    const report = await seedSrdNotes(vault, newer, SRD)

    expect(report.preserved.sort()).toEqual([
      'SRD 5.2.1/Spells.base',
      'SRD 5.2.1/classes/barbarian.md',
      'SRD 5.2.1/spells/fireball.md',
    ])
    expect(vault.files.get('SRD 5.2.1/spells/fireball.md')).toBe(edited)
    expect(vault.files.get('SRD 5.2.1/classes/barbarian.md')).toBe('# My own barbarian\n')
    // The note nobody touched takes the errata.
    expect(report.updated).toBe(1)
    expect(vault.files.get('SRD 5.2.1/variant-rules/rage.md')).toContain('Errata.')
  })

  it('leaves an unedited note alone when only its frontmatter differs', async () => {
    const vault = new MemoryVault()
    await seedSrdNotes(vault, ARCHIVE, SRD)
    const path = 'SRD 5.2.1/spells/fireball.md'
    const retagged = (vault.files.get(path) ?? '').replace('source: SRD 5.2.1', 'source: "SRD 5.2.1"\ntags: [mine]')
    vault.files.set(path, retagged)

    const report = await seedSrdNotes(vault, ARCHIVE, SRD)
    expect(report.unchanged).toBe(5)
    expect(vault.files.get(path)).toBe(retagged)
  })

  it('writes over nothing that changed between the read and the write', async () => {
    const vault = new MemoryVault()
    const write = vault.write.bind(vault)
    vault.write = (p, transform) => {
      if (p.endsWith('fireball.md')) vault.files.set(p, 'typed in the meantime')
      return write(p, transform)
    }
    const report = await seedSrdNotes(vault, ARCHIVE, SRD)
    expect(report.preserved).toEqual(['SRD 5.2.1/spells/fireball.md'])
    expect(vault.files.get('SRD 5.2.1/spells/fireball.md')).toBe('typed in the meantime')
  })
})

describe('art through an update (MYDND-442)', () => {
  const block = (hp: number, art = '') => `\n\`\`\`statblock\nname: Ape\nhp: ${hp}\ncr: "1/2"\n${art}\`\`\`\n`
  const LINE = 'image: "[[bestiary/images/ape.webp]]"\n'
  const withArt = (hp: number) => exported('Ape', block(hp, LINE)).replace('export_hash', 'image: "bestiary/images/ape.webp"\nexport_hash')

  it('keeps the art in both places, under a stamp the next update still trusts', async () => {
    const { outcome, text } = await stampedWrite(withArt(19), exported('Ape', block(21)))
    expect(outcome).toBe('updated')
    expect(text).toBe(withArt(21))
    expect((await stampedWrite(text, exported('Ape', block(23)))).outcome).toBe('updated')
  })

  it('is no update when the art is all that differs', async () => {
    expect((await stampedWrite(withArt(19), exported('Ape', block(19)))).outcome).toBe('unchanged')
  })

  it('leaves a note alone whose art is only in its properties: that is the Bestiary’s to fix, not a rewrite', async () => {
    const before = exported('Ape', block(19)).replace('export_hash', 'image: "bestiary/images/ape.webp"\nexport_hash')
    expect((await stampedWrite(before, exported('Ape', block(19)))).outcome).toBe('unchanged')
  })

  it('reaches the vault through the seeder', async () => {
    const folder = 'bestiary' as const
    const vault = new MemoryVault({ 'SRD 5.2.1/bestiary/ape.md': withArt(19) })
    const report = await seedSrdNotes(vault, { notes: [{ folder, name: 'ape.md', text: exported('Ape', block(21)) }], bases: [], shipped: {} }, SRD)
    expect(report.updated).toBe(1)
    expect(vault.files.get('SRD 5.2.1/bestiary/ape.md')).toBe(withArt(21))
  })
})

describe('properties through an update (MYDND-476)', () => {
  const BODY = '\n# Ice Knife\n'
  /** A note with these properties, written as the exporter writes them. */
  const note = (properties: string, body = BODY) => `---\ntitle: Ice Knife\n${properties}export_hash: ${nodeHash(body)}\n---\n${body}`
  const OLD = note('damage_types: [cold, piercing]\nrange: 60 feet\n')
  const PACK = note('damage_types: [piercing, cold]\nrange: 60 feet\nupcast_dice: 1d6\n')
  const SHIPPED: ShippedProperties = {
    damage_types: { values: [['cold', 'piercing']] },
    upcast_dice: { values: [], absent: true },
  }
  const propertiesOf = (text: string) => parse(text.slice(4, text.indexOf('\n---\n', 4))) as Record<string, unknown>

  it('gives an unedited note the pack’s, byte for byte, when only its properties changed', async () => {
    expect(await seededWrite(OLD, PACK, SHIPPED)).toEqual({ outcome: 'updated', text: PACK })
    expect((await seededWrite(PACK, PACK, SHIPPED)).outcome).toBe('unchanged')
  })

  it('reads a shipped value through Obsidian’s re-quoting', async () => {
    const requoted = OLD.replace('damage_types: [cold, piercing]', 'damage_types:\n  - "cold"\n  - \'piercing\'')
    expect(await seededWrite(requoted, PACK, SHIPPED)).toEqual({ outcome: 'updated', text: PACK })
  })

  it('keeps what the person changed, added or took out, and still updates the rest', async () => {
    const theirs = OLD.replace('range: 60 feet\n', 'mine: true\n').replace('title: Ice Knife', 'title: Frost Dagger')
    const { outcome, text } = await seededWrite(theirs, PACK, SHIPPED)
    expect(outcome).toBe('updated')
    expect(propertiesOf(text)).toEqual({
      title: 'Frost Dagger',
      damage_types: ['piercing', 'cold'],
      upcast_dice: '1d6',
      mine: true,
      export_hash: nodeHash(BODY),
    })
    expect((await seededWrite(text, PACK, SHIPPED)).outcome).toBe('unchanged')
  })

  it('leaves the note alone when every difference is the person’s', async () => {
    const theirs = PACK.replace('[piercing, cold]', '[force]').replace('upcast_dice: 1d6\n', '')
    // `upcast_dice` was once absent, so its absence reads as ours; the rest is theirs.
    const only: ShippedProperties = { damage_types: SHIPPED.damage_types }
    expect((await seededWrite(theirs, PACK, only)).outcome).toBe('unchanged')
  })

  it('takes out a property the pack dropped, and keeps one the person had changed', async () => {
    const dropped: ShippedProperties = { range: { values: ['60 feet'] } }
    const pack = note('damage_types: [cold, piercing]\n')
    expect(await seededWrite(OLD, pack, dropped)).toEqual({ outcome: 'updated', text: pack })
    expect((await seededWrite(OLD.replace('60 feet', '90 feet'), pack, dropped)).outcome).toBe('unchanged')
  })

  it('keeps the person’s properties when the body is updated too', async () => {
    const newer = note('damage_types: [piercing, cold]\nrange: 60 feet\n', '\n# Ice Knife\n\nErrata.\n')
    const { outcome, text } = await seededWrite(OLD.replace('range:', 'tags: [mine]\nrange:'), newer, SHIPPED)
    expect(outcome).toBe('updated')
    expect(text).toContain('Errata.')
    expect(propertiesOf(text)).toMatchObject({ tags: ['mine'], damage_types: ['piercing', 'cold'], export_hash: nodeHash('\n# Ice Knife\n\nErrata.\n') })
  })

  it('corrects a monster’s property without losing its art from either place', async () => {
    const block = (art: string) => `\n\`\`\`statblock\nname: Ape\n${art}\`\`\`\n`
    const ART = 'image: "[[bestiary/images/ape.webp]]"\n'
    const before = note('cr: "1"\nimage: "bestiary/images/ape.webp"\n', block(ART))
    const { outcome, text } = await seededWrite(before, note('cr: "1/2"\n', block('')), { cr: { values: ['1'] } })
    expect(outcome).toBe('updated')
    expect(text).toBe(note('cr: "1/2"\nimage: "bestiary/images/ape.webp"\n', block(ART)))
  })

  it('touches no property of a note whose body was edited, or that has no stamp', async () => {
    expect((await seededWrite(`${OLD}\nMine.\n`, PACK, SHIPPED)).outcome).toBe('preserved')
    expect((await seededWrite(OLD.replace(/export_hash.*\n/, ''), PACK, SHIPPED)).outcome).toBe('preserved')
  })

  it('reaches the vault through the seeder, by the note’s folder and name', async () => {
    const vault = new MemoryVault({ 'SRD 5.2.1/spells/ice-knife.md': OLD })
    const archive: SrdArchive = { notes: [{ folder: 'spells', name: 'ice-knife.md', text: PACK }], bases: [], shipped: { 'spells/ice-knife.md': SHIPPED } }
    expect((await seedSrdNotes(vault, archive, SRD)).updated).toBe(1)
    expect(vault.files.get('SRD 5.2.1/spells/ice-knife.md')).toBe(PACK)
    expect((await seedSrdNotes(vault, archive, SRD)).unchanged).toBe(1)
  })
})

describe('decideSrdWrite', () => {
  it('calls a note with frontmatter it cannot read the user’s', async () => {
    const outcome = await decideSrdWrite('---\n: [\n---\nbody\n', { path: 'x.md', text: ARCHIVE.notes[2].text, kind: 'note' })
    expect(outcome).toBe('preserved')
  })
})

describe('the archive', () => {
  it('round-trips through srd-pack.mjs and DecompressionStream', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srd-pack-'))
    try {
      for (const folder of SRD_FOLDERS) {
        fs.mkdirSync(path.join(dir, folder))
        fs.writeFileSync(path.join(dir, folder, `${folder}-one.md`), exported(folder, `\n# ${folder} ✓ ō\n`))
        const Name = folder.replace(/(^|-)(.)/g, (_m, _d, c: string) => c.toUpperCase())
        fs.writeFileSync(path.join(dir, `${Name}.base`), base(Name, folder))
      }
      const packed = packSrdNotes(dir)
      expect(packed).toMatchObject({ notes: SRD_FOLDERS.length, bases: SRD_FOLDERS.length })

      const archive = await inflateSrdArchive(packed.data)
      expect(archive.notes).toHaveLength(SRD_FOLDERS.length)
      expect(archive.notes.find(n => n.folder === 'magic-items')?.text).toContain('# magic-items ✓ ō')
      expect(archive.bases.map(b => b.folder).sort()).toEqual([...SRD_FOLDERS].sort())
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refuses an archive that is not the pack’s shape', async () => {
    const { deflateRawSync } = await import('node:zlib')
    const pack = (archive: unknown) => deflateRawSync(Buffer.from(JSON.stringify(archive))).toString('base64')
    await expect(inflateSrdArchive(pack({ notes: [{ folder: 'nope', name: 'a.md', text: '' }], bases: [], shipped: {} }))).rejects.toThrow(/not the shape/)
    await expect(inflateSrdArchive(pack({ notes: [], bases: [] }))).rejects.toThrow(/not the shape/)
    await expect(inflateSrdArchive(pack({ notes: [], bases: [], shipped: { 'a.md': { cr: {} } } }))).rejects.toThrow(/not the shape/)
    expect(await inflateSrdArchive(pack({ notes: [], bases: [], shipped: {} }))).toEqual({ notes: [], bases: [], shipped: {} })
  })
})

/** A note's body: what follows its frontmatter. */
function split(text: string): string {
  return text.slice(text.indexOf('---\n', 4) + 4)
}
