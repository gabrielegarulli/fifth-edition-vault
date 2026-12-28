// MYDND-371: the character note is the aggregate, and its store takes commands.
//
// Crafting, the shop and a transfer used to compose per-field writes from one
// stale read, writing absolute quantities. `inventory.apply` decides a whole
// use case against the bag as it is when written. These tests put a change
// between a caller's read and its write, and check nothing is reverted,
// half-spent or duplicated.

import { describe, expect, it } from 'vitest'

import {
  extractInventoryFromNote,
  parseInventory,
  writeInventoryToNote,
  type InventoryItem,
} from '../../characterModel/model/inventory'
import { InterleavingVault } from '../../platform/store/__fixtures__/interleavingVault'
import { createInventory } from './inventory'

const PATH = 'characters/Gibbs.md'
const OTHER = 'characters/Gabriela.md'
const note = (name: string) => `---\nname: "${name}"\n---\n\n# ${name}\n`

const setup = async () => {
  const vault = new InterleavingVault({ [PATH]: note('Gibbs'), [OTHER]: note('Gabriela') })
  const inv = createInventory(vault)
  const arrows = await inv.addToInventory(PATH, { content_item_id: 'arrow', name: 'Arrow', quantity: 20 })
  await inv.updateCurrency(PATH, { gp: 10 })
  return { vault, inv, arrows }
}
const bag = (vault: InterleavingVault, path = PATH) => extractInventoryFromNote(vault.files.get(path)!)

describe('inventory.apply (MYDND-371)', () => {
  it('takes a relative amount from the row as written, not as the caller read it', async () => {
    const { vault, inv, arrows } = await setup()
    vault.beforeNextWrite(PATH, () => inv.addToInventory(PATH, { content_item_id: 'arrow', name: 'Arrow', quantity: 5 }))

    const done = await inv.apply(PATH, { changes: [{ remove: { item: arrows.id, quantity: 3 } }] })

    expect(done.error).toBeNull()
    expect(bag(vault).items.find(i => i.id === arrows.id)?.quantity).toBe(22)
  })

  // MYDND-508: dawn rolls for several items, and one spent meanwhile stays spent.
  it('regains charges from what is spent as written, never past full, and skips a row that has gone', async () => {
    const { vault, inv } = await setup()
    const wand = await inv.addToInventory(PATH, { magic_item_id: 'wand', name: 'Wand', quantity: 1 })
    const ring = await inv.addToInventory(PATH, { magic_item_id: 'ring', name: 'Ring', quantity: 1 })
    await inv.updateItem(PATH, wand.id, { charges_used: 3 })
    await inv.updateItem(PATH, ring.id, { charges_used: 1 })
    vault.beforeNextWrite(PATH, () => inv.updateItem(PATH, wand.id, { charges_used: 5 }))

    const done = await inv.apply(PATH, {
      changes: [{ regain: { item: 'gone', charges: 2 } }, { regain: { item: wand.id, charges: 4 } }, { regain: { item: ring.id, charges: 4 } }],
    })

    expect(done.error).toBeNull()
    const used = (id: string) => bag(vault).items.find(i => i.id === id)?.charges_used ?? 0
    expect([used(wand.id), used(ring.id)]).toEqual([1, 0])
  })

  it('refuses the whole command, and writes nothing, when one requirement fails', async () => {
    const { vault, inv, arrows } = await setup()
    const before = vault.files.get(PATH)

    const done = await inv.apply(PATH, {
      require: [{ item: arrows.id, quantity: 3 }, { coin: 5000, refuse: (short: number) => `${short} cp short for the bow.` }],
      changes: [{ remove: { item: arrows.id, quantity: 3 } }, { pay: 5000 }, { add: { name: 'Bow' } }],
    })

    expect(done).toEqual({ error: '4000 cp short for the bow.' })
    expect(vault.files.get(PATH)).toBe(before)
  })

  it('refuses a change that would take a row below zero, with nothing half done', async () => {
    const { vault, inv, arrows } = await setup()
    const before = vault.files.get(PATH)

    const done = await inv.apply(PATH, {
      changes: [{ pay: 100 }, { remove: { item: arrows.id, quantity: 21 } }],
    })

    expect(done).toEqual({ error: 'Not enough Arrow — 21 needed, 20 in the bag.' })
    expect(vault.files.get(PATH)).toBe(before)
  })

  it('makes change against the purse as written', async () => {
    const { vault, inv } = await setup()
    // The purse was 10 gp when read; by the write it is 1 pp and 10 gp.
    vault.beforeNextWrite(PATH, () => inv.updateCurrency(PATH, { pp: 1 }))

    const done = await inv.apply(PATH, { require: [{ coin: 1500 }], changes: [{ pay: 1500 }, { receive: 5 }] })

    expect(done.error).toBeNull()
    // 10 gp then the platinum broken for the other 5 gp: 5 gp change, and 5 cp in.
    expect(bag(vault).currency).toEqual({ pp: 0, gp: 5, sp: 0, cp: 5 })
  })

  it('answers the rows its adds landed on', async () => {
    const { inv, arrows } = await setup()

    const done = await inv.apply(PATH, {
      changes: [{ add: { content_item_id: 'arrow', name: 'Arrow', quantity: 10 } }, { add: { name: 'Bow' } }],
    })

    expect(done.error).toBeNull()
    if (done.error !== null) return
    expect(done.added.map(r => [r.id === arrows.id, r.name, r.quantity])).toEqual([
      [true, 'Arrow', 30],
      [false, 'Bow', 1],
    ])
  })
})

