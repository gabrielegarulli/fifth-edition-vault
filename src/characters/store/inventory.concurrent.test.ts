// MYDND-367: an inventory write decides against the note it replaces.
//
// `equipItem`, `unequipItem` and the receiver half of `transferInventory` used
// to read the bag, await more reads, then write the bag they had read, so a
// change that landed in between (a potion drunk, a shop line, a second quick
// equip, a Sync pull) was reverted. These tests put that change in between.

import { describe, expect, it } from 'vitest'

import { extractInventoryFromNote } from '../../characterModel/model/inventory'
import { readSheetFromNote } from '../../characterModel/model/ddb/charsheet'
import { InterleavingVault } from '../../platform/store/__fixtures__/interleavingVault'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { fromYaml } from '../../platform/store/note'
import { createInventory } from './inventory'
import { createVitals } from './vitals'

const PATH = 'characters/Gibbs.md'
const OTHER = 'characters/Gabriela.md'
const note = (name: string) => `---\nname: "${name}"\n---\n\n# ${name}\n`

/**
 * A vault whose write runs the transform twice, first over `stale` text and
 * then over the note as it is, as `Vault.process` may when the file moved
 * underneath. Only the second result is written.
 */
class RetryingVault extends MemoryVault {
  stale: string | null = null

  override async write(path: string, transform: (markdown: string) => string): Promise<void> {
    if (this.stale !== null) {
      transform(this.stale)
      this.stale = null
    }
    return super.write(path, transform)
  }
}

const bag = (vault: MemoryVault, path = PATH) => extractInventoryFromNote(vault.files.get(path)!).items
const setup = async () => {
  const vault = new InterleavingVault({ [PATH]: note('Gibbs'), [OTHER]: note('Gabriela') })
  const inv = createInventory(vault)
  const vitals = createVitals(vault, md => readSheetFromNote(md, fromYaml))
  const ring = await inv.addToInventory(PATH, { magic_item_id: 'ring-of-protection', name: 'Ring of Protection' })
  const potion = await inv.addToInventory(PATH, { content_item_id: 'healing-potion', name: 'Potion of Healing', quantity: 2 })
  return { vault, inv, vitals, ring, potion }
}

describe('an inventory write keeps what changed while it was reading (MYDND-367)', () => {
  it('equipItem keeps an item added between its read and its write', async () => {
    const { vault, inv, ring } = await setup()
    vault.beforeNextWrite(PATH, () => inv.addToInventory(PATH, { content_item_id: 'rope', name: 'Rope' }))

    expect(await inv.equipItem({ characterPath: PATH, itemId: ring.id, slot: 'ring_1', bearingMax: 8 })).toEqual({ error: null })

    expect(bag(vault).find(i => i.content_item_id === 'rope')?.quantity).toBe(1)
    expect(bag(vault).find(i => i.id === ring.id)?.loadout_slot).toBe('ring_1')
  })

  it('equipItem keeps a potion spent between its read and its write', async () => {
    const { vault, inv, vitals, ring, potion } = await setup()
    vault.beforeNextWrite(PATH, () => vitals.spendItem(PATH, potion.id, { quantity: 1 }))

    await inv.equipItem({ characterPath: PATH, itemId: ring.id, slot: 'ring_1', bearingMax: 8 })

    expect(bag(vault).find(i => i.id === potion.id)?.quantity).toBe(1)
    expect(bag(vault).find(i => i.id === ring.id)?.loadout_slot).toBe('ring_1')
  })

  it('unequipItem keeps an item added and a potion spent between its read and its write', async () => {
    const { vault, inv, vitals, ring, potion } = await setup()
    await inv.equipItem({ characterPath: PATH, itemId: ring.id, slot: 'ring_1', bearingMax: 8 })
    vault.beforeNextWrite(PATH, async () => {
      await inv.addToInventory(PATH, { content_item_id: 'rope', name: 'Rope' })
      await vitals.spendItem(PATH, potion.id, { quantity: 1 })
    })

    expect(await inv.unequipItem({ characterPath: PATH, itemId: ring.id })).toEqual({ error: null })

    expect(bag(vault).find(i => i.content_item_id === 'rope')?.quantity).toBe(1)
    expect(bag(vault).find(i => i.id === potion.id)?.quantity).toBe(1)
    expect(bag(vault).find(i => i.id === ring.id)?.loadout_slot).toBeNull()
  })

  it('a transfer keeps what reached the receiver between its read and its write', async () => {
    const { vault, inv, potion } = await setup()
    await inv.addToInventory(OTHER, { content_item_id: 'healing-potion', name: 'Potion of Healing' })
    vault.beforeNextWrite(OTHER, async () => {
      await inv.addToInventory(OTHER, { content_item_id: 'rope', name: 'Rope' })
      await inv.addToInventory(OTHER, { content_item_id: 'healing-potion', name: 'Potion of Healing' })
    })

    await inv.transferInventory({ fromCharacterPath: PATH, toCharacterPath: OTHER, itemId: potion.id, quantity: 1 })

    expect(bag(vault, OTHER).find(i => i.content_item_id === 'rope')?.quantity).toBe(1)
    // One of their own, one more added in between, one given: still one stack.
    expect(bag(vault, OTHER).filter(i => i.content_item_id === 'healing-potion').map(i => i.quantity)).toEqual([3])
    expect(bag(vault).find(i => i.id === potion.id)?.quantity).toBe(1)
  })

  it('equipItem refuses, and does not bring the item back, when it went in between', async () => {
    const { vault, inv, ring } = await setup()
    let removed = ''
    vault.beforeNextWrite(PATH, async () => {
      await inv.removeItem(PATH, ring.id)
      removed = vault.files.get(PATH)!
    })

    expect(await inv.equipItem({ characterPath: PATH, itemId: ring.id, slot: 'ring_1', bearingMax: 8 })).toEqual({
      error: 'Item not found in inventory',
    })
    expect(vault.files.get(PATH)).toBe(removed)
  })

  it('unequipItem refuses, and does not bring the item back, when it went in between', async () => {
    const { vault, inv, ring } = await setup()
    await inv.equipItem({ characterPath: PATH, itemId: ring.id, slot: 'ring_1', bearingMax: 8 })
    let removed = ''
    vault.beforeNextWrite(PATH, async () => {
      await inv.removeItem(PATH, ring.id)
      removed = vault.files.get(PATH)!
    })

    expect(await inv.unequipItem({ characterPath: PATH, itemId: ring.id })).toEqual({ error: 'Item not found in inventory' })
    expect(vault.files.get(PATH)).toBe(removed)
  })
})

describe('a refusal decided in the transform answers for the last run (MYDND-367)', () => {
  const retrying = async () => {
    const vault = new RetryingVault({ [PATH]: note('Gibbs') })
    const inv = createInventory(vault)
    const ring = await inv.addToInventory(PATH, { magic_item_id: 'ring-of-protection', name: 'Ring of Protection' })
    // The stale run sees a bag without the ring.
    vault.stale = note('Gibbs')
    return { vault, inv, ring }
  }

  // equipItem and unequipItem reassign `error` on every path of every run, so
  // their reset cannot be seen from outside; these two could keep a stale one.
  it('setEquipped', async () => {
    const { inv, ring } = await retrying()
    expect(await inv.setEquipped({ characterPath: PATH, itemId: ring.id, on: true })).toEqual({ error: null })
  })

  // Breaking attunement: attuning re-assigns `error` on every run anyway.
  it('setAttuned', async () => {
    const { inv, ring } = await retrying()
    expect(await inv.setAttuned({ characterPath: PATH, itemId: ring.id, on: false })).toEqual({ error: null })
  })
})
