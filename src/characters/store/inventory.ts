// The inventory store: each inventory change (items, currency, equipping,
// transfers) as one write to the character's note.

import {
  bearingMax as calculateBearingMax,
  equipBlockedReason,
  isCursed,
  itemName,
  projectedRows,
  unequipBlockedReason,
} from '@vault/derive/loadout.js'
import { attunementBlockedReason } from '@vault/derive/attunement.js'
import { formatCp } from '@vault/derive/currency.js'

import {
  attunementLimitOf,
  CHARSHEET_FENCE,
  readSheetFromNote,
  extractInventoryForWrite,
  extractInventoryFromNote,
  creatureTypeKey,
  generateItemId,
  hydrateRow,
  writeInventoryToNote,
  type AddItemInput,
  type CharacterInventory,
  type EquipInput,
  type FitInput,
  type InventoryCatalogs,
  type InventoryCommand,
  type InventoryCurrency,
  type InventoryItem,
  addCoins,
  receiveCp,
  spendCp,
  type ToggleInput,
  type TransferInput,
  type UnequipInput,
  preloadCatalogs,
  projectSheetWithInventory,
  readVaultCharacterFromNote,
  extractVitalsFromNote,
} from '../../characterModel'
import type { Sheet, SheetRules, WornFeatureResolver } from '../../characterModel'
import { fromYaml, parseNote, serialiseNote, setFence, type StateVault } from '../../platform'
import { DEFAULT_CAMPAIGN_RULES } from '../../campaign'

/**
 * The ` ```vault-inventory ` store: every `Vault.process` write over a
 * character's bag and pouch, and the rules that must hold whoever calls them
 * (attunement, the loadout's slots, cursed items), enforced inside the write
 * (ADR 0005).
 *
 * The fence's shape, its parsing and serialising, and hydrating a row against
 * the catalogs are the pure half, `characterModel/model/inventory.ts`
 * (MYDND-200). This half is the state layer's, and ADR 0003's rules apply to it.
 */

/**
 * What `apply` answers: a refusal, or the bag as written and the rows its `add`
 * changes landed on, in order (a stack it joined, or the row it made).
 */
export type ApplyOutcome =
  | { error: string }
  | { error: null; inventory: CharacterInventory; added: InventoryItem[] }

export interface InventoryStore {
  getInventory(characterPath: string): Promise<CharacterInventory>
  /**
   * A use case's whole effect on one bag, checked and written in **one**
   * `Vault.process` against the note as it is then (MYDND-371).
   *
   * Higher domains (crafting, the shop, a transfer) describe what they want;
   * this decides it. A requirement that fails, or a change that would take a
   * row or the purse below zero, refuses the command and writes nothing.
   */
  apply(characterPath: string, command: InventoryCommand): Promise<ApplyOutcome>
  addToInventory(characterPath: string, input: AddItemInput): Promise<InventoryItem>
  transferInventory(input: TransferInput): Promise<void>
  equipItem(input: EquipInput): Promise<{ error?: string | null }>
  unequipItem(input: UnequipInput): Promise<{ error?: string | null }>
  updateCurrency(characterPath: string, deltas: Partial<InventoryCurrency>): Promise<InventoryCurrency>
  removeItem(characterPath: string, itemId: string): Promise<void>
  updateItem(characterPath: string, itemId: string, updates: Partial<InventoryItem>): Promise<InventoryItem>
  /**
   * Equip or unequip **without a slot** — how a campaign that plays
   * attunement-to-three holds a sword (MYDND-37). `equipItem` refuses outright
   * when the loadout system is off, so before this the sheet had no way to put
   * a weapon in hand. A curse still refuses the unequip.
   */
  setEquipped(input: ToggleInput): Promise<{ error?: string | null }>
  /**
   * Lay the loadout over a sheet just re-projected from its choices, which
   * comes back with no attacks (MYDND-171).
   */
  syncSheet(characterPath: string, content?: InventoryCatalogs): Promise<void>
  /**
   * Attune or break attunement, enforcing `@vault/derive/attunement.js`'s
   * three-item limit here rather than in the panel — the same reason
   * `equipItem` enforces Bearing: the rule must hold whoever calls it.
   */
  setAttuned(input: ToggleInput): Promise<{ error?: string | null }>
  /**
   * Change what is fitted to a suit of armour (MYDND-345). The rule is the
   * caller's, `input.change`, and it runs inside the write. One of a stack is
   * fitted alone: the rest of the stack becomes a row of its own.
   */
  fitModifications(input: FitInput): Promise<{ error?: string | null }>
}

