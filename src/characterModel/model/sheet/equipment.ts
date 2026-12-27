// What a character wears, in the shape @vault/derive reads: item data from the
// notes, the enchantments they state, and which rows are worn.
import { normalizeItemData } from '@vault/derive/itemData.js'
import { sheetEquipment } from '@vault/derive/itemBenefits.js'
import { isWeaponCatalogRow } from '@vault/derive/weaponActions.js'

import { chargeCount, type ItemCatalog, type ItemFence, type ItemRow, type MagicItemCatalog, type MagicItemRow } from '../../../compendium'
import { nameKey } from '../../../platform'
import {
  hydrateRow,
  type CharacterInventory,
  type HydratedRow,
  type InventoryCatalogs,
  type ItemCatalogLookupInfo,
  type MagicItemCatalogLookupInfo,
} from '../inventory'

/**
 * What a character is wearing, in the shape `@vault/derive` reads (MYDND-57).
 *
 * The web sheet hands `deriveCharacterSheet` its equipped inventory rows with the
 * catalog rows joined on — `content_item.data` carrying the dice, properties and
 * armour class, `magic_item.data.effects` the enchantment. Until MYDND-57 the
 * plugin never had that data at all: an item row's facts live in its note's
 * ` ```vault-item ` fence, which only an async `detail()` reads, so the loadout
 * overlay worked from a hand-written table of weapon names instead.
 *
 * `preloadCatalogs` does the reading once, up front, so the overlay itself stays
 * synchronous — the state layer's AC write runs inside `vault.write`'s sync
 * transform. Every caller of `projectSheetWithInventory` can afford the await
 * first: the roster and the state layer are async already, and the fence
 * renderer draws one tick later.
 */

export type EquippedRow = HydratedRow

/** An item note and its fence data, found by id and then by name. */
export interface ItemDataSource {
  item(key: string): Promise<ItemCatalogLookupInfo | null>
  magicItem(key: string): Promise<MagicItemCatalogLookupInfo | null>
  /**
   * Optional per-batch view (used across one `roster.entries()` or
   * `preloadCatalogs` pass) that indexes the item catalogs once and caches
   * resolved notes instead of re-scanning every folder per equipped item.
   */
  snapshot?(): ItemDataSource
  /** Whether a change at this path can change what either catalog answers (MYDND-465). */
  watchesPath?(path: string): boolean
}

/**
 * A ` ```vault-item ` fence as `normalizeItemData`'s input.
 *
 * The exporter flattens the web app's `data` into scalar keys — `damage: 1d8`,
 * `damage_type: Slashing`, `versatile_damage: 1d10`, `range: 150/600` — where
 * `content_item.data` nests `damage: { dice, type }`. `normalizeItemData` reads
 * the legacy 5e.tools spellings (`dmg1`, `dmgType`, `dmg2`) as well as the
 * canonical one, so the fence is handed over under those names and the library
 * does the rest: the property slugs, the mastery slug, the range.
 */
export function itemDataFromFence(fence: ItemFence | null | undefined): Record<string, unknown> {
  if (!fence) return {}
  return normalizeItemData({
    dmg1: fence.damage,
    dmgType: fence.damage_type,
    dmg2: fence.versatile_damage,
    range: fence.range,
    properties: fence.properties,
    mastery: fence.mastery,
    ac: fence.ac,
    strength: fence.strength,
    stealth: fence.stealth_disadvantage,
    weight: fence.weight,
    effects: fence.effects,
  })
}

/** Indexes a catalog's rows by id and normalised name once per batch. */
function indexCatalog<R extends { id: string; name: string }>(rows: readonly R[]) {
  const byId = new Map<string, R>()
  const byName = new Map<string, R>()
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, row)
    const k = nameKey(row.name)
    if (!byName.has(k)) byName.set(k, row)
  }
  return (key: string): R | undefined => byId.get(key) ?? byName.get(nameKey(key))
}

