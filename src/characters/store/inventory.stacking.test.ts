// MYDND-455: one stacking rule for what is added and what is given.
//
// Adding looked at the quirks of the item coming in and never at the row it
// joined; giving had a copy of the rule that looked at neither. A flaw spread to
// a plain dagger or vanished, and quirks change what an item sells for.

import { describe, expect, it } from 'vitest'

import { type AddItemInput, extractInventoryFromNote, type InventoryItem, type Quirk } from '../../characterModel/model/inventory'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { createInventory } from './inventory'

const FROM = 'characters/Gibbs.md'
const TO = 'characters/Gabriela.md'
const note = (name: string) => `---\nname: "${name}"\n---\n\n# ${name}\n`

const FLAW: Quirk = { slug: 'fragile', name: 'Fragile', phase: 'manufacturing', kind: 'flaw', stackCount: 1 }
const DAGGER: AddItemInput = { content_item_id: 'dagger', name: 'Dagger' }
const FLAWED: AddItemInput = { ...DAGGER, quirks: [FLAW] }

type Setup = ReturnType<typeof setup>
const setup = () => {
  const vault = new MemoryVault({ [FROM]: note('Gibbs'), [TO]: note('Gabriela') })
  const inv = createInventory(vault)
  /** Each row of the receiving bag: how many, and the quirks on it. */
  const rows = () => extractInventoryFromNote(vault.files.get(TO)!).items.map(i => [i.quantity, (i.quirks ?? []).map(q => q.slug)])
  /** Each row's creature type, and how many. */
  const parts = () => extractInventoryFromNote(vault.files.get(TO)!).items.map(i => [i.creature_type, i.quantity])
  return { inv, rows, parts }
}

const add = ({ inv }: Setup, input: AddItemInput): Promise<InventoryItem> => inv.addToInventory(TO, input)
const give = async ({ inv }: Setup, input: AddItemInput): Promise<void> => {
  const { id, quantity } = await inv.addToInventory(FROM, input)
  await inv.transferInventory({ fromCharacterPath: FROM, toCharacterPath: TO, itemId: id, quantity })
}
const buy = async ({ inv }: Setup, input: AddItemInput): Promise<void> => {
  expect((await inv.apply(TO, { changes: [{ add: input }] })).error).toBeNull()
}

/** Every way in follows the one rule, so every case runs over all of them. */
describe.each([
  ['added', add],
  ['bought or crafted', buy],
  ['given', give],
])('an item %s', (_how, arrive: (s: Setup, input: AddItemInput) => Promise<unknown>) => {
  it('joins one like it', async () => {
    const s = setup()
    await add(s, DAGGER)
    await arrive(s, { ...DAGGER, quantity: 2 })
    expect(s.rows()).toEqual([[3, []]])
  })

  it('plain, does not take the flaw of the one there', async () => {
    const s = setup()
    await add(s, FLAWED)
    await arrive(s, DAGGER)
    expect(s.rows()).toEqual([[1, ['fragile']], [1, []]])
  })

  it('flawed, keeps its flaw beside a plain one', async () => {
    const s = setup()
    await add(s, DAGGER)
    await arrive(s, FLAWED)
    expect(s.rows()).toEqual([[1, []], [1, ['fragile']]])
  })

  it('finds the plain stack behind a flawed one', async () => {
    const s = setup()
    await add(s, FLAWED)
    await add(s, DAGGER)
    await arrive(s, DAGGER)
    expect(s.rows()).toEqual([[1, ['fragile']], [2, []]])
  })

  it('does not join one that is worn', async () => {
    const s = setup()
    const worn = await add(s, DAGGER)
    await s.inv.setEquipped({ characterPath: TO, itemId: worn.id, on: true })
    await arrive(s, DAGGER)
    expect(s.rows()).toEqual([[1, []], [1, []]])
  })

  it('does not join a magic item made from it', async () => {
    const s = setup()
    await add(s, { ...DAGGER, magic_item_id: 'dagger-of-venom' })
    await arrive(s, DAGGER)
    expect(s.rows()).toEqual([[1, []], [1, []]])
  })

  it('with a name of its own joins only that name', async () => {
    const s = setup()
    await add(s, DAGGER)
    await add(s, { ...DAGGER, custom_name: 'Sting' })
    await arrive(s, { ...DAGGER, custom_name: 'Sting' })
    expect(s.rows()).toEqual([[1, []], [2, []]])
  })

  // MYDND-452: a dragon's Heart is not a beast's, and one of no known type is neither.
  it('that is a part joins only the same creature type', async () => {
    const heart = (type?: string): AddItemInput => ({ component_id: 'Heart', name: 'Heart', creature_type: type })
    const s = setup()
    await add(s, heart('beast'))
    await add(s, heart())
    await arrive(s, heart('dragon'))
    await arrive(s, heart('Dragon '))
    await arrive(s, heart())
    expect(s.parts()).toEqual([['beast', 1], [undefined, 2], ['dragon', 2]])
  })

  it.each([
    ['component', { component_id: 'Hide', name: 'Hide' }],
    ['essence', { essence_id: 'Frail essence', name: 'Frail essence' }],
  ])('that is a %s joins its own', async (_kind, input) => {
    const s = setup()
    await add(s, { ...input, quantity: 2 })
    await arrive(s, input)
    expect(s.rows()).toEqual([[3, []]])
  })
})