/** What the projection needs besides the note, read before the write's transform runs. */
interface Projection {
  catalogs: InventoryCatalogs | undefined
  loadoutSystem: boolean
  features: WornFeatureResolver | null
}

/**
 * Keep the frontmatter `ac` and `hp` in step with what the sheet shows, and a Vault
 * character's `attacks` in step in the charsheet fence, for Atlas (MYDND-171).
 *
 * The fence holds the *base* sheet and `projectSheetWithInventory` lays the
 * loadout over it on every read (`content/characters.ts`, and the in-note
 * renderer). Equip and unequip used to write the projected sheet back into the
 * fence, so the next projection ran over an already-projected base: an
 * unequipped sword kept its attack line and doffed armour kept its AC until a
 * re-sync (found in MYDND-37). Frontmatter `ac` is still written, because
 * Atlas reads the number there. So is `hp`, the maximum, since MYDND-449: Atlas
 * takes a token's from it, and an Amulet of Health's were missing on the map.
 *
 * Atlas reads `attacks` from the fence and nowhere else, so a Vault character's
 * are written there. That is safe where MYDND-37's was not: this path of the
 * projection drops every `source: 'item'` line and the Unarmed Strike before it
 * adds them again, and only `attacks` is written. A D&D Beyond sheet's attacks
 * are its own, and a projection over them keeps a line it should drop, so that
 * fence is still left alone.
 */
function withSheetProjection(
  markdown: string,
  inv: CharacterInventory,
  { catalogs, loadoutSystem, features }: Projection,
): string {
  const sheet = readSheetFromNote(markdown, fromYaml)
  if (!sheet) return markdown
  const projected = JSON.parse(JSON.stringify(sheet)) as Sheet
  projectSheetWithInventory(projected, inv, catalogs, {
    vaultJson: projected.vault_bake ? readVaultCharacterFromNote(markdown) : null,
    activeEffects: extractVitalsFromNote(markdown).activeEffects,
    loadoutSystem,
    features,
  })
  if (typeof projected.ac !== 'number') return markdown
  const { frontmatter, body } = parseNote(markdown)
  const attacksMoved = Boolean(sheet.vault_bake) && JSON.stringify(sheet.attacks ?? []) !== JSON.stringify(projected.attacks ?? [])
  const hp = projected.hp?.max
  const hpMoved = typeof hp === 'number' && frontmatter.hp !== hp
  if (frontmatter.ac === projected.ac && !hpMoved && !attacksMoved) return markdown
  frontmatter.ac = projected.ac
  if (hpMoved) frontmatter.hp = hp
  return serialiseNote({
    frontmatter,
    body: attacksMoved ? setFence(body, CHARSHEET_FENCE, { ...sheet, attacks: projected.attacks }) : body,
  })
}

/** What is worn, as far as the sheet counts it. Two worn Light weapons in one row are an extra attack. */
const wornGear = (inv: CharacterInventory): string =>
  JSON.stringify(
    inv.items
      .filter(i => i.quantity > 0 && (i.equipped || i.loadout_slot))
      .map(i => [i.id, i.quantity, Boolean(i.equipped), i.loadout_slot ?? null, Boolean(i.attuned)]),
  )

/**
 * Write `inv`, and Atlas's numbers with it when what is worn is no longer
 * `before` (MYDND-455). A worn suit removed or given away left its AC in the
 * note, and a weapon its attack. When nothing worn changed the numbers are left
 * alone: working them out again from an old sheet can lower them (MYDND-450).
 */
function writeBag(markdown: string, inv: CharacterInventory, before: string, projection: Projection): string {
  const next = writeInventoryToNote(markdown, inv)
  if (wornGear(inv) === before) return next
  // A row with none left is not written, so it is not worn either.
  return withSheetProjection(next, { ...inv, items: inv.items.filter(i => i.quantity > 0) }, projection)
}

/** One particular thing, not one of several alike: quirked, fitted (MYDND-345) or worn. */
const standsAlone = (row: InventoryItem): boolean =>
  Boolean(row.quirks?.length || row.modifications?.length || row.equipped || row.loadout_slot)

