// A character's inventory, its fence: the types, parse and serialise, and the
// pure operations and hydration the store and sheet share.

import { SLOTS } from '@vault/derive/loadout.js'

import {
  bool,
  exporterSlug,
  extractFence,
  FenceUnreadableError,
  fromYaml,
  mappingForWrite,
  mappingListForWrite,
  num,
  parseNote,
  readFenceForWrite,
  serialiseNote,
  setFence,
} from '../../platform'
import type { ItemDataSource } from './sheet/equipment'

export const INVENTORY_FENCE = 'vault-inventory'

export interface InventoryCurrency {
  pp: number
  gp: number
  sp: number
  cp: number
}

export interface InventoryItem {
  id: string
  quantity: number
  name?: string | null
  content_item_id?: string | null
  magic_item_id?: string | null
  component_id?: string | null
  /**
   * The creature type a harvested part came off, lower case (MYDND-452): a
   * dragon's Heart is not a beast's. Absent on a row harvested before it was
   * saved, and on everything that is not a part.
   */
  creature_type?: string | null
  essence_id?: string | null
  base_content_item_id?: string | null
  equipped?: boolean
  attuned?: boolean
  loadout_slot?: string | null
  switch_mode?: number | null
  custom_name?: string | null
  /**
   * Charges spent from a magic item with charges (MYDND-76, MYDND-164) — spent,
   * not left, so a row written before it existed, or an item whose maximum
   * changes on a re-export, reads as full. The sheet's Inventory tab draws and
   * sets it; the maximum is the catalog's `charges`.
   */
  charges_used?: number
  /**
   * The quirks this row was crafted with.
   *
   * `the-vault` keeps them in an `inventory_quirk` table keyed
   * `(inventory_id, quirk_slug)`; here they ride on the row, because the row is
   * already a YAML object in a fence and a second collection keyed by an id
   * would need an id to key it by.
   *
   * **Quirks defeat stacking** — see `AddItemInput.quirks`.
   */
  quirks?: Quirk[]
  /**
   * The modifications fitted to this suit of armour (MYDND-345). On the row
   * because they belong to the one suit, as quirks do; **they defeat stacking**
   * for the same reason, and leave when the suit changes hands.
   */
  modifications?: FittedModification[]
  updated_at?: string
}

/** One modification fitted to a suit of armour. */
export interface FittedModification {
  /** The technique note's slug, which is the pick's id too. */
  id: string
  name: string
  /** What was chosen on fitting it, where the note asks: a damage type. */
  choice?: string
}

/** One crafting quirk, as the crafting domain's quirk rules draw it. */
export interface Quirk {
  slug: string
  name: string
  phase: string
  kind: string
  stackCount: number
  rolled?: Record<string, unknown>
}

export interface CharacterInventory {
  currency: InventoryCurrency
  items: InventoryItem[]
}

export interface AddItemInput {
  component_id?: string | null
  /** A part's creature type; parts of two types do not stack (MYDND-452). */
  creature_type?: string | null
  essence_id?: string | null
  content_item_id?: string | null
  magic_item_id?: string | null
  base_content_item_id?: string | null
  quantity?: number
  name?: string | null
  custom_name?: string | null
  /**
   * Quirks to craft this row with.
   *
   * **Their presence skips the stacking merge**, on the row added or the row it
   * would join (`stackFor`, `characters/store/inventory.ts`), which is `craft_item`'s
   * `p_has_quirks` parameter reproduced: two daggers that came out of the forge
   * with different flaws are two rows, and merging them would average away the
   * thing that distinguishes them — and `quirkedSellCp` would then price a stack
   * of two by one of their quirk sets.
   */
  quirks?: Quirk[]
}

export interface ItemCatalogLookupInfo {
  id?: string
  name?: string
  itemType?: string | null
  weaponCategory?: string | null
  costCp?: number | null
  data?: Record<string, unknown>
}

export interface MagicItemCatalogLookupInfo {
  id?: string
  name?: string
  itemType?: string | null
  rarity?: string | null
  requiresAttunement?: boolean
  bearingCost?: number | null
  bearingBonus?: number | null
  cursed?: boolean
  loadoutSlot?: string | null
  setName?: string | null
  /** The weapon or armour its note names as its base (MYDND-278). */
  baseItem?: ItemCatalogLookupInfo | null
  /** `Fireball (1 charge)` — the spells it casts (MYDND-278). */
  casts?: string[]
  /** Its charges: a count, or dice (`1d6 + 1`) that the sheet cannot spend from. */
  charges?: number | string | null
  data?: Record<string, unknown>
}