/** The source over the content layer's two item catalogs. */
export function itemDataSource(content: { items: ItemCatalog; magicItems: MagicItemCatalog }): ItemDataSource {
  const build = (indexed: boolean): ItemDataSource => {
    let findItem: ((key: string) => ItemRow | undefined) | null = null
    let findMagic: ((key: string) => MagicItemRow | undefined) | null = null
    const itemCache = indexed ? new Map<string, Promise<ItemCatalogLookupInfo | null>>() : null
    const magicCache = indexed ? new Map<string, Promise<MagicItemCatalogLookupInfo | null>>() : null

    const lookupItem = (key: string): ItemRow | undefined => {
      if (indexed && typeof content.items.list === 'function') {
        if (!findItem) findItem = indexCatalog(content.items.list())
        return findItem(key)
      }
      return content.items.byId(key) ?? content.items.byName(key)
    }

    const lookupMagic = (key: string): MagicItemRow | undefined => {
      if (indexed && typeof content.magicItems.list === 'function') {
        if (!findMagic) findMagic = indexCatalog(content.magicItems.list())
        return findMagic(key)
      }
      return content.magicItems.byId(key) ?? content.magicItems.byName(key)
    }

    const loadItem = async (key: string): Promise<ItemCatalogLookupInfo | null> => {
      const row = lookupItem(key)
      if (!row) return null
      const detail = content.items.detailFor ? await content.items.detailFor(row) : await content.items.detail(row.id)
      const fence = detail?.fence ?? null
      return {
        id: row.id,
        name: row.name,
        itemType: row.itemType,
        weaponCategory: row.weaponCategory,
        costCp: row.costCp,
        data: itemDataFromFence(fence),
      }
    }

    const item = (key: string): Promise<ItemCatalogLookupInfo | null> => {
      if (!itemCache) return loadItem(key)
      let pending = itemCache.get(key)
      if (!pending) {
        pending = loadItem(key)
        itemCache.set(key, pending)
      }
      return pending
    }

    const loadMagicItem = async (key: string): Promise<MagicItemCatalogLookupInfo | null> => {
      const row = lookupMagic(key)
      if (!row) return null
      const detail = content.magicItems.detailFor
        ? await content.magicItems.detailFor(row)
        : await content.magicItems.detail(row.id)
      const fence = detail?.fence ?? null
      // The weapon or armour it is made from (MYDND-278). `export:items` writes
      // it into the fence (`base_item: dagger`) or, on some notes, as flat
      // frontmatter; only a row's own `base_content_item_id` used to reach the
      // sheet, and nothing that adds a row sets one, so a Dagger of Venom had
      // no dice and Dragon Scale Mail no armour class.
      const baseKey = (typeof fence?.base_item === 'string' && fence.base_item.trim()) || row.baseItemType
      const baseItem = baseKey ? await item(baseKey) : null
      const own = Array.isArray(fence?.effects) ? (fence.effects as unknown[]) : []
      const withSpell = [...own, ...statedSpellAttack(row.bonusSpellAttack, own)]
      const effects = [...withSpell, ...statedBonuses(row, baseItem, withSpell)]
      return {
        id: row.id,
        name: row.name,
        itemType: row.itemType,
        rarity: row.rarity,
        requiresAttunement: row.requiresAttunement,
        bearingCost: row.bearingCost,
        bearingBonus: row.bearingBonus,
        cursed: row.cursed,
        loadoutSlot: row.loadoutSlot,
        setName: row.setName,
        baseItem,
        casts: row.casts,
        charges: chargeCount(row),
        data: { effects },
      }
    }

    const magicItem = (key: string): Promise<MagicItemCatalogLookupInfo | null> => {
      if (!magicCache) return loadMagicItem(key)
      let pending = magicCache.get(key)
      if (!pending) {
        pending = loadMagicItem(key)
        magicCache.set(key, pending)
      }
      return pending
    }

    const source: ItemDataSource = {
      item,
      magicItem,
      snapshot: () => (indexed ? source : build(true)),
      watchesPath: path => (content.items.watchesPath?.(path) ?? true) || (content.magicItems.watchesPath?.(path) ?? true),
    }
    return source
  }

  return build(false)
}

/** `"+2"` → 2; anything that is not a whole, non-zero number → null. */
function bonusOf(value: string | null | undefined): number | null {
  const n = Number(String(value ?? '').trim())
  return value && Number.isInteger(n) && n !== 0 ? n : null
}

/**
 * Items whose stated `bonus_*` holds only some of the time (MYDND-278). The
 * frontmatter carries the number with no condition, so these are read by id:
 *
 * - **Arrow-Catching Shield**: +2 AC against ranged attacks only.
 * - **Quarterstaff of the Acrobat**: +5 AC is a Reaction, once per short rest.
 * - **Rod of Alertness**: +1 AC and saves within its planted aura.
 * - **Bracers of Defense**: +2 AC with no armour and no shield, which `vaultAc`
 *   can check, so it is stated with `requires: 'unarmored'` instead.
 *
 * Anything else the notes state is unconditional in the book.
 */
const CONDITIONAL_BONUS: Record<string, ReadonlyArray<'ac' | 'save' | 'weapon'>> = {
  'arrow-catching-shield': ['ac'],
  'quarterstaff-of-the-acrobat': ['ac'],
  'rod-of-alertness': ['ac', 'save'],
  'bracers-of-defense': ['ac'],
}
const UNARMORED_AC = new Set(['bracers-of-defense'])