/**
 * The row `incoming` joins, if any: **the one stacking rule** (MYDND-455).
 * Adding and giving each had a copy; one looked at the quirks of the item coming
 * in and not the row it joined, the other at neither, so a flaw spread to a
 * plain dagger or vanished.
 *
 * **Quirks defeat stacking**, on either side: two daggers with different flaws
 * are two rows, and `quirkedSellCp` would otherwise price a stack of two by one
 * of their quirk sets. **So does a part's creature type** (MYDND-452).
 */
function stackFor(items: InventoryItem[], incoming: InventoryItem): InventoryItem | undefined {
  if (standsAlone(incoming)) return undefined
  const plain = items.filter(i => !standsAlone(i))
  if (incoming.component_id) {
    // A dragon's Heart is not a beast's, and a part of an unknown type joins
    // neither: merged, it would take a type nobody gave it (MYDND-452).
    return plain.find(
      i => i.component_id === incoming.component_id && (i.creature_type ?? null) === (incoming.creature_type ?? null),
    )
  }
  if (incoming.essence_id) return plain.find(i => i.essence_id === incoming.essence_id)
  if (!incoming.content_item_id || incoming.magic_item_id) return undefined
  return plain.find(
    i =>
      i.content_item_id === incoming.content_item_id &&
      !i.magic_item_id &&
      // A named row stacks only onto a row of the same name (MYDND-275):
      // "Book (Prayers)" is not added to a plain Book, nor the reverse.
      (i.custom_name ?? null) === (incoming.custom_name ?? null),
  )
}

/** Put `row` in the bag, onto the stack it joins or as itself, and answer the row it landed on. */
function placeRow(inv: CharacterInventory, row: InventoryItem, now: string): InventoryItem {
  const stack = stackFor(inv.items, row)
  if (!stack) {
    inv.items.push(row)
    return row
  }
  stack.quantity += row.quantity
  stack.updated_at = now
  return stack
}

/**
 * Add a row to `inv` and answer the row it landed on. `addToInventory` and
 * `apply`'s `add` share it, so a crafted or bought row stacks exactly as one
 * added by hand, and a transfer's goes through `placeRow` too.
 */
function addRow(inv: CharacterInventory, input: AddItemInput, now: string): InventoryItem {
  const row: InventoryItem = {
    id: generateItemId(),
    quantity: Math.max(1, input.quantity || 1),
    name: input.name ?? null,
    custom_name: input.custom_name ?? null,
    content_item_id: input.content_item_id ?? null,
    magic_item_id: input.magic_item_id ?? null,
    component_id: input.component_id ?? null,
    ...(creatureTypeKey(input.creature_type) ? { creature_type: creatureTypeKey(input.creature_type) } : {}),
    essence_id: input.essence_id ?? null,
    base_content_item_id: input.base_content_item_id ?? null,
    equipped: false,
    attuned: false,
    loadout_slot: null,
    updated_at: now,
  }
  if (Array.isArray(input.quirks) && input.quirks.length > 0) row.quirks = input.quirks.map(q => ({ ...q }))
  return placeRow(inv, row, now)
}

const rowLabel = (row: InventoryItem | undefined): string =>
  row?.custom_name || row?.name || row?.component_id || row?.essence_id || 'that item'

/**
 * Decide `command` against `inv`, the bag as it is being written, changing it
 * in place. Answers a refusal sentence, or the rows its `add`s landed on.
 *
 * Every requirement is checked before any change, and every change is checked
 * as it is made, so a refusal leaves nothing half done: the caller writes
 * nothing when this refuses.
 */