export interface InventoryCatalogs {
  /**
   * Reads an item note's fence — its dice, properties, armour class (MYDND-57).
   * Without it the frontmatter `ac` written after an equip change is worked out
   * from names alone, with no armour's AC to read.
   */
  source?: ItemDataSource
  items?: {
    byId(id: string): ItemCatalogLookupInfo | undefined | null
    byName?(name: string): ItemCatalogLookupInfo | undefined | null
  }
  magicItems?: {
    byId(id: string): MagicItemCatalogLookupInfo | undefined | null
    byName?(name: string): MagicItemCatalogLookupInfo | undefined | null
  }
}

/**
 * What must hold of the bag, as written, for a command to go through (MYDND-371).
 *
 * `refuse` words the refusal: it is given what the bag holds of the row, or the
 * shortfall in copper. Without it the store says something plain.
 */
export type InventoryRequirement =
  | {
      /** The row's id: it must still be in the bag, with at least `quantity`. */
      item: string
      quantity: number
      /** It must not be equipped or in a loadout slot either. */
      unworn?: boolean
      refuse?: (have: number, row: InventoryItem | undefined) => string
    }
  | { coin: number; refuse?: (shortCp: number) => string }

/**
 * One change to a character's bag, relative to the bag as written: nothing
 * here is an absolute quantity or a purse read earlier (MYDND-371).
 */
export type InventoryChange =
  /** A row added, stacking as `addToInventory` does. */
  | { add: AddItemInput }
  /** `quantity` taken from a row; the row goes when none is left. */
  | { remove: { item: string; quantity: number } }
  /** A price paid, change made by `spendCp` against the purse as written. */
  | { pay: number }
  /** Money received, in coins by `receiveCp`. */
  | { receive: number }
  /** Charges back on a row, never past full. A row that has gone has none to regain, and stops nobody else's. */
  | { regain: { item: string; charges: number } }
  /** Fields set on a row. */
  | { set: { item: string; fields: Partial<InventoryItem> } }

/** A use case's whole effect on one bag, decided and written at once. */
export interface InventoryCommand {
  require?: InventoryRequirement[]
  changes: InventoryChange[]
}

export interface TransferInput {
  fromCharacterPath: string
  toCharacterPath: string
  itemId: string
  quantity: number
  content?: InventoryCatalogs
}

export interface EquipInput {
  characterPath: string
  itemId: string
  slot: string
  campaign?: { loadoutSystem?: boolean } | null
  bearingMax?: number | null
  content?: InventoryCatalogs
}

export interface UnequipInput {
  characterPath: string
  itemId: string
  content?: InventoryCatalogs
}

export interface ToggleInput {
  characterPath: string
  itemId: string
  /** The new state — `true` equips / attunes, `false` takes it off. */
  on: boolean
  content?: InventoryCatalogs
}

/**
 * A change to one suit's modifications (MYDND-345). The change is decided inside
 * the write, against the row as it is then: the list to keep, or why not.
 */
export interface FitInput {
  characterPath: string
  itemId: string
  change: (fitted: readonly FittedModification[]) => FittedModification[] | { error: string }
  content?: InventoryCatalogs
}

