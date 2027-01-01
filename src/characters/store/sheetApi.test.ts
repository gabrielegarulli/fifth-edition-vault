// The API other plugins call (MYDND-556): who is written, who is left alone,
// and what a receipt takes back.

import { describe, expect, it } from 'vitest'

import { extractVitalsFromNote } from '../../characterModel'
import { FailingVault } from '../../platform/store/__fixtures__/failingVault'
import { InterleavingVault } from '../../platform/store/__fixtures__/interleavingVault'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { createCharacterStores } from './characterStores'
import { createSheetApi } from './sheetApi'

const GIBBS = 'characters/Gibbs.md'
const ANA = 'party/Ana.md'
const GOBLIN = 'bestiary/goblin.md'

const character = (name: string, vitals: string[] = []): string =>
  [
    '---', `name: "${name}"`, 'vc_ddb_id: "1"', '---', '', 'Raised by bears.', '',
    '```charsheet', 'version: 1', `name: "${name}"`, 'ddb_id: "1"', 'level: 5', 'hp:', '  current: 12', '  max: 40', '  temp: 0',
    'class_resources:', '  - key: "ki"', '    name: "Ki"', '    max: 5', '    resets: "short_rest"', '```', '',
    ...(vitals.length ? ['```vault-vitals', ...vitals, '```', ''] : []),
  ].join('\n')

const TIRED = ['hp:', '  damage: 20', '  temp: 3', 'exhaustion: 2', 'spell_slots_used:', '  "1": 2', 'feature_uses_used:', '  ki: 4']

function setup(vault: MemoryVault = new MemoryVault()) {
  vault.files.set(GIBBS, character('Gibbs', TIRED))
  vault.files.set(ANA, character('Ana'))
  vault.files.set(GOBLIN, '---\nname: "Goblin"\n---\n\nSmall.\n')
  const { vitals } = createCharacterStores(vault)
  const api = createSheetApi(vitals, path => vault.read(path))
  return { vault, vitals, api, now: (path: string) => extractVitalsFromNote(vault.files.get(path) ?? '') }
}

describe('a rest', () => {
  it('is a long rest on every sheet, each in one write, the one with no vitals yet included', async () => {
    const { api, now, vault } = setup()
    const { answers, receipt } = await api.rest([GIBBS, ANA], 'long')

    expect(answers).toEqual([
      { character: GIBBS, name: 'Gibbs', status: 'done', exhaustion: 1 },
      { character: ANA, name: 'Ana', status: 'done', exhaustion: 0 },
    ])
    expect(receipt).not.toBeNull()
    expect(now(GIBBS)).toMatchObject({ damage: 0, temp: 0, exhaustion: 1, spellSlotsUsed: {}, featureUsesUsed: {} })
    expect(now(ANA)).toMatchObject({ present: true, damage: 0 })
    expect(vault.writes).toEqual([GIBBS, ANA])
  })

  it('short gives back what the sheet says a short rest does, and heals nothing', async () => {
    const { api, now } = setup()
    await api.rest([GIBBS], 'short')
    expect(now(GIBBS)).toMatchObject({ damage: 20, temp: 3, exhaustion: 2, spellSlotsUsed: { '1': 2 }, featureUsesUsed: {} })
  })

  it('counts a character named twice once', async () => {
    const { api, now } = setup()
    expect((await api.rest([GIBBS, GIBBS], 'long')).answers).toHaveLength(1)
    expect(now(GIBBS).exhaustion).toBe(1)
  })

  it('refuses a rest it does not know, and writes nothing', async () => {
    const { api, vault } = setup()
    await expect(api.rest([GIBBS], 'nap' as never)).rejects.toThrow(TypeError)
    expect(vault.writes).toEqual([])
  })
})