export function decideInventoryCommand(
  inv: CharacterInventory,
  command: InventoryCommand,
  now: string = new Date().toISOString(),
): { error: string } | { error: null; added: InventoryItem[] } {
  for (const need of command.require ?? []) {
    if ('coin' in need) {
      const { short } = spendCp(inv.currency, need.coin)
      if (short > 0) return { error: need.refuse?.(short) ?? `Not enough coin — ${formatCp(short)} short.` }
      continue
    }
    const row = inv.items.find(i => i.id === need.item)
    const have = row?.quantity ?? 0
    if (!row || have < need.quantity) {
      return { error: need.refuse?.(have, row) ?? `Not enough ${rowLabel(row)} — ${need.quantity} needed, ${have} in the bag.` }
    }
    if (need.unworn && (row.equipped || row.loadout_slot)) {
      return { error: need.refuse?.(have, row) ?? `Unequip ${rowLabel(row)} first.` }
    }
  }

  const added: InventoryItem[] = []
  for (const change of command.changes) {
    if ('add' in change) {
      added.push(addRow(inv, change.add, now))
    } else if ('remove' in change) {
      const want = Math.max(0, Math.floor(change.remove.quantity))
      const row = inv.items.find(i => i.id === change.remove.item)
      if (!row || row.quantity < want) {
        return { error: `Not enough ${rowLabel(row)} — ${want} needed, ${row?.quantity ?? 0} in the bag.` }
      }
      row.quantity -= want
      row.updated_at = now
      if (row.quantity <= 0) inv.items = inv.items.filter(i => i !== row)
    } else if ('pay' in change) {
      const { deltas, short } = spendCp(inv.currency, change.pay)
      if (short > 0) return { error: `Not enough coin — ${formatCp(short)} short.` }
      inv.currency = addCoins(inv.currency, deltas)
    } else if ('receive' in change) {
      inv.currency = addCoins(inv.currency, receiveCp(change.receive))
    } else if ('regain' in change) {
      const row = inv.items.find(i => i.id === change.regain.item)
      if (!row) continue
      row.charges_used = Math.max(0, (row.charges_used ?? 0) - Math.max(0, change.regain.charges))
      row.updated_at = now
    } else {
      const row = inv.items.find(i => i.id === change.set.item)
      if (!row) return { error: 'That item is no longer in the inventory.' }
      Object.assign(row, change.set.fields)
      row.updated_at = now
    }
  }
  return { error: null, added: added.map(r => ({ ...r })) }
}