describe('a transfer racing a spend never duplicates (MYDND-371)', () => {
  it('refuses, and gives back what the receiver got, when the stack shrank before the sender write', async () => {
    const { vault, inv, arrows } = await setup()
    // Between the transfer's read (20) and its sender write, 15 are shot.
    vault.beforeNextWrite(PATH, () => inv.updateItem(PATH, arrows.id, { quantity: 5 }))

    const sent = inv.transferInventory({ fromCharacterPath: PATH, toCharacterPath: OTHER, itemId: arrows.id, quantity: 10 })

    await expect(sent).rejects.toThrow('The transfer did not go through: Not enough Arrow — 10 needed, 5 in the bag.')
    // Five arrows in the world, as there were before the transfer: never 1 + 10.
    expect(bag(vault).items.find(i => i.id === arrows.id)?.quantity).toBe(5)
    expect(bag(vault, OTHER).items).toEqual([])
  })

  it('still moves the stack when nothing raced it', async () => {
    const { vault, inv, arrows } = await setup()

    await inv.transferInventory({ fromCharacterPath: PATH, toCharacterPath: OTHER, itemId: arrows.id, quantity: 20 })

    expect(bag(vault).items.find(i => i.id === arrows.id)).toBeUndefined()
    expect(bag(vault, OTHER).items.map(i => [i.content_item_id, i.quantity])).toEqual([['arrow', 20]])
  })
})

describe('a row with none left is not written (MYDND-371)', () => {
  const row = (id: string, quantity: number): InventoryItem => ({
    id,
    quantity,
    name: id,
    content_item_id: null,
    magic_item_id: null,
    component_id: null,
    essence_id: null,
    equipped: false,
    attuned: false,
    loadout_slot: null,
  })

  it('drops a zero or negative row on the way out, so it is never read back as one', () => {
    const md = writeInventoryToNote(note('Gibbs'), {
      currency: { pp: 0, gp: 0, sp: 0, cp: 0 },
      items: [
        row('a', 0),
        row('b', -1),
        row('c', 2),
      ],
    })

    expect(extractInventoryFromNote(md).items.map(i => [i.id, i.quantity])).toEqual([['c', 2]])
  })

  it('still reads a row with no quantity as one, as a hand-typed row means', () => {
    expect(parseInventory('items:\n  - id: "x"\n    name: "Rope"\n').items[0].quantity).toBe(1)
  })
})
