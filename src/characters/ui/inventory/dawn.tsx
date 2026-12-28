import { useState } from 'react'
import { Notice } from 'obsidian'

import type { InventoryItem, RosterEntry } from '../../../characterModel'
import type { MagicItemRow } from '../../../compendium'
import { useRoll } from '../../../dice/host'
import { reasonOf, reported } from '../../../platform'
import { dawnPlan } from '../../model/dawn'
import { useCharacters } from '../context'

// A new day for the whole bag: every spent item that recharges at dawn, rolled
// one after another and written once (MYDND-508).
// One file of the sheet's inventory (MYDND-197); CharacterInventory.tsx says what it is.

export function DawnButton({
  entry,
  items,
  magicItemOf,
  labelOf,
}: {
  entry: RosterEntry
  items: readonly InventoryItem[]
  magicItemOf: (item: InventoryItem) => MagicItemRow | null
  labelOf: (item: InventoryItem) => string
}) {
  const { inventory } = useCharacters()
  const roll = useRoll()
  const [busy, setBusy] = useState(false)
  const { recharge, left } = dawnPlan(items, magicItemOf)
  if (recharge.length === 0) return null

  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      const character = { name: entry.sheet?.name ?? entry.name, notePath: entry.path }
      const gained: { item: InventoryItem; charges: number }[] = []
      const still = [...left]
      for (const { item, amount } of recharge) {
        // In turn, so each is a throw of its own on the table.
        const charges = typeof amount === 'number' ? amount : ((await roll(amount, `${labelOf(item)} recharge`, character))?.total ?? null)
        if (charges === null) still.push(item)
        else gained.push({ item, charges })
      }
      if (gained.length > 0) {
        const done = await inventory.apply(entry.path, { changes: gained.map(g => ({ regain: { item: g.item.id, charges: g.charges } })) })
        if (done.error !== null) throw new Error(done.error)
      }
      const lines = [
        ...(gained.length > 0 ? [`Dawn: ${gained.map(g => `${labelOf(g.item)} +${g.charges}`).join(', ')}.`] : []),
        ...(still.length > 0 ? [`Not recharged: ${still.map(labelOf).join(', ')}. See what each one says.`] : []),
      ]
      new Notice(lines.join(' '))
    } catch (error) {
      new Notice(reported('H2VQ7D', `Could not recharge the items: ${reasonOf(error)}`, error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className="btn-ui-primary"
      disabled={busy}
      title={`Rolls and gives back the charges of ${recharge.map(r => labelOf(r.item)).join(', ')}`}
      onClick={() => void run()}
    >
      Recharge at dawn ({recharge.length})
    </button>
  )
}
