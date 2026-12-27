import { describe, expect, it } from 'vitest'

import { buildSheet } from '../../characterModel/model/ddb/derive'
import type { Sheet } from '../../characterModel/model/sheet/sheet'
import { emptyVitals, extractVitalsFromNote, spendSlot, writeVitalsToNote, type Vitals } from '../../characterModel/model/vitals'
import { createState } from '../../app/model/state'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { parseNote, serialiseNote } from '../../platform/store/note'
import { atlasCounters, COUNTERS_STAMP_KEY, pressedCounters } from './atlasCounters'
import { VAULT_SHEET_TEMPLATE_ID } from './atlasMirror'
import { renderNote, type CharacterNoteSettings } from './characters'
import { createCharacterStores } from './characterStores'

/**
 * A counter pressed on Atlas's card, counted into `vault-vitals` (MYDND-436).
 * A press is written the way Atlas 0.24.0 writes one: straight into the
 * frontmatter, every row of the field again, with its own `templateMax`.
 */

const PATH = 'characters/Mira.md'
const ON: CharacterNoteSettings = { folder: 'characters', exposeToAtlas: true, atlasTemplateId: '5e-2024-character-sheet-4r8tqz' }
const SYNCED = '2026-12-26T12:00:00.000Z'

const sheet = (overrides: Partial<Sheet> = {}): Sheet => ({
  ...buildSheet(
    { name: 'Mira', level: 7, stats: [], baseHitPoints: 40, classes: [{ level: 7, definition: { name: 'Fighter', hitDice: 10 } }] },
    '1',
  ),
  hit_dice: [
    { label: 'Fighter', formula: '5d10' },
    { label: 'Warlock', formula: '2d8' },
  ],
  spell_slots: { '1': 4, '2': 5 },
  pact_slots: { '2': 2 },
  class_resources: [
    { key: 'second_wind', name: 'Second Wind', uses: 3, resets: 'short_rest' },
    { key: 'rage', name: 'Rage', uses: 2, resets: 'long_rest' },
    { key: 'luck', name: 'Luck', uses: 3, resets: null },
  ],
  ...overrides,
})

interface Row {
  name: string
  max: number
  used: number
}

const vaultOf = (s = sheet(), settings = ON) => new MemoryVault({ [PATH]: renderNote(s, settings, '', SYNCED) })
const noteOf = async (vault: MemoryVault): Promise<string> => (await vault.read(PATH)) ?? ''
const vitalsOf = async (vault: MemoryVault): Promise<Vitals> => extractVitalsFromNote(await noteOf(vault))
const fmOf = async (vault: MemoryVault) => parseNote(await noteOf(vault)).frontmatter

/** Atlas's own write of a press: the row's new count, by the field and the row's name. */
async function press(vault: MemoryVault, field: string, name: string, used: number): Promise<void> {
  await vault.write(PATH, markdown => {
    const { frontmatter, body } = parseNote(markdown)
    const rows = frontmatter[field] as Row[]
    expect(rows.map(r => r.name)).toContain(name)
    return serialiseNote({
      frontmatter: { ...frontmatter, [field]: rows.map(r => ({ ...r, ...(r.name === name ? { used } : {}), templateMax: r.max })) },
      body,
    })
  })
}