export function generateItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `inv-${crypto.randomUUID()}`
  }
  return `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}

/**
 * The id a row with none reads as: its place in the list and its name
 * (MYDND-375).
 *
 * **Never random.** It was `generateItemId()`, so every parse minted a new one:
 * the sheet held one id, the store's own parse another, and `updateItem` threw
 * "not found" while `removeItem` did nothing, until some unrelated write saved
 * the ids. It also made a `Vault.process` transform impure. Deterministic, the
 * reader and the writer agree, and the first write persists it like any id.
 */
function fallbackRowId(row: Record<string, unknown>, index: number): string {
  const label = [row.name, row.custom_name, row.magic_item_id, row.content_item_id].find(
    v => typeof v === 'string' && v.trim() !== '',
  ) as string | undefined
  const slug = label ? exporterSlug(label) : ''
  return `inv-row-${index + 1}${slug ? `-${slug}` : ''}`
}

/** A purse amount for the reader: a number, never below zero; unreadable is 0. */
const coin = (v: unknown): number => Math.max(0, num(v) ?? 0)

const COINS = ['pp', 'gp', 'sp', 'cp'] as const

/** A part's creature type as a row holds it: trimmed, lower case; blank or unreadable is none. */
export const creatureTypeKey = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim().toLowerCase() || null : null

/** Quirks off a row, keeping only what has a slug. */
function parseQuirks(value: unknown): Quirk[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: Quirk[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const row = raw as Record<string, unknown>
    const slug = typeof row.slug === 'string' ? row.slug.trim() : ''
    if (slug === '') continue
    out.push({
      slug,
      name: typeof row.name === 'string' ? row.name : slug,
      phase: typeof row.phase === 'string' ? row.phase : 'manufacturing',
      kind: typeof row.kind === 'string' ? row.kind : 'flaw',
      // A stack of one is the floor: `quirkValueFactor` multiplies by it, and a
      // zero would make a flaw free.
      stackCount: Math.max(1, Math.floor(Number(row.stackCount) || 1)),
      rolled:
        row.rolled && typeof row.rolled === 'object' && !Array.isArray(row.rolled)
          ? (row.rolled as Record<string, unknown>)
          : undefined,
    })
  }
  return out.length > 0 ? out : undefined
}

/** Fitted modifications off a row, keeping only what names one, each once. */
function parseModifications(value: unknown): FittedModification[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: FittedModification[] = []
  for (const raw of value as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const row = raw as Record<string, unknown>
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    if (id === '' || out.some(m => m.id === id)) continue
    out.push({
      id,
      name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : id,
      ...(typeof row.choice === 'string' && row.choice.trim() ? { choice: row.choice.trim() } : {}),
    })
  }
  return out.length > 0 ? out : undefined
}

export function parseInventory(text: string | null | undefined): CharacterInventory {
  if (!text) {
    return {
      currency: { pp: 0, gp: 0, sp: 0, cp: 0 },
      items: [],
    }
  }
  try {
    const parsed = fromYaml(text) as Record<string, unknown> | null
    const cur = (parsed?.currency as Record<string, unknown>) ?? {}
    const items = Array.isArray(parsed?.items) ? parsed.items : []
    return {
      currency: {
        pp: coin(cur.pp),
        gp: coin(cur.gp),
        sp: coin(cur.sp),
        cp: coin(cur.cp),
      },
      items: items.map((it: Record<string, unknown>, index: number) => ({
        id: it.id != null && String(it.id).trim() !== '' ? String(it.id) : fallbackRowId(it, index),
        quantity: Math.max(1, Number(it.quantity) || 1),
        name: it.name != null ? String(it.name) : null,
        content_item_id: it.content_item_id != null ? String(it.content_item_id) : null,
        magic_item_id: it.magic_item_id != null ? String(it.magic_item_id) : null,
        component_id: it.component_id != null ? String(it.component_id) : null,
        // Only on a part that has one, so no other row gains a key (MYDND-452).
        ...(creatureTypeKey(it.creature_type) ? { creature_type: creatureTypeKey(it.creature_type) } : {}),
        essence_id: it.essence_id != null ? String(it.essence_id) : null,
        base_content_item_id: it.base_content_item_id != null ? String(it.base_content_item_id) : null,
        // `bool`, not `Boolean` (MYDND-375): a hand-typed `"false"` or `no` is a
        // non-empty string, and `Boolean` made it equipped.
        equipped: bool(it.equipped),
        attuned: bool(it.attuned),
        loadout_slot: it.loadout_slot != null ? String(it.loadout_slot) : null,
        switch_mode: typeof it.switch_mode === 'number' ? it.switch_mode : null,
        custom_name: it.custom_name != null ? String(it.custom_name) : null,
        // Absent on almost every row; a zero is not written back as a key.
        ...(Number(it.charges_used) > 0 ? { charges_used: Math.floor(Number(it.charges_used)) } : {}),
        // **Mapped explicitly, or it is lost.** `parseInventory` builds a new
        // object from named keys, so anything absent here is dropped on every
        // read-modify-write — and a crafted item would quietly shed its quirks
        // the first time its quantity changed.
        quirks: parseQuirks(it.quirks),
        // The same trap (MYDND-345).
        modifications: parseModifications(it.modifications),
        updated_at: it.updated_at ? String(it.updated_at) : undefined,
      })),
    }
  } catch {
    return {
      currency: { pp: 0, gp: 0, sp: 0, cp: 0 },
      items: [],
    }
  }
}

/**
 * The bag, for the reader: a fence it cannot read is an empty bag.
 *
 * **Never inside a write** (ADR 0003 rule 2, MYDND-369): writing that empty bag
 * back is how a bare `-` in the list lost every item. A write reads with
 * `extractInventoryForWrite`; `src/storeWritesAreStrict.test.ts` holds it.
 */
export function extractInventoryFromNote(markdown: string): CharacterInventory {
  const fence = extractFence(markdown, INVENTORY_FENCE)
  return parseInventory(fence)
}

/**
 * The bag, for a write that will replace it: refuses what the reader degrades.
 *
 * Throws when the fence is not YAML, is not a set of keys, has `items` that is
 * not a list of mappings, or `currency` that is not a mapping. Past those
 * checks `parseInventory` reads every row (its `catch` was the bare `-`), so
 * the bag written back holds every item the note did. Absent is an empty bag.
 *
 * **A coin amount it cannot read is refused too** (MYDND-375), the one coerced
 * value that is: the reader shows `gp: "12 gp"` as 0, and writing that 0 back
 * empties a purse with nothing on screen to say so.
 */
export function extractInventoryForWrite(markdown: string, where?: string): CharacterInventory {
  const raw = readFenceForWrite(markdown, INVENTORY_FENCE, where)
  if (raw === null) return parseInventory(null)
  const root = mappingForWrite(raw, INVENTORY_FENCE, 'the block', where)
  mappingListForWrite(root?.items, INVENTORY_FENCE, '`items`', where)
  const currency = mappingForWrite(root?.currency, INVENTORY_FENCE, '`currency`', where)
  for (const key of COINS) {
    const value = currency?.[key]
    if (value === null || value === undefined || num(value) !== null) continue
    throw new FenceUnreadableError(
      `The \`${INVENTORY_FENCE}\` block in ${where ?? 'this note'} has ${JSON.stringify(value)} as \`currency.${key}\`, which is not a number, so it cannot be written to safely. Fix it in Obsidian first.`,
    )
  }
  return parseInventory(extractFence(markdown, INVENTORY_FENCE))
}