export function createInventory(
  vault: StateVault,
  // The active campaign's rules, read live (MYDND-278, MYDND-344).
  campaignRules: () => SheetRules = () => DEFAULT_CAMPAIGN_RULES,
  // The host's item notes, for a write whose caller passes none: crafting and
  // Remove have none to pass (MYDND-455). Without them a write that changes
  // what is worn counts the armour still on at no AC.
  itemNotes?: InventoryCatalogs['source'],
): InventoryStore {
  /**
   * The catalogs `withSheetProjection` reads, with every item in the note loaded first:
   * the write's transform is synchronous, and an armour's AC is in its fence.
   */
  const acCatalogs = async (characterPath: string, content?: InventoryCatalogs): Promise<InventoryCatalogs | undefined> => {
    if (!content?.source) return content
    const md = await vault.read(characterPath)
    return preloadCatalogs(md ? extractInventoryFromNote(md).items : [], content.source, content)
  }

  /**
   * Everything the projection reads that is not in the note being written: the
   * catalogs, and what wearing something does (MYDND-345). The transform is
   * synchronous, so both are read first.
   */
  const projectionFor = async (characterPath: string, content?: InventoryCatalogs): Promise<Projection> => {
    const { loadoutSystem, wornFeatures } = campaignRules()
    const catalogs = await acCatalogs(characterPath, { source: itemNotes, ...content })
    const md = wornFeatures ? await vault.read(characterPath) : null
    const json = md ? readVaultCharacterFromNote(md) : null
    return { catalogs, loadoutSystem, features: json && wornFeatures ? await wornFeatures.load(json) : null }
  }

  const getInventory = async (characterPath: string): Promise<CharacterInventory> => {
    const md = await vault.read(characterPath)
    if (!md) return { currency: { pp: 0, gp: 0, sp: 0, cp: 0 }, items: [] }
    return extractInventoryFromNote(md)
  }

  const addToInventory = async (characterPath: string, input: AddItemInput): Promise<InventoryItem> => {
    let resultItem: InventoryItem | null = null
    await vault.write(characterPath, md => {
      const inv = extractInventoryForWrite(md, characterPath)
      resultItem = { ...addRow(inv, input, new Date().toISOString()) }
      return writeInventoryToNote(md, inv)
    })

    return resultItem!
  }

  const applyCommand = async (
    characterPath: string,
    command: InventoryCommand,
    content?: InventoryCatalogs,
  ): Promise<ApplyOutcome> => {
    let outcome: ApplyOutcome = { error: 'Nothing was written.' }
    const now = new Date().toISOString()
    const projection = await projectionFor(characterPath, content)
    await vault.write(characterPath, md => {
      // The transform may run twice, so each run decides afresh.
      const inv = extractInventoryForWrite(md, characterPath)
      const worn = wornGear(inv)
      const decided = decideInventoryCommand(inv, command, now)
      if (decided.error !== null) {
        outcome = { error: decided.error }
        return md
      }
      outcome = { error: null, inventory: { currency: { ...inv.currency }, items: inv.items.map(i => ({ ...i })) }, added: decided.added }
      return writeBag(md, inv, worn, projection)
    })
    return outcome
  }

  const apply = (characterPath: string, command: InventoryCommand): Promise<ApplyOutcome> => applyCommand(characterPath, command)

  const transferInventory = async (input: TransferInput): Promise<void> => {
    const { fromCharacterPath, toCharacterPath, itemId, quantity, content } = input
    if (quantity <= 0) return

    // 1. Read sender note and validate
    const senderMd = await vault.read(fromCharacterPath)
    if (senderMd === null) throw new Error(`Sender character note not found: ${fromCharacterPath}`)
    const senderInv = extractInventoryForWrite(senderMd, fromCharacterPath)
    const senderItem = senderInv.items.find(i => i.id === itemId)
    if (!senderItem) throw new Error(`Item ${itemId} not found in sender inventory`)
    if (senderItem.quantity < quantity) {
      throw new Error(`Insufficient quantity: has ${senderItem.quantity}, requested ${quantity}`)
    }

    // Curse check
    if (senderItem.loadout_slot || senderItem.equipped) {
      const hydrated = hydrateRow(senderItem, content)
      if (isCursed(hydrated)) {
        throw new Error(`${itemName(hydrated, 'Item')} is cursed and cannot be removed.`)
      }
    }

    // 2. The receiver must exist
    if ((await vault.read(toCharacterPath)) === null) {
      throw new Error(`Receiver character note not found: ${toCharacterPath}`)
    }

    // 3. ATOMIC WRITE TO RECEIVER FIRST. Stacking is decided on the receiver's
    // bag as it is when written (MYDND-367): deciding on the read above wrote
    // that earlier bag back over anything that reached them in between.
    const now = new Date().toISOString()
    const newId = generateItemId()
    let receiverRowId = newId
    await vault.write(toCharacterPath, md => {
      const receiverInv = extractInventoryForWrite(md, toCharacterPath)
      receiverRowId = placeRow(
        receiverInv,
        {
          ...senderItem,
          id: newId,
          quantity,
          equipped: false,
          attuned: false,
          loadout_slot: null,
          // Only whoever fitted them benefits, so they do not go with the suit (MYDND-345).
          modifications: undefined,
          updated_at: now,
        },
        now,
      ).id
      return writeInventoryToNote(md, receiverInv)
    })

    // 4. ATOMIC WRITE TO SENDER SECOND, decided on the sender's bag as it is
    // then (MYDND-371). The stack may have shrunk since the read above: taking
    // `quantity` from it anyway wrote 0 or less, which read back as one, and the
    // receiver already had theirs. So the sender must still hold it, or the
    // receiver gives it back and the transfer refuses.
    const sent = await applyCommand(
      fromCharacterPath,
      { require: [{ item: itemId, quantity }], changes: [{ remove: { item: itemId, quantity } }] },
      content,
    )
    if (sent.error === null) return

    const returned = await apply(toCharacterPath, { changes: [{ remove: { item: receiverRowId, quantity } }] })
    throw new Error(
      returned.error === null
        ? `The transfer did not go through: ${sent.error}`
        : `The transfer did not go through (${sent.error}), and ${quantity} could not be taken back from the receiver: ${returned.error}`,
    )
  }

  const equipItem = async (input: EquipInput): Promise<{ error?: string | null }> => {
    const { characterPath, itemId, slot, campaign, bearingMax, content } = input

    if (campaign && campaign.loadoutSystem === false) {
      return { error: 'This campaign does not use the loadout system' }
    }

    if ((await vault.read(characterPath)) === null) return { error: `Character note not found: ${characterPath}` }

    // Hydrated from the notes, not the frontmatter lookup: `isTwoHanded` reads a
    // weapon's properties, which only the fence has. With `data: {}` a
    // greatsword never blocked the off hand (MYDND-57).
    const projection = await projectionFor(characterPath, content)
    const { catalogs } = projection
    const now = new Date().toISOString()
    let error: string | null = null

    // Everything that decides the equip runs on the note being replaced
    // (MYDND-367): this used to decide on a read taken before `projectionFor`
    // and write that bag back, reverting whatever landed in between.
    await vault.write(characterPath, md => {
      // The transform may run twice, so each run answers for itself.
      error = null
      const inv = extractInventoryForWrite(md, characterPath)
      const targetItem = inv.items.find(i => i.id === itemId)
      if (!targetItem) {
        error = 'Item not found in inventory'
        return md
      }
      const rows = inv.items.map(it => hydrateRow(it, catalogs))
      const row = hydrateRow(targetItem, catalogs)
      const effectiveMax = bearingMax != null ? bearingMax : calculateBearingMax(readSheetFromNote(md, fromYaml), rows)
      error = equipBlockedReason({ rows, row, slot, max: effectiveMax }) ?? null
      if (error) return md

      const nextRows = projectedRows({ rows: inv.items, row: targetItem, slot }) as Array<{
        id: string
        loadout_slot?: string | null
        equipped?: boolean
      }>
      inv.items = nextRows.map(nr => {
        const orig = inv.items.find(i => i.id === nr.id)!
        return { ...orig, loadout_slot: nr.loadout_slot ?? null, equipped: Boolean(nr.equipped), updated_at: now }
      })
      return withSheetProjection(writeInventoryToNote(md, inv), inv, projection)
    })

    return { error }
  }

  const unequipItem = async (input: UnequipInput): Promise<{ error?: string | null }> => {
    const { characterPath, itemId, content } = input

    if ((await vault.read(characterPath)) === null) return { error: `Character note not found: ${characterPath}` }

    const projection = await projectionFor(characterPath, content)
    const now = new Date().toISOString()
    let error: string | null = null

    // Decided on the note being replaced, as `equipItem` is (MYDND-367).
    await vault.write(characterPath, md => {
      error = null
      const inv = extractInventoryForWrite(md, characterPath)
      const targetItem = inv.items.find(i => i.id === itemId)
      if (!targetItem) {
        error = 'Item not found in inventory'
        return md
      }
      error = unequipBlockedReason(hydrateRow(targetItem, content)) ?? null
      if (error) return md

      targetItem.loadout_slot = null
      targetItem.equipped = false
      targetItem.updated_at = now
      return withSheetProjection(writeInventoryToNote(md, inv), inv, projection)
    })

    return { error }
  }

  const updateCurrency = async (
    characterPath: string,
    deltas: Partial<InventoryCurrency>,
  ): Promise<InventoryCurrency> => {
    let resultCurrency: InventoryCurrency = { pp: 0, gp: 0, sp: 0, cp: 0 }
    await vault.write(characterPath, md => {
      const inv = extractInventoryForWrite(md, characterPath)
      inv.currency = {
        pp: Math.max(0, (inv.currency.pp || 0) + (deltas.pp || 0)),
        gp: Math.max(0, (inv.currency.gp || 0) + (deltas.gp || 0)),
        sp: Math.max(0, (inv.currency.sp || 0) + (deltas.sp || 0)),
        cp: Math.max(0, (inv.currency.cp || 0) + (deltas.cp || 0)),
      }
      resultCurrency = { ...inv.currency }
      return writeInventoryToNote(md, inv)
    })
    return resultCurrency
  }

  const removeItem = async (characterPath: string, itemId: string): Promise<void> => {
    const projection = await projectionFor(characterPath)
    await vault.write(characterPath, md => {
      const inv = extractInventoryForWrite(md, characterPath)
      const worn = wornGear(inv)
      inv.items = inv.items.filter(i => i.id !== itemId)
      return writeBag(md, inv, worn, projection)
    })
  }

  const updateItem = async (
    characterPath: string,
    itemId: string,
    updates: Partial<InventoryItem>,
  ): Promise<InventoryItem> => {
    let updated: InventoryItem | null = null
    const projection = await projectionFor(characterPath)
    await vault.write(characterPath, md => {
      const inv = extractInventoryForWrite(md, characterPath)
      const worn = wornGear(inv)
      const it = inv.items.find(i => i.id === itemId)
      if (it) {
        Object.assign(it, updates)
        it.updated_at = new Date().toISOString()
        updated = { ...it }
      }
      return writeBag(md, inv, worn, projection)
    })
    if (!updated) throw new Error(`Item ${itemId} not found in inventory`)
    return updated
  }

  // Both decide inside the write, against the note as it is then, so a second
  // toggle racing the first cannot attune an item past the limit.
  const setEquipped = async ({ characterPath, itemId, on, content }: ToggleInput) => {
    let error: string | null = null
    const projection = await projectionFor(characterPath, content)
    await vault.write(characterPath, md => {
      // The transform may run twice, so each run answers for itself.
      error = null
      const inv = extractInventoryForWrite(md, characterPath)
      const it = inv.items.find(i => i.id === itemId)
      if (!it) {
        error = 'Item not found in inventory'
        return md
      }
      // `unequipBlockedReason` answers "not worn" for anything without a slot —
      // in loadout.js, worn *means* slotted — so the curse is checked directly.
      if (!on && (it.equipped || it.loadout_slot)) {
        const row = hydrateRow(it, content)
        if (isCursed(row)) {
          error = `${itemName(row, 'This item')} is cursed — it cannot be removed.`
          return md
        }
      }
      it.equipped = on
      // Taking it off empties its slot too; putting it on never picks one.
      if (!on) it.loadout_slot = null
      it.updated_at = new Date().toISOString()
      return withSheetProjection(writeInventoryToNote(md, inv), inv, projection)
    })
    return { error }
  }

  const setAttuned = async ({ characterPath, itemId, on, content }: ToggleInput) => {
    let error: string | null = null
    // Attunement licenses an item's effects, a Ring of Protection's +1 AC among
    // them (MYDND-57), so the frontmatter AC follows it as it follows equipping.
    const projection = await projectionFor(characterPath, content)
    await vault.write(characterPath, md => {
      error = null
      const inv = extractInventoryForWrite(md, characterPath)
      const it = inv.items.find(i => i.id === itemId)
      if (!it) {
        error = 'Item not found in inventory'
        return md
      }
      if (on) {
        const rows = inv.items.map(i => hydrateRow(i, content))
        const row = rows.find(r => r.id === itemId)!
        // The limit off the note being replaced, as the rows are (MYDND-407).
        error = attunementBlockedReason(row, rows, attunementLimitOf(readSheetFromNote(md, fromYaml)))
        if (error) return md
      }
      it.attuned = on
      it.updated_at = new Date().toISOString()
      return withSheetProjection(writeInventoryToNote(md, inv), inv, projection)
    })
    return { error }
  }

  const syncSheet = async (characterPath: string, content?: InventoryCatalogs): Promise<void> => {
    const projection = await projectionFor(characterPath, content)
    await vault.write(characterPath, md => withSheetProjection(md, extractInventoryForWrite(md, characterPath), projection))
  }

  const fitModifications = async ({ characterPath, itemId, change, content }: FitInput) => {
    let error: string | null = null
    const projection = await projectionFor(characterPath, content)
    await vault.write(characterPath, md => {
      // The transform may run twice, so each run answers for itself.
      error = null
      const inv = extractInventoryForWrite(md, characterPath)
      const at = inv.items.findIndex(i => i.id === itemId)
      if (at < 0) {
        error = 'Item not found in inventory'
        return md
      }
      const it = inv.items[at]
      const next = change(it.modifications ?? [])
      if (!Array.isArray(next)) {
        error = next.error
        return md
      }
      const now = new Date().toISOString()
      if (next.length > 0 && it.quantity > 1) {
        inv.items.splice(at + 1, 0, {
          ...it,
          id: generateItemId(),
          quantity: it.quantity - 1,
          equipped: false,
          attuned: false,
          loadout_slot: null,
          modifications: undefined,
          updated_at: now,
        })
        it.quantity = 1
      }
      it.modifications = next.length > 0 ? next : undefined
      it.updated_at = now
      return withSheetProjection(writeInventoryToNote(md, inv), inv, projection)
    })
    return { error }
  }

  return {
    fitModifications,
    setEquipped,
    syncSheet,
    setAttuned,
    getInventory,
    apply,
    addToInventory,
    transferInventory,
    equipItem,
    unequipItem,
    updateCurrency,
    removeItem,
    updateItem,
  }
}