/**
 * A note's `bonus_weapon`, `bonus_ac` and `bonus_saving_throw` as the effects
 * they state (MYDND-278), unless the fence carries that effect type already.
 *
 * Read off the frontmatter because `export:items` writes 5e.tools' fields there
 * and no effect into the fence, the way `statedSpellAttack` reads the wand's.
 * Only 1 of the 13 SRD weapons with a `bonus_weapon` has `+N` in its name, so
 * `withStatedEnchantment`'s name rule left the rest at `+0`.
 *
 * `bonus_weapon` counts only on a weapon: an Oil of Sharpness states `+3` and is
 * a potion. The conditional bonuses above are left out.
 */
export function statedBonuses(
  row: Pick<MagicItemRow, 'id' | 'itemType' | 'bonusWeapon' | 'bonusAc' | 'bonusSavingThrow'>,
  base: { itemType?: string | null } | null,
  own: readonly unknown[],
): Array<Record<string, unknown>> {
  const has = (type: string) => own.some(e => (e as { type?: unknown } | null)?.type === type)
  const held = CONDITIONAL_BONUS[row.id] ?? []
  const out: Array<Record<string, unknown>> = []
  const weapon = bonusOf(row.bonusWeapon)
  if (weapon !== null && !held.includes('weapon') && isWeaponCatalogRow({ item_type: row.itemType }, { item_type: base?.itemType ?? null })) {
    if (!has('weapon_attack_bonus')) out.push({ type: 'weapon_attack_bonus', amount: weapon })
    if (!has('weapon_damage_bonus')) out.push({ type: 'weapon_damage_bonus', amount: weapon })
  }
  const ac = bonusOf(row.bonusAc)
  if (ac !== null && !has('ac_bonus')) {
    if (UNARMORED_AC.has(row.id)) out.push({ type: 'ac_bonus', amount: ac, requires: 'unarmored' })
    else if (!held.includes('ac')) out.push({ type: 'ac_bonus', amount: ac })
  }
  const save = bonusOf(row.bonusSavingThrow)
  if (save !== null && !held.includes('save') && !has('saving_throw_bonus')) {
    out.push({ type: 'saving_throw_bonus', amount: save })
  }
  return out
}

/**
 * A note's `bonus_spell_attack: "+3"` as the `spell_attack_bonus` it states
 * (MYDND-117), unless the fence carries one already.
 *
 * `export:items` writes 5e.tools' `bonusSpellAttack` as flat frontmatter for the
 * cards and no effect into the fence, so a worn Wand of the War Mage reached
 * `deriveCharacterSheet` with nothing to add. It is read here rather than in
 * `withStatedEnchantment` because this is where the frontmatter is to hand; it
 * is an ordinary item effect all the same, gated on attunement by
 * `itemBenefitsApply`.
 */
export function statedSpellAttack(bonus: string | null | undefined, own: readonly unknown[]): Array<Record<string, unknown>> {
  const amount = Number(bonus)
  if (!bonus || !Number.isInteger(amount) || amount === 0) return []
  if (own.some(e => (e as { type?: unknown } | null)?.type === 'spell_attack_bonus')) return []
  return [{ type: 'spell_attack_bonus', amount }]
}

const ARMOR_TYPES = new Set(['Light Armor', 'Medium Armor', 'Heavy Armor', 'Shield'])

/**
 * Enchantments the notes do not carry yet, stated as the effects they are.
 *
 * the-vault writes a magic weapon's `+1` into `magic_item.data.effects` from its
 * description (`scripts/gen_magic_item_effects.mjs`, VAULT-218/233), but the
 * magic-item notes are exported without those, so here every enchantment would
 * read as `+0`. (The one effect the exporter does write is a set score,
 * `ability_score_set`, since MYDND-108.) Two rules stand in, both stated rather
 * than guessed:
 *
 * - **A `+N` in the name of a magic weapon, armour or shield is that bonus** —
 *   the DMG names them so ("Weapon, +1"). A weapon gets `+N` to attack and damage;
 *   armour and a shield get `+N` AC.
 * - **Ring and Cloak of Protection are `+1` AC,** by exact id. The substring test
 *   this replaces gave +1 to anything named "protection" or "warding".
 *
 * Both are ordinary item effects, so `itemBenefitsApply` still gates them on
 * attunement. Effects the note does carry win: none is added twice.
 */
const PROTECTION_ITEMS = new Set(['ring-of-protection', 'cloak-of-protection'])