describe('a counter pressed in Atlas', () => {
  it.each<[string, string, number, (v: Vitals) => unknown, unknown]>([
    ['slots', '1st level', 3, v => v.spellSlotsUsed, { '1': 3 }],
    ['slots', '2nd level', 1, v => [v.spellSlotsUsed, v.pactSlotsUsed], [{ '2': 1 }, 0]],
    ['slots', '2nd level (Pact)', 2, v => [v.spellSlotsUsed, v.pactSlotsUsed], [{}, 2]],
    ['class_resources', 'Second Wind', 2, v => v.featureUsesUsed, { second_wind: 2 }],
    ['hit_dice_pool', 'd8 (Warlock)', 1, v => v.hitDiceSpent, { Warlock: 1 }],
    ['death_save_success', 'Success', 2, v => v.deathSaves, { successes: 2, failures: 0 }],
    ['death_save_failure', 'Failure', 1, v => v.deathSaves, { successes: 0, failures: 1 }],
    ['heroic_inspiration', 'Inspiration', 0, v => v.heroicInspiration, true],
  ])('%s, %s: lands in the vitals', async (field, name, used, read, expected) => {
    const vault = vaultOf()
    await press(vault, field, name, used)
    await createCharacterStores(vault).foldAtlasCounters(PATH)

    expect(read(await vitalsOf(vault))).toEqual(expected)
    // Mirrored back as pressed, and stamped, so nothing is left to fold.
    const fm = await fmOf(vault)
    expect((fm[field] as Row[]).find(r => r.name === name)?.used).toBe(used)
    expect(pressedCounters(fm)).toBe('')
  })

  // MYDND-501.
  it('shows a character killed outright as three failures, and one taken back undoes it', async () => {
    const vault = vaultOf()
    const { vitals, foldAtlasCounters } = createCharacterStores(vault)
    await vitals.mutate(PATH, v => ({ ...v, damage: 40, instantDeath: true }))
    expect((await fmOf(vault)).death_save_failure).toEqual([{ name: 'Failure', max: 3, used: 3 }])
    // Showing it is not a press: nothing folds, and the death stays its own key.
    await foldAtlasCounters(PATH)
    expect(await vitalsOf(vault)).toMatchObject({ instantDeath: true, deathSaves: { failures: 0 } })

    await press(vault, 'death_save_failure', 'Failure', 2)
    await foldAtlasCounters(PATH)
    expect(await vitalsOf(vault)).toMatchObject({ instantDeath: false, deathSaves: { failures: 2 } })
  })

  it('given back, by a rest there, is given back on the sheet', async () => {
    const vault = vaultOf()
    const { vitals, foldAtlasCounters } = createCharacterStores(vault)
    await vitals.mutate(PATH, v => ({ ...v, featureUsesUsed: { second_wind: 3, rage: 1 } }))
    await press(vault, 'class_resources', 'Second Wind', 0)
    await foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).featureUsesUsed).toEqual({ rage: 1 })
  })

  it('and a slot spent here before the fold ran are two slots', async () => {
    const vault = vaultOf()
    await press(vault, 'slots', '1st level', 1)
    await createState(vault).vitals.mutate(PATH, v => spendSlot(v, 1, 4))
    expect((await vitalsOf(vault)).spellSlotsUsed).toEqual({ '1': 2 })
  })

  it('counts by how much it moved, over what a Sync spent in the fence meanwhile', async () => {
    const vault = vaultOf()
    // A Sync writes the note's text whole: the fence moves and the card's copy does not.
    await vault.write(PATH, md => writeVitalsToNote(md, { ...emptyVitals(), present: true, spellSlotsUsed: { '1': 2 } }, SYNCED))
    await press(vault, 'slots', '1st level', 1)
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).spellSlotsUsed).toEqual({ '1': 3 })
  })

  it('never goes past the maximum the sheet has', async () => {
    const vault = vaultOf()
    await press(vault, 'class_resources', 'Rage', 9)
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).featureUsesUsed).toEqual({ rage: 2 })
  })

  // Before MYDND-401 a note counted both kinds by rank: 4 spent of 3 ordinary is one pact slot.
  it('leaves the ordinary slots of an old note alone when a pact one is pressed', async () => {
    const vault = vaultOf()
    const { vitals, foldAtlasCounters } = createCharacterStores(vault)
    await vitals.mutate(PATH, v => ({ ...v, spellSlotsUsed: { '2': 4 } }))
    await press(vault, 'slots', '2nd level (Pact)', 2)
    await foldAtlasCounters(PATH)
    const v = await vitalsOf(vault)
    expect([v.spellSlotsUsed, v.pactSlotsUsed]).toEqual([{ '2': 3 }, 2])
  })

  it('tells two rows of one name apart by their order', async () => {
    const twice = sheet({
      class_resources: [
        { key: 'a', name: 'Channel', uses: 2, resets: null },
        { key: 'b', name: 'Channel', uses: 2, resets: null },
      ],
    })
    const vault = vaultOf(twice)
    await vault.write(PATH, markdown => {
      const { frontmatter, body } = parseNote(markdown)
      ;(frontmatter.class_resources as Row[])[1].used = 1
      return serialiseNote({ frontmatter, body })
    })
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).featureUsesUsed).toEqual({ b: 1 })
  })

  it('keeps the damage the import knew of when it is the first thing to write the vitals', async () => {
    const hurt = sheet()
    const vault = vaultOf({ ...hurt, hp: { ...hurt.hp, max: 40, current: 31 } })
    await press(vault, 'slots', '1st level', 1)
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).damage).toBe(9)
  })
})