/**
 * **A row with none left is not written** (MYDND-371). `parseInventory` reads a
 * missing quantity as one, which is what a hand-typed row means, and so read a
 * written `0` back as one too: a transfer that took a shrunken stack below zero
 * duplicated the item. Whatever path took it there, an empty row goes here.
 */
export function writeInventoryToNote(markdown: string, inventory: CharacterInventory): string {
  const { frontmatter, body } = parseNote(markdown)
  const kept = inventory.items.filter(i => i.quantity > 0)
  const updatedBody = setFence(body, INVENTORY_FENCE, kept.length === inventory.items.length ? inventory : { ...inventory, items: kept })
  return serialiseNote({ frontmatter, body: updatedBody })
}

function inferItemType(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes('shield')) return 'Shield'
  if (lower.includes('armor') || lower.includes('plate') || lower.includes('mail') || lower.includes('leather'))
    return 'Medium Armor'
  if (lower.includes('ring')) return 'Ring'
  if (
    lower.includes('sword') ||
    lower.includes('bow') ||
    lower.includes('axe') ||
    lower.includes('dagger') ||
    lower.includes('mace') ||
    lower.includes('hammer') ||
    lower.includes('spear')
  ) {
    return 'Melee Weapon'
  }
  return 'Wondrous Item'
}

export interface HydratedRow {
  id: string
  loadout_slot?: string | null
  equipped?: boolean
  attuned?: boolean
  quantity: number
  /** What is fitted to this suit, for the overlay (MYDND-345). */
  modifications?: readonly FittedModification[]
  magic_item?: {
    id?: string | null
    name?: string | null
    item_type?: string | null
    rarity_id?: string | null
    /** What `@vault/derive/attunement.js` reads — the 3-item limit is keyed on it. */
    requires_attunement?: boolean
    loadout_slot?: string | null
    bearing_cost?: number | null
    bearing_bonus?: number | null
    cursed?: boolean
    set_name?: string | null
    /** The spells it casts and its charges, for the Spells tab (MYDND-278). */
    casts?: string[]
    charges?: number | null
    /** `magic_item.data` — its `effects` are what `@vault/derive` fires (MYDND-57). */
    data?: Record<string, unknown>
    base_item?: {
      id?: string | null
      name?: string | null
      item_type?: string | null
      weapon_category?: string | null
      data?: Record<string, unknown>
    } | null
  }
  content_item?: {
    id?: string | null
    name?: string | null
    item_type?: string | null
    weapon_category?: string | null
    cost_cp?: number | null
    data?: Record<string, unknown>
  }
  base_content_item?: {
    id?: string | null
    name?: string | null
    item_type?: string | null
    weapon_category?: string | null
    data?: Record<string, unknown>
  }
  [k: string]: unknown
}