export function withStatedEnchantment(row: EquippedRow): EquippedRow {
  const magic = row.magic_item
  if (!magic) return row
  const own = Array.isArray(magic.data?.effects) ? (magic.data.effects as Array<{ type?: string }>) : []
  const base = row.base_content_item ?? magic.base_item ?? null
  const added: Array<Record<string, unknown>> = []

  const plus = /\+(\d)\b/.exec(magic.name ?? '')
  if (plus) {
    const n = Number(plus[1])
    if (isWeaponCatalogRow(magic, base ?? undefined)) {
      if (!own.some(e => e?.type === 'weapon_attack_bonus')) added.push({ type: 'weapon_attack_bonus', amount: n })
      if (!own.some(e => e?.type === 'weapon_damage_bonus')) added.push({ type: 'weapon_damage_bonus', amount: n })
    } else if (ARMOR_TYPES.has(base?.item_type ?? '') || /armou?r|shield/i.test(magic.item_type ?? '')) {
      if (!own.some(e => e?.type === 'ac_bonus')) added.push({ type: 'ac_bonus', amount: n })
    }
  }
  // "+1 bonus to Armor Class and saving throws" — both halves (MYDND-278).
  if (PROTECTION_ITEMS.has(magic.id ?? '')) {
    if (!own.some(e => e?.type === 'ac_bonus')) added.push({ type: 'ac_bonus', amount: 1 })
    if (!own.some(e => e?.type === 'saving_throw_bonus')) added.push({ type: 'saving_throw_bonus', amount: 1 })
  }
  if (added.length === 0) return row
  return { ...row, magic_item: { ...magic, data: { ...magic.data, effects: [...own, ...added] } } }
}


const ARMOR_BASE = new Set(['Light Armor', 'Medium Armor', 'Heavy Armor', 'Shield'])

/** What a row is as armour (`Medium Armor`, `Shield`), magic or plain, or `null`. */
export function armourTypeOf(row: HydratedRow): string | null {
  const type = (row.content_item ?? row.base_content_item ?? row.magic_item?.base_item)?.item_type ?? ''
  return ARMOR_BASE.has(type) ? type : null
}

/**
 * Magic armour is armour. `vaultAc` and `vaultArmorState` look for the armour on
 * `content_item` alone, and a magic row carries its base on `base_content_item`
 * instead, so a Breastplate of Command would not count as worn. Only armour and
 * shields are moved across: a magic *weapon* must keep `content_item` empty, or
 * `resolveWeaponData` would read the plain base and drop the enchantment.
 */
function asWornArmor(row: EquippedRow): EquippedRow {
  const base = row.base_content_item ?? row.magic_item?.base_item ?? null
  if (row.content_item || !row.magic_item || !base || !ARMOR_BASE.has(base.item_type ?? '')) return row
  return { ...row, content_item: { ...base, name: row.magic_item.name ?? base.name } }
}

/**
 * The catalogs `hydrateRow` reads, with every listed item's note data loaded.
 * Each note is read once however many rows name it. `fallback` answers what no
 * note does — the UI's frontmatter-only lookup, so a row keeps its name.
 */
export async function preloadCatalogs(
  items: ReadonlyArray<{ content_item_id?: string | null; base_content_item_id?: string | null; magic_item_id?: string | null }>,
  source: ItemDataSource | null | undefined,
  fallback?: InventoryCatalogs,
): Promise<InventoryCatalogs> {
  const plain = new Map<string, ItemCatalogLookupInfo | null>()
  const magic = new Map<string, MagicItemCatalogLookupInfo | null>()
  const scoped = source?.snapshot?.() ?? source
  if (scoped) {
    for (const it of items) {
      for (const key of [it.content_item_id, it.base_content_item_id]) {
        if (key && !plain.has(key)) plain.set(key, await scoped.item(key))
      }
      if (it.magic_item_id && !magic.has(it.magic_item_id)) magic.set(it.magic_item_id, await scoped.magicItem(it.magic_item_id))
    }
  }
  return {
    items: {
      byId: key => plain.get(key) ?? fallback?.items?.byId(key) ?? fallback?.items?.byName?.(key) ?? null,
    },
    magicItems: {
      byId: key => magic.get(key) ?? fallback?.magicItems?.byId(key) ?? fallback?.magicItems?.byName?.(key) ?? null,
    },
  }
}

/**
 * Every worn row, hydrated, in the shape `@vault/derive` reads.
 *
 * **Under the loadout system it is `sheetEquipment`'s answer**, the web sheet's
 * own (MYDND-278): the slot puts a slottable item on the sheet and `equipped`
 * does not, so an item taken off the doll leaves the sheet. It used to be
 * "slotted or equipped" whatever the campaign played. Without the loadout
 * system that rule stands: a row slotted under an earlier setting is still worn.
 */
export function equippedRows(
  inv: CharacterInventory,
  catalogs?: InventoryCatalogs,
  opts: ItemBenefitOpts = {},
): EquippedRow[] {
  const rows = inv.items.map(it => hydrateRow(it, catalogs))
  const worn = opts.loadoutSystem
    ? sheetEquipment(rows, opts)
    : rows.filter(r => Boolean(r.loadout_slot) || r.equipped)
  return worn.map(row => asWornArmor(withStatedEnchantment(row)))
}

/** The campaign's toggle, as `@vault/derive`'s item gates read it. */
export interface ItemBenefitOpts {
  loadoutSystem?: boolean
}
