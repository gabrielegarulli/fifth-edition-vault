import { describe, expect, it } from 'vitest'

import type { Sheet } from '../../characterModel/model/sheet/sheet'
import { takeDamage } from '../../characterModel/model/vitals'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { FenceUnreadableError } from '../../platform/store/fenceForWrite'
import { createInventory } from './inventory'
import { createVitals } from './vitals'

/**
 * A writer refuses a fence it cannot read (ADR 0003 rule 2, MYDND-369).
 *
 * The readers read a broken ` ```vault-inventory ` or ` ```vault-vitals ` as
 * empty, on purpose. Every store below used to write that empty value back, so
 * one bad hand edit lost the bag or the hit points at the next click. Each case
 * here: the write throws, and the note is the same bytes it was.
 */

const PATH = 'characters/Gibbs.md'
const OTHER = 'characters/Gabriela.md'

const note = (fence: string, lines: string[]): string =>
  ['---', 'title: "Gibbs"', '---', '', 'Raised by bears.', '', '```' + fence, ...lines, '```', ''].join('\n')

/** A bag whose second row is a bare `-`, which YAML reads as `null`. */
const bareDash = note('vault-inventory', [
  'currency:',
  '  gp: 12',
  'items:',
  '  - id: inv-rope',
  '    quantity: 1',
  '    name: "Rope"',
  '  -',
])

const notYaml = (fence: string) => note(fence, ['items: [unclosed', '  - id: x'])

const BROKEN_BAGS: [string, string][] = [
  ['a bare `-` in items', bareDash],
  ['YAML that does not parse', notYaml('vault-inventory')],
  ['items that is not a list', note('vault-inventory', ['items: "rope"'])],
  ['currency that is not a mapping', note('vault-inventory', ['currency: 12', 'items: []'])],
  ['a list where the block should be keys', note('vault-inventory', ['- id: inv-rope'])],
]

const BROKEN_VITALS: [string, string][] = [
  ['YAML that does not parse', notYaml('vault-vitals')],
  ['a list where the block should be keys', note('vault-vitals', ['- 3'])],
  ['hp that is not a mapping', note('vault-vitals', ['hp: 7'])],
  ['death_saves that is not a mapping', note('vault-vitals', ['death_saves: [1, 2]'])],
  ['an effect that is not a mapping', note('vault-vitals', ['hp: {damage: 3}', 'effects:', '  - type: "advantage"', '  -'])],
  ['defenses that is not a list', note('vault-vitals', ['defenses: "fire"'])],
  ['wild_shape that is not a mapping', note('vault-vitals', ['wild_shape: "wolf"'])],
]

const sheet = { hp: { current: 20, max: 20, temp: 0 } } as unknown as Sheet
const AT = () => new Date('2026-12-14T00:00:00.000Z')

describe('the inventory store refuses a bag it cannot read', () => {
  const writes: [string, (store: ReturnType<typeof createInventory>, path: string) => Promise<unknown>][] = [
    ['addToInventory', (s, p) => s.addToInventory(p, { name: 'Torch' })],
    ['updateCurrency', (s, p) => s.updateCurrency(p, { gp: 5 })],
    ['removeItem', (s, p) => s.removeItem(p, 'inv-rope')],
    ['updateItem', (s, p) => s.updateItem(p, 'inv-rope', { quantity: 3 })],
    ['syncSheet', (s, p) => s.syncSheet(p)],
  ]

  for (const [label, md] of BROKEN_BAGS) {
    for (const [name, write] of writes) {
      it(`${name}: ${label}`, async () => {
        const vault = new MemoryVault({ [PATH]: md })
        await expect(write(createInventory(vault), PATH)).rejects.toThrow(FenceUnreadableError)
        expect(vault.files.get(PATH)).toBe(md)
      })
    }
  }

  it('names the note in the sentence it throws', async () => {
    const vault = new MemoryVault({ [PATH]: bareDash })
    await expect(createInventory(vault).updateCurrency(PATH, { gp: 1 })).rejects.toThrow(
      'The `vault-inventory` block in characters/Gibbs.md has empty as entry 2 of `items`',
    )
  })

  it('a transfer from a broken bag refuses before the receiver is written', async () => {
    const receiver = note('vault-inventory', ['items: []'])
    const vault = new MemoryVault({ [PATH]: bareDash, [OTHER]: receiver })
    await expect(
      createInventory(vault).transferInventory({ fromCharacterPath: PATH, toCharacterPath: OTHER, itemId: 'inv-rope', quantity: 1 }),
    ).rejects.toThrow(FenceUnreadableError)
    expect(vault.files.get(PATH)).toBe(bareDash)
    expect(vault.files.get(OTHER)).toBe(receiver)
  })

  it('a transfer into a broken bag refuses, and the sender keeps the item', async () => {
    const sender = note('vault-inventory', ['items:', '  - id: inv-rope', '    quantity: 1', '    name: "Rope"'])
    const vault = new MemoryVault({ [PATH]: sender, [OTHER]: bareDash })
    await expect(
      createInventory(vault).transferInventory({ fromCharacterPath: PATH, toCharacterPath: OTHER, itemId: 'inv-rope', quantity: 1 }),
    ).rejects.toThrow(FenceUnreadableError)
    expect(vault.files.get(PATH)).toBe(sender)
    expect(vault.files.get(OTHER)).toBe(bareDash)
  })

  it('still writes a note with no bag yet, and an empty fence', async () => {
    for (const md of [note('vault-other', ['a: 1']), note('vault-inventory', [])]) {
      const vault = new MemoryVault({ [PATH]: md })
      await createInventory(vault).updateCurrency(PATH, { gp: 5 })
      expect(vault.files.get(PATH)).toContain('gp: 5')
    }
  })
})

describe('the vitals store refuses vitals it cannot read', () => {
  for (const [label, md] of BROKEN_VITALS) {
    it(`mutate: ${label}`, async () => {
      const vault = new MemoryVault({ [PATH]: md })
      const store = createVitals(vault, () => sheet, AT)
      await expect(store.mutate(PATH, (v, s) => takeDamage(v, s?.hp?.max ?? null, 5))).rejects.toThrow(FenceUnreadableError)
      expect(vault.files.get(PATH)).toBe(md)
    })
  }

  it('spendItem: a broken bag refuses, and the potion is not drunk', async () => {
    const vault = new MemoryVault({ [PATH]: bareDash })
    const store = createVitals(vault, () => sheet, AT)
    await expect(store.spendItem(PATH, 'inv-rope', { quantity: 1 })).rejects.toThrow(FenceUnreadableError)
    expect(vault.files.get(PATH)).toBe(bareDash)
  })

  it('spendItem: a broken vitals fence refuses the whole spend, bag included', async () => {
    const md = [
      note('vault-inventory', ['items:', '  - id: inv-potion', '    quantity: 2', '    name: "Potion"']),
      '```vault-vitals',
      'hp: 7',
      '```',
      '',
    ].join('\n')
    const vault = new MemoryVault({ [PATH]: md })
    const store = createVitals(vault, () => sheet, AT)
    await expect(store.spendItem(PATH, 'inv-potion', { quantity: 1 }, v => v)).rejects.toThrow(FenceUnreadableError)
    expect(vault.files.get(PATH)).toBe(md)
  })

  it('still writes a note with no vitals yet', async () => {
    const md = note('vault-other', ['a: 1'])
    const vault = new MemoryVault({ [PATH]: md })
    const after = await createVitals(vault, () => sheet, AT).mutate(PATH, (v, s) => takeDamage(v, s?.hp?.max ?? null, 5))
    expect(after.damage).toBe(5)
  })
})