export function hydrateRow(
  item: InventoryItem,
  catalogs?: InventoryCatalogs,
): HydratedRow {
  const row: HydratedRow = {
    id: item.id,
    loadout_slot: item.loadout_slot ?? null,
    equipped: Boolean(item.equipped),
    attuned: Boolean(item.attuned),
    quantity: item.quantity,
    ...(Number(item.charges_used) > 0 ? { charges_used: Math.floor(Number(item.charges_used)) } : {}),
    ...(item.modifications?.length ? { modifications: item.modifications } : {}),
  }

  const rawName = item.custom_name || item.name || item.magic_item_id || item.content_item_id || 'Item'

  if (item.magic_item_id) {
    const mi =
      catalogs?.magicItems?.byId(item.magic_item_id) ||
      catalogs?.magicItems?.byName?.(item.magic_item_id)
    const ownBase =
      item.base_content_item_id && catalogs?.items
        ? catalogs.items.byId(item.base_content_item_id) ||
          catalogs.items.byName?.(item.base_content_item_id)
        : null
    // The row's own base wins; the note's is the fallback (MYDND-278).
    const baseContent = ownBase || mi?.baseItem || null

    const type = mi?.itemType || inferItemType(rawName)
    row.magic_item = {
      id: item.magic_item_id,
      name: mi?.name ?? rawName,
      item_type: type,
      rarity_id: mi?.rarity ? String(mi.rarity).toLowerCase() : 'common',
      requires_attunement: Boolean(mi?.requiresAttunement),
      loadout_slot: mi?.loadoutSlot ?? (SLOTS.includes(type.toLowerCase()) ? type.toLowerCase() : null),
      bearing_cost: mi?.bearingCost ?? null,
      bearing_bonus: mi?.bearingBonus ?? null,
      cursed: Boolean(
        mi?.cursed ||
          rawName.toLowerCase().includes('cursed') ||
          rawName.toLowerCase().includes('vulnerability'),
      ),
      set_name: mi?.setName ?? null,
      casts: mi?.casts ?? [],
      charges: typeof mi?.charges === 'number' && mi.charges > 0 ? mi.charges : null,
      data: mi?.data ?? {},
      base_item: baseContent
        ? {
            id: baseContent.id,
            name: baseContent.name,
            item_type: baseContent.itemType,
            weapon_category: baseContent.weaponCategory,
            data: baseContent.data ?? {},
          }
        : null,
    }
  }

  if (item.content_item_id) {
    const ci =
      catalogs?.items?.byId(item.content_item_id) ||
      catalogs?.items?.byName?.(item.content_item_id)
    const type = ci?.itemType || inferItemType(rawName)
    row.content_item = {
      id: item.content_item_id,
      name: ci?.name ?? rawName,
      item_type: type,
      weapon_category: ci?.weaponCategory ?? null,
      cost_cp: ci?.costCp ?? null,
      data: ci?.data ?? {},
    }
  }

  if (!item.magic_item_id && !item.content_item_id) {
    // Ad-hoc item
    row.content_item = {
      id: item.id,
      name: rawName,
      item_type: inferItemType(rawName),
      weapon_category: null,
      cost_cp: null,
      data: {},
    }
  }

  if (item.base_content_item_id && catalogs?.items) {
    const bci =
      catalogs.items.byId(item.base_content_item_id) ||
      catalogs.items.byName?.(item.base_content_item_id)
    if (bci) {
      row.base_content_item = {
        id: bci.id,
        name: bci.name,
        item_type: bci.itemType,
        weapon_category: bci.weaponCategory,
        data: bci.data ?? {},
      }
    }
  }

  return row
}