describe('who is left out', () => {
  it('skips and names a note that is not a character and one that is not there, and creates neither', async () => {
    const { api, vault } = setup()
    const before = vault.files.get(GOBLIN)
    const { answers, receipt } = await api.rest([GOBLIN, 'characters/Nobody.md'], 'long')

    expect(answers).toMatchObject([
      { name: 'goblin', status: 'skipped' },
      { name: 'Nobody', status: 'skipped' },
    ])
    expect(answers.every(a => a.reason)).toBe(true)
    expect(receipt).toBeNull()
    expect(vault.files.get(GOBLIN)).toBe(before)
    expect(vault.files.has('characters/Nobody.md')).toBe(false)
  })

  it('fails a character whose vitals cannot be read, leaves its note as it is, and still writes the others', async () => {
    const { api, vault, now } = setup()
    const broken = character('Gibbs', ['hp: 7'])
    vault.files.set(GIBBS, broken)
    const { answers } = await api.rest([GIBBS, ANA], 'long')

    expect(answers.map(a => a.status)).toEqual(['failed', 'done'])
    expect(answers[0].reason).toContain('vault-vitals')
    expect(vault.files.get(GIBBS)).toBe(broken)
    expect(now(ANA).present).toBe(true)
  })

  it('fails a character with no sheet to read, and gives it no vitals', async () => {
    const { api, vault } = setup()
    const bare = '---\nvc_ddb_id: "1"\n---\n\nNo sheet.\n'
    vault.files.set(GIBBS, bare)
    expect((await api.addExhaustion([GIBBS], 1)).answers[0].status).toBe('failed')
    expect(vault.files.get(GIBBS)).toBe(bare)
  })

  it('goes on past a write the disk refuses', async () => {
    const vault = new FailingVault()
    const { api, now } = setup(vault)
    vault.failNextWrite(path => path === GIBBS)
    const { answers } = await api.rest([GIBBS, ANA], 'long')
    expect(answers).toMatchObject([{ status: 'failed', reason: 'The disk is full.' }, { status: 'done' }])
    expect(now(GIBBS).damage).toBe(20)
  })
})

describe('Exhaustion', () => {
  it('adds levels to what there is, and stops at 6', async () => {
    const { api, now } = setup()
    expect((await api.addExhaustion([GIBBS], 1)).answers[0].exhaustion).toBe(3)
    expect((await api.addExhaustion([GIBBS], 5)).answers[0].exhaustion).toBe(6)
    expect(now(GIBBS).exhaustion).toBe(6)
  })

  it.each([0, -1, 1.5, 7, Number.NaN])('refuses %s levels', async levels => {
    const { api, vault } = setup()
    await expect(api.addExhaustion([GIBBS], levels)).rejects.toThrow(RangeError)
    expect(vault.writes).toEqual([])
  })
})

describe('look', () => {
  it('tells who could be written to and how exhausted they are, and writes nothing', async () => {
    const { api, vault } = setup()
    expect(await api.look([GIBBS, GOBLIN])).toMatchObject([
      { name: 'Gibbs', status: 'done', exhaustion: 2 },
      { name: 'goblin', status: 'skipped' },
    ])
    expect(vault.writes).toEqual([])
  })
})

describe('undo', () => {
  it('puts the vitals back as they were, a character with no block before included', async () => {
    const { api, now } = setup()
    const was = now(GIBBS)
    const { receipt } = await api.rest([GIBBS, ANA], 'long')
    expect((await api.undo(receipt!)).map(a => a.status)).toEqual(['done', 'done'])
    expect({ ...now(GIBBS), updatedAt: null }).toEqual({ ...was, updatedAt: null })
    // 12 of 40 in the sheet itself: the rest healed 28, and they are gone again.
    expect(now(ANA).damage).toBe(28)
  })

  it('takes a journey back, the latest change first', async () => {
    const { api, now } = setup()
    const tired = await api.addExhaustion([GIBBS], 1)
    const rested = await api.rest([GIBBS], 'long')
    await api.undo(rested.receipt!)
    await api.undo(tired.receipt!)
    expect(now(GIBBS)).toMatchObject({ exhaustion: 2, damage: 20 })
  })

  it('leaves a sheet that has changed since, and still takes back the others', async () => {
    const { api, vitals, now } = setup()
    const { receipt } = await api.rest([GIBBS, ANA], 'long')
    await vitals.mutate(GIBBS, v => ({ ...v, damage: 5 }))
    expect((await api.undo(receipt!)).map(a => a.status)).toEqual(['skipped', 'done'])
    expect(now(GIBBS)).toMatchObject({ damage: 5, exhaustion: 1 })
  })

  it('judges the note as it is in the write, not as it was read', async () => {
    const vault = new InterleavingVault()
    const { api, vitals, now } = setup(vault)
    const { receipt } = await api.rest([GIBBS], 'long')
    vault.beforeNextWrite(GIBBS, () => vitals.mutate(GIBBS, v => ({ ...v, damage: 9 })))
    expect((await api.undo(receipt!))[0].status).toBe('skipped')
    expect(now(GIBBS).damage).toBe(9)
  })

  it('does a sheet once, and refuses a receipt it did not give', async () => {
    const { api, now } = setup()
    const { receipt } = await api.addExhaustion([GIBBS], 1)
    await api.undo(receipt!)
    expect(await api.undo(receipt!)).toEqual([])
    expect(now(GIBBS).exhaustion).toBe(2)
    await expect(api.undo({})).rejects.toThrow('not known')
  })
})
