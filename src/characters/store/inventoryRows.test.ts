import { describe, expect, it } from 'vitest'

import { extractInventoryFromNote, parseInventory } from '../../characterModel/model/inventory'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { FenceUnreadableError } from '../../platform/store/fenceForWrite'
import { createInventory } from './inventory'

/**
 * Rows the GM typed by hand (MYDND-375): no id, `equipped: no`, `gp: "12 gp"`.
 *
 * An id-less row used to get a random id at every parse, so the id the sheet
 * held was never the one the store's own parse found. A `"no"` was truthy. And
 * an amount `Number` could not read was 0, which the next write saved.
 */

const PATH = 'characters/Gibbs.md'

const note = (lines: string[]): string =>
  ['---', 'title: "Gibbs"', '---', '', '```vault-inventory', ...lines, '```', ''].join('\n')

/** Two hand-written rows with no id, between two that have one. */
const handWritten = note([
  'currency:',
  '  gp: 12',
  'items:',
  '  - id: inv-torch',
  '    quantity: 2',
  '    name: "Torch"',
  '  - quantity: 1',
  '    name: "Rope, Hempen (50 feet)"',
  '  - quantity: 3',
  '    name: "Ration"',
  '  - id: inv-lamp',
  '    quantity: 1',
  '    name: "Lamp"',
])

describe('a part’s creature type (MYDND-452)', () => {
  const bag = note([
    'items:',
    '  - {id: a, quantity: 1, component_id: "Eye", creature_type: " Dragon "}',
    '  - {id: b, quantity: 1, component_id: "Flesh", creature_type: ""}',
    '  - {id: c, quantity: 1, name: "Rope"}',
  ])

  it('reads trimmed and lower case, and is no key at all on a row without one', () => {
    const [eye, flesh, rope] = extractInventoryFromNote(bag).items
    expect(eye.creature_type).toBe('dragon')
    expect('creature_type' in flesh).toBe(false)
    expect('creature_type' in rope).toBe(false)
  })

  it('outlives a write to another row', async () => {
    const vault = new MemoryVault({ [PATH]: bag })
    await createInventory(vault).updateItem(PATH, 'c', { quantity: 5 })
    const text = vault.files.get(PATH)!
    expect(extractInventoryFromNote(text).items[0].creature_type).toBe('dragon')
    expect(text.match(/creature_type/g)).toHaveLength(1)
  })
})

describe('a row with no id', () => {
  it('reads as the same id every time, from its place and its name', () => {
    const first = extractInventoryFromNote(handWritten).items.map(i => i.id)
    const second = extractInventoryFromNote(handWritten).items.map(i => i.id)
    expect(first).toEqual(['inv-torch', 'inv-row-2-rope-hempen-50-feet', 'inv-row-3-ration', 'inv-lamp'])
    expect(second).toEqual(first)
  })

  it('falls back to its place alone when it has no name either', () => {
    expect(parseInventory('items:\n  - quantity: 1\n').items[0].id).toBe('inv-row-1')
  })

  it('can be updated by the id the sheet read', async () => {
    const vault = new MemoryVault({ [PATH]: handWritten })
    const store = createInventory(vault)
    const { id } = (await store.getInventory(PATH)).items[2]
    await store.updateItem(PATH, id, { quantity: 5 })
    const after = extractInventoryFromNote(vault.files.get(PATH)!)
    expect(after.items.find(i => i.name === 'Ration')).toMatchObject({ id: 'inv-row-3-ration', quantity: 5 })
  })

  it('can be removed by the id the sheet read, and the write keeps the others\' ids', async () => {
    const vault = new MemoryVault({ [PATH]: handWritten })
    const store = createInventory(vault)
    const { id } = (await store.getInventory(PATH)).items[1]
    await store.removeItem(PATH, id)
    const md = vault.files.get(PATH)!
    expect(extractInventoryFromNote(md).items.map(i => i.id)).toEqual(['inv-torch', 'inv-row-3-ration', 'inv-lamp'])
    // Persisted, so the ration keeps its id now that it is second.
    expect(md).toContain('id: "inv-row-3-ration"')
  })
})

describe('equipped and attuned typed by hand', () => {
  it.each([
    ['no', false],
    ['"false"', false],
    ['off', false],
    ['yes', true],
    ['true', true],
  ])('`equipped: %s` reads %s', (typed, want) => {
    const inv = parseInventory(`items:\n  - id: a\n    equipped: ${typed}\n    attuned: ${typed}\n`)
    expect(inv.items[0].equipped).toBe(want)
    expect(inv.items[0].attuned).toBe(want)
  })
})

describe('a coin amount typed by hand', () => {
  it('a numeric string reads as its number', () => {
    expect(parseInventory('currency:\n  gp: "12"\n').currency.gp).toBe(12)
  })

  it('the reader shows an amount it cannot read as 0', () => {
    expect(parseInventory('currency:\n  gp: "12 gp"\n  sp: 4\n').currency).toEqual({ pp: 0, gp: 0, sp: 4, cp: 0 })
  })

  it('an amount that is not finite reads as 0, not Infinity', () => {
    expect(parseInventory('currency:\n  pp: .inf\n').currency.pp).toBe(0)
  })

  const unreadable = note(['currency:', '  gp: "12 gp"', '  sp: 4', 'items:', '  - id: inv-torch', '    quantity: 1', '    name: "Torch"'])

  const writes: [string, (store: ReturnType<typeof createInventory>) => Promise<unknown>][] = [
    ['updateCurrency', s => s.updateCurrency(PATH, { sp: 1 })],
    ['addToInventory', s => s.addToInventory(PATH, { name: 'Lamp' })],
    ['updateItem', s => s.updateItem(PATH, 'inv-torch', { quantity: 2 })],
  ]

  for (const [name, write] of writes) {
    it(`${name} refuses rather than save it as 0, and the note is untouched`, async () => {
      const vault = new MemoryVault({ [PATH]: unreadable })
      await expect(write(createInventory(vault))).rejects.toThrow(FenceUnreadableError)
      expect(vault.files.get(PATH)).toBe(unreadable)
    })
  }

  it('names the coin and the note in the sentence it throws', async () => {
    const vault = new MemoryVault({ [PATH]: unreadable })
    await expect(createInventory(vault).updateCurrency(PATH, { sp: 1 })).rejects.toThrow(
      'The `vault-inventory` block in characters/Gibbs.md has "12 gp" as `currency.gp`, which is not a number',
    )
  })

  it('a numeric string is written back as the number', async () => {
    const vault = new MemoryVault({ [PATH]: note(['currency:', '  gp: "12"']) })
    await createInventory(vault).updateCurrency(PATH, { gp: 1 })
    expect(extractInventoryFromNote(vault.files.get(PATH)!).currency.gp).toBe(13)
  })
})