describe('what is not a press', () => {
  it('a fence changed by hand: the card follows it, and it is not undone', async () => {
    const vault = vaultOf()
    await vault.write(PATH, md => writeVitalsToNote(md, { ...emptyVitals(), present: true, spellSlotsUsed: { '1': 2 } }, SYNCED))
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).spellSlotsUsed).toEqual({ '1': 2 })
    expect(((await fmOf(vault)).slots as Row[])[0].used).toBe(2)
  })

  it('a note mirrored before there was a stamp: its counters are written over, once', async () => {
    const vault = vaultOf()
    await press(vault, 'slots', '1st level', 3)
    await vault.write(PATH, markdown => {
      const { frontmatter, body } = parseNote(markdown)
      delete frontmatter[COUNTERS_STAMP_KEY]
      return serialiseNote({ frontmatter, body })
    })
    expect(pressedCounters(await fmOf(vault))).toBe('')
    await createCharacterStores(vault).foldAtlasCounters(PATH)
    expect((await vitalsOf(vault)).present).toBe(false)
    expect((await fmOf(vault))[COUNTERS_STAMP_KEY]).toContain('slots 0 1st level')
  })

  it('a row Atlas holds that the mirror never wrote', async () => {
    const vault = vaultOf()
    await vault.write(PATH, markdown => {
      const { frontmatter, body } = parseNote(markdown)
      ;(frontmatter.class_resources as Row[]).push({ name: 'Mine', max: 3, used: 2 })
      return serialiseNote({ frontmatter, body })
    })
    expect(pressedCounters(await fmOf(vault))).toBe('')
  })

  it('a note folded already: folding again changes no byte', async () => {
    const vault = vaultOf()
    await press(vault, 'slots', '1st level', 1)
    const { foldAtlasCounters } = createCharacterStores(vault)
    await foldAtlasCounters(PATH)
    const once = await noteOf(vault)
    await foldAtlasCounters(PATH)
    expect(await noteOf(vault)).toBe(once)
  })

  it('our own template, which has no counters of Atlas\'s', async () => {
    const vault = vaultOf(sheet(), { ...ON, atlasTemplateId: VAULT_SHEET_TEMPLATE_ID })
    expect((await fmOf(vault))[COUNTERS_STAMP_KEY]).toBeUndefined()
  })
})

it('refuses, and changes nothing, where the vitals cannot be read', async () => {
  const vault = vaultOf()
  await press(vault, 'slots', '1st level', 1)
  await vault.write(PATH, md => `${md}\n\`\`\`vault-vitals\nhp: [1, 2\n\`\`\`\n`)
  const before = await noteOf(vault)
  await expect(createCharacterStores(vault).foldAtlasCounters(PATH)).rejects.toThrow(/vault-vitals/)
  expect(await noteOf(vault)).toBe(before)
})

it('names the rest button that gives each class resource back', () => {
  const rows = atlasCounters(sheet(), emptyVitals()).filter(c => c.field === 'class_resources')
  expect(rows.map(c => [c.row.name, c.row.reset])).toEqual([
    ['Second Wind', 'short-rest'],
    ['Rage', 'long-rest'],
    ['Luck', undefined],
  ])
})
