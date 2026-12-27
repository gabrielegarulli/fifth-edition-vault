// The GM's Shop page, at /gm/shop: stock a shop, buy and sell for a
// character, and make change in coins.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Notice } from 'obsidian'

import { copperLabel, kindLabel, kindOf, kindShelf, shelfOf } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import type { ItemRow, MagicItemRow } from '../../compendium'
import {
  ReadFailed,
  useElementWidth,
  useCatalogRows,
  useVaultGeneration,
} from '../../platform/host'
import { useRoster, useCharacters } from '../../characters/host'
import type { CharacterInventory, InventoryCurrency, InventoryItem } from '../../characterModel'
import type { ShopItem } from '../store/shop'
import { hydrateRow } from '../../characterModel'
import {
  customTillKey,
  magicRowToShopItem,
  mundaneRowToShopItem,
  mundaneShelfSub,
  searchShopShelf,
  shelfPriceLabel,
  type ShelfFilter,
} from '../model/shopShelf'
import {
  reconcileTill,
  tillChipVerb,
  tillPhrase,
  type TillLine,
} from '../model/shopTill'
import { logRefusal } from '../model/logRefusal'
import { useGmStores } from './context'
import { EMPTY_CUSTOM_LINE, ShopCustomLine, type CustomLineDraft } from './ShopCustomLine'
import { useMagicEconomy, useCampaignHost } from '../../campaign/host'
import { reported } from '../../platform'

/**
 * The shop, at `/gm/shop` — `buy_item` and `sell_item` without a server.
 *
 * ## It is the first surface where currency and value meet
 *
 * MYDND-5 gave `magic_item_value_percent` its first reader by fixing the blank
 * Value column; MYDND-6 built inventory and currency. This is the first page
 * that *moves* both at once.
 *
 * Every price comes from `@vault/derive` — `magicItemBuyCp` out,
 * `inventorySellCp` in, `canBeBought`/`unbuyableReason` for the refusals.
 * Nothing here computes one, and the spread is a single sentence: **the world
 * sells at twice what it pays.**
 *
 * ## The shelf is the whole catalog, and that is deliberate
 *
 * `the-vault` has a `campaign_shop_stock` table, so a campaign could stock a
 * subset. There is no equivalent here and none is invented: a GM running their
 * own table decides what is for sale by saying so, and a stock list in a plugin
 * would be a second place to maintain the same decision. The search is the
 * shelf.
 *
 * ## It refuses rather than guessing
 *
 * An artifact has no price, essence is harvested rather than sold, and an item
 * whose rarity is `varies` cannot be banded — all three say so in a phrase
 * rather than being silently absent from the list, because "not on the shelf"
 * and "cannot be priced" are different answers to a GM looking for something.
 *
 * ## The board, and the till (MYDND-96)
 *
 * The "Shop · shelf, pack, till" board of the all-sections canvas: the shelf
 * and the character's pack side by side, the purse in the header, and a till
 * along the bottom. **A click no longer trades; it puts the line in the till.**
 * Settle then runs the till through the same `state.shop.sell` and
 * `state.shop.buy` as before — sells first, so their coin is there for the
 * buys — and writes one log line for the lot. Each trade is still its own
 * write; a buy the purse cannot cover stops the settle there and says so, and
 * what already went through stays done, which the till then shows.
 */
export default function GmShopPage() {
  const compendium = useCompendium()
  const { inventory: inventoryStore } = useCharacters()
  const { shop: shopStore } = useGmStores()
  const { activity, activeCampaignId } = useCampaignHost()
  const economy = useMagicEconomy()
  const { entries, loading: rosterLoading, error: rosterError } = useRoster()
  const items = useCatalogRows(() => compendium.items.list(), compendium.items)
  const magicItems = useCatalogRows(() => compendium.magicItems.list(), compendium.magicItems)
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH

  const [characterPath, setCharacterPath] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [shelfFilter, setShelfFilter] = useState<ShelfFilter>('all')
  const [busy, setBusy] = useState(false)
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [till, setTill] = useState<TillLine[]>([])
  const [customForm, setCustomForm] = useState(EMPTY_CUSTOM_LINE)
  const [inventory, setInventory] = useState<{ key: string; value: CharacterInventory } | null>(null)

  // The first character, until the GM picks one. A shop with nobody at the
  // counter is a page that cannot do anything.
  const active = characterPath ?? entries[0]?.path ?? null
  // The purse is in this note, so no other change reads it again (MYDND-465).
  const generation = useVaultGeneration({ match: path => path === active })
  const key = `${active ?? ''}:${generation}`
  const who = entries.find(e => e.path === active) ?? null

  const activeRef = useRef(active)
  const keyRef = useRef(key)
  const mountedRef = useRef(true)
  useEffect(() => {
    activeRef.current = active
    keyRef.current = key
  }, [active, key])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const path = active
    let cancelled = false
    async function run() {
      const value = await inventoryStore.getInventory(path)
      if (!cancelled) setInventory({ key, value })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [active, key, inventoryStore])

  const purse = inventory?.key === key ? inventory.value : null

  const catalogs = useMemo(
    () => ({
      items: { byId: (id: string) => toLookup(compendium.items.byId(id)) },
      magicItems: { byId: (id: string) => toLookup(compendium.magicItems.byId(id)) },
    }),
    [compendium],
  )

  const q = query.trim().toLowerCase()
  const shelf = useMemo(
    () => searchShopShelf(items, magicItems, query, shelfFilter),
    [items, magicItems, query, shelfFilter],
  )

  // --- the till -------------------------------------------------------------

  const inTill = (k: string) => till.find(l => l.key === k)?.quantity ?? 0
  const addToTill = (line: Omit<TillLine, 'quantity'>, max = Infinity, qty = 1): void =>
    setTill(prev => {
      const step = Math.max(1, Math.floor(qty))
      const at = prev.findIndex(l => l.key === line.key)
      if (at === -1) return [...prev, { ...line, quantity: Math.min(max, step) }]
      if (prev[at].quantity >= max) return prev
      return prev.map((l, i) => (i === at ? { ...l, quantity: Math.min(max, l.quantity + step) } : l))
    })
  const dropFromTill = (k: string) => setTill(prev => prev.filter(l => l.key !== k))

  const addCustomLine = (draft: CustomLineDraft): void => {
    const item: ShopItem = {
      kind: 'custom',
      name: draft.name,
      priceCp: draft.unitCp,
      addToInventory: draft.addToInventory,
    }
    addToTill(
      {
        key: customTillKey(draft.name, draft.unitCp, draft.addToInventory),
        kind: 'buy',
        name: draft.name,
        unitCp: draft.unitCp,
        item,
      },
      Infinity,
      draft.quantity,
    )
  }

  const net = till.reduce((sum, l) => sum + (l.kind === 'sell' ? 1 : -1) * l.unitCp * l.quantity, 0)
  const before = purse ? purseCp(purse.currency) : null
  const after = before === null ? null : before + net
  const short = after !== null && after < 0

  // Change the character, change the counter: a till belongs to whoever is at it.
  const changeCharacter = (path: string | null): void => {
    setCharacterPath(path)
    setTill([])
  }

  const settle = (): void => {
    if (!active || busy || till.length === 0) return
    const targetPath = active
    const lines = [...till.filter(l => l.kind === 'sell'), ...till.filter(l => l.kind === 'buy')]
    setBusy(true)
    void (async () => {
      const done = new Set<string>()
      const settledLogs: Array<{ kind: 'buy' | 'sell'; phrase: string }> = []
      let moved = 0
      let wrote = false
      try {
        for (const line of lines) {
          if (line.kind === 'sell') {
            const outcome = await shopStore.sell({
              characterPath: targetPath,
              itemId: line.itemId!,
              quantity: line.quantity,
              economy,
              content: catalogs,
            })
            if (!outcome.ok) throw new Error(outcome.error ?? `Could not sell ${line.name}.`)
            moved += outcome.priceCp ?? 0
            wrote = true
            done.add(line.key)
            settledLogs.push({ kind: 'sell', phrase: tillPhrase(line) })
          } else {
            const outcome = await shopStore.buy({
              characterPath: targetPath,
              item: line.item!,
              quantity: line.quantity,
              economy,
            })
            if (!outcome.ok) throw new Error(outcome.error ?? `Could not buy ${line.name}.`)
            moved -= outcome.priceCp ?? 0
            wrote = true
            done.add(line.key)
            settledLogs.push({ kind: 'buy', phrase: tillPhrase(line) })
          }
        }
        new Notice(`Settled — ${moved >= 0 ? 'received' : 'paid'} ${shelfPriceLabel(Math.abs(moved), '0 cp')}.`)
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        new Notice(reported('G8KQ9D', msg, error))
      } finally {
        // What went through leaves the till. Each trade is one write
        // (MYDND-371), so the line that failed changed nothing and stays.
        setTill(prev => reconcileTill(prev, done))
        if (wrote) {
          try {
            const refreshed = await inventoryStore.getInventory(targetPath)
            if (mountedRef.current && activeRef.current === targetPath) {
              setInventory({ key: keyRef.current, value: refreshed })
            }
          } catch {
            // Keep the last known purse; the next vault event will re-read it.
          }
        }
        if (activeCampaignId && settledLogs.length > 0) {
          const text = `${who?.name ?? 'Someone'} at the shop: ${settledLogs.map(s => s.phrase).join(' · ')}`
          // The trades are done by now; only the log line can be missing, and
          // a refused append (a broken day, MYDND-369) says so (MYDND-387).
          await activity
            .append(activeCampaignId, {
              kind: settledLogs.some(s => s.kind === 'buy') ? 'buy' : 'sell',
              text,
              character: who?.name ?? null,
            })
            .catch((error: unknown) => {
              new Notice(reported('ZMQQ96', logRefusal(text, error), error))
            })
        }
        setBusy(false)
      }
    })()
  }

  // --- the pieces -----------------------------------------------------------

  const shelfEmptyCount =
    shelfFilter === 'gear'
      ? `${items.length.toLocaleString()} gear items on the shelf.`
      : shelfFilter === 'magic'
        ? `${magicItems.length.toLocaleString()} magic items on the shelf.`
        : `${items.length.toLocaleString()} gear and ${magicItems.length.toLocaleString()} magic items on the shelf.`

  const shelfList =
    q.length < 2 ? (
      <p className="bst-empty">
        <strong>Search the shelf</strong>
        {`Type at least two letters. ${shelfEmptyCount}`}
      </p>
    ) : shelf.length === 0 ? (
      <p className="bst-empty">{`Nothing matching “${query.trim()}”.`}</p>
    ) : (
      <div className="bst-sh-list">
        {shelf.map(entry => {
          const item = entry.kind === 'magic' ? magicRowToShopItem(entry.row) : mundaneRowToShopItem(entry.row)
          const price = shopStore.buyPrice(item, economy)
          const refusal = shopStore.refusal(item)
          const k = `buy:${entry.kind}:${entry.row.id}`
          const n = inTill(k)
          const tone = entry.kind === 'magic' ? shelfOf(entry.row.rarity).tone : kindShelf(kindOf(entry.row)).tone
          const sub =
            entry.kind === 'magic'
              ? `${shelfOf(entry.row.rarity).label} · ${kindLabel(entry.row).toLowerCase()}`
              : mundaneShelfSub(entry.row)
          return (
            <div
              key={`${entry.kind}:${entry.row.id}`}
              className={refusal ? 'bst-sh-row bst-sh-row--refused' : n > 0 ? 'bst-sh-row bst-sh-row--till' : 'bst-sh-row'}
            >
              <span aria-hidden="true" className={`bst-dot bst-dot--r-${tone}`} />
              <span className="bst-sh-names">
                <span className="bst-sh-name">{entry.row.name}</span>
                <span className="bst-sh-sub">{sub}</span>
              </span>
              {refusal ? (
                // Shown with the reason rather than hidden: "not on the
                // shelf" and "cannot be priced" are different answers.
                <span className="bst-sh-why">{refusal}</span>
              ) : (
                <>
                  <span className="bst-mono bst-sh-price">{shelfPriceLabel(price)}</span>
                  <button
                    type="button"
                    className={n > 0 ? 'bst-plain bst-sh-btn bst-sh-btn--till' : 'bst-plain bst-sh-btn bst-sh-btn--buy'}
                    aria-label={n > 0 ? `Add another ${entry.row.name} — ${n} in the till` : `Buy ${entry.row.name}`}
                    disabled={busy || !active || price === null}
                    onClick={() =>
                      addToTill({ key: k, kind: 'buy', name: entry.row.name, unitCp: price ?? 0, item })
                    }
                  >
                    {n > 0 ? `In till ×${n}` : 'Buy'}
                  </button>
                </>
              )}
            </div>
          )
        })}
      </div>
    )

  const packList = !purse ? (
    <p className="bst-empty">Reading the inventory…</p>
  ) : purse.items.length === 0 ? (
    <p className="bst-empty">Nothing in this character&apos;s inventory.</p>
  ) : (
    <div className="bst-sh-list">
      {purse.items.map(item => {
        const unit = shopStore.sellPrice(item, economy, catalogs)
        const locked = item.equipped || Boolean(item.loadout_slot)
        const name = item.custom_name || item.name || item.content_item_id || item.magic_item_id || 'Item'
        const magicRow = item.magic_item_id ? magicItems.find(m => m.id === item.magic_item_id) : undefined
        const mundaneRow = !magicRow && item.content_item_id ? items.find(i => i.id === item.content_item_id) : undefined
        const tone = magicRow ? shelfOf(magicRow.rarity).tone : mundaneRow ? kindShelf(kindOf(mundaneRow)).tone : 'none'
        const k = `sell:${item.id}`
        const n = inTill(k)
        return (
          <div key={item.id} className={n > 0 ? 'bst-sh-row bst-sh-row--till' : 'bst-sh-row'}>
            <span aria-hidden="true" className={`bst-dot bst-dot--r-${tone}`} />
            <span className="bst-sh-names">
              <span className="bst-sh-name">{name}</span>
              <span className="bst-sh-sub">{packSub(item, magicRow, mundaneRow, locked)}</span>
            </span>
            {locked ? null : unit === null ? (
              <span className="bst-sh-why">no recorded value</span>
            ) : (
              <>
                <span className="bst-mono bst-sh-price">{`${shelfPriceLabel(unit, '0 cp')}${item.quantity > 1 ? ' ea' : ''}`}</span>
                <button
                  type="button"
                  className={n > 0 ? 'bst-plain bst-sh-btn bst-sh-btn--till' : 'bst-plain bst-sh-btn'}
                  aria-label={n > 0 ? `Sell another ${name} — ${n} in the till` : `Sell ${name}`}
                  disabled={busy || !active || n >= item.quantity}
                  onClick={() =>
                    addToTill({ key: k, kind: 'sell', name, unitCp: unit, itemId: item.id }, item.quantity)
                  }
                >
                  {n > 0 ? `In till${item.quantity > 1 ? ` ×${n}` : ''}` : 'Sell'}
                </button>
              </>
            )}
          </div>
        )
      })}
    </div>
  )

  const purseTiles = purse ? (
    <dl aria-label="Purse" className="bst-sh-purse">
      {(['pp', 'gp', 'sp', 'cp'] as const).map(c => (
        <div key={c} className="bst-sh-coin">
          <dt className="bst-sh-coin-key">
            <span aria-hidden="true" className={`bst-sh-coin-dot bst-sh-coin-dot--${c}`} />
            {c.toUpperCase()}
          </dt>
          <dd className="bst-mono bst-sh-coin-v">{purse.currency[c]}</dd>
        </div>
      ))}
    </dl>
  ) : null

  const characterSelect = (
    <span className="bst-sh-who">
      <span aria-hidden="true" className="bst-avatar bst-avatar--1">
        {(who?.name ?? '?').slice(0, 1).toUpperCase()}
      </span>
      <select
        className="bst-select bst-select--compact"
        aria-label="Character"
        value={active ?? ''}
        onChange={e => changeCharacter(e.target.value || null)}
      >
        {entries.map(e => (
          <option key={e.path} value={e.path}>
            {e.name}
          </option>
        ))}
      </select>
    </span>
  )

  const settleLabel = `Settle${after !== null && till.length > 0 && !short ? ` → ${coins(after)}` : ''}`

  const tillBar = (
    <footer aria-label="The till" className={narrow ? 'bst-bfoot bst-sh-till bst-sh-till--narrow' : 'bst-sh-till'}>
      <span className="bst-sh-till-lines">
        <span className="bst-sh-key">THE TILL</span>
        {till.length === 0 ? (
          <span className="bst-note">Empty — Buy and Sell put lines here; nothing changes hands until you settle.</span>
        ) : (
          <span className="bst-sh-chips">
            {till.map(l => (
              <span key={l.key} className={`bst-sh-chip bst-sh-chip--${l.kind}`}>
                {`${tillChipVerb(l)} ${l.quantity > 1 ? `${l.quantity} × ` : ''}${l.name} `}
                <span className="bst-mono">{`${l.kind === 'sell' ? '+' : '−'}${shelfPriceLabel(l.unitCp * l.quantity, '0 cp')}`}</span>
                <button
                  type="button"
                  className="bst-plain bst-sh-chip-x"
                  aria-label={`Take ${l.name} out of the till`}
                  onClick={() => dropFromTill(l.key)}
                >
                  ✕
                </button>
              </span>
            ))}
          </span>
        )}
      </span>
      {!narrow && <span className="bst-spacer" />}
      {till.length > 0 && before !== null && after !== null ? (
        <span className="bst-sh-till-sum">
          <span className="bst-mono">{`${coins(before)} → ${short ? 'short' : coins(after)}`}</span>
          <span className={short ? 'bst-note bst-note--warn' : 'bst-note'}>
            {short
              ? `${copperLabel(-after)} more than the purse holds — take something out.`
              : `net ${net >= 0 ? '+' : '−'}${shelfPriceLabel(Math.abs(net), '0 cp')} · sells first, then buys · one log line`}
          </span>
        </span>
      ) : null}
      <span className="bst-sh-till-acts">
        {!narrow && (
          <button type="button" className="bst-plain bst-btn-secondary" disabled={busy || till.length === 0} onClick={() => setTill([])}>
            Clear
          </button>
        )}
        <button
          type="button"
          className="bst-plain bst-btn-primary bst-btn-primary--orange"
          disabled={busy || till.length === 0 || short || !active}
          onClick={settle}
        >
          {settleLabel}
        </button>
      </span>
    </footer>
  )

  const dmgPrices = economy.ladder === 'dmg-2024'
  const percentChip = (
    // Said out loud, because a campaign at 50% quietly halves every price on
    // the page and a GM who forgot would read the numbers as book prices.
    <span className="bst-sh-percent">
      {narrow
        ? `magic ${economy.percent}%${dmgPrices ? ' of DMG' : ''}`
        : `Magic at ${economy.percent}%${dmgPrices ? ' of the 2024 DMG' : ''} · sells at twice what it pays`}
    </span>
  )

  const shelfControls = (
    <div className="bst-sh-controls">
      <div role="group" aria-label="Shelf category" className="bst-sh-tabs">
        {SHELF_FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            aria-pressed={shelfFilter === f.id}
            className="bst-plain bst-sh-tab"
            onClick={() => setShelfFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <input
        type="search"
        value={query}
        placeholder="Search the shelf…"
        aria-label="Shop search"
        className="bst-input"
        onChange={e => setQuery(e.target.value)}
      />
    </div>
  )

  const customLine = (
    <ShopCustomLine form={customForm} onForm={setCustomForm} disabled={busy || !active} onAdd={addCustomLine} />
  )

  const nobody = rosterError ? (
    <ReadFailed error={rosterError} canvas />
  ) : !rosterLoading && entries.length === 0 ? (
    <p className="bst-note bst-note--warn">No characters in this vault — there is nobody to buy or sell anything.</p>
  ) : null

  if (narrow) {
    return (
      <div ref={paneRef} className="bst">
        <header className="bst-header bst-header--narrow">
          <div className="bst-titles">
            <h1 className="bst-title">Shop</h1>
            {percentChip}
            <span className="bst-spacer" />
            {characterSelect}
          </div>
          {purseTiles}
          <div role="group" aria-label="Side" className="bst-sh-sides">
            {(['buy', 'sell'] as const).map(s => (
              <button
                key={s}
                type="button"
                aria-current={side === s ? 'true' : undefined}
                className="bst-plain bst-sh-side"
                onClick={() => setSide(s)}
              >
                {s === 'buy' ? 'Buy' : 'Sell from pack'}
              </button>
            ))}
          </div>
          {side === 'buy' ? shelfControls : null}
        </header>
        <div className="my-dnd-vault__scroll bst-sh-narrow">
          {nobody}
          {side === 'buy' ? (
            <>
              {customLine}
              {shelfList}
            </>
          ) : (
            packList
          )}
        </div>
        {tillBar}
      </div>
    )
  }

  return (
    <div ref={paneRef} className="bst">
      <header className="bst-header">
        <h1 className="bst-title">Shop</h1>
        {percentChip}
        <span className="bst-spacer" />
        {characterSelect}
        {purseTiles}
      </header>
      <div className="bst-sh-board">
        <section aria-label="The shelf" className="bst-sh-col">
          <div className="bst-sh-head">
            <h2 className="bst-sh-h">The shelf</h2>
            <span className="bst-note">the whole catalog — search is the stock</span>
          </div>
          {shelfControls}
          <div className="my-dnd-vault__scroll bst-sh-scroll">
            {nobody}
            {shelfList}
          </div>
          {customLine}
        </section>
        <section aria-label={`${who?.name ?? 'The'} pack`} className="bst-sh-col">
          <div className="bst-sh-head">
            <h2 className="bst-sh-h">{who ? `${who.name}’s pack` : 'The pack'}</h2>
            <span className="bst-note">sells at half the shelf price; gems, art and trade goods at full price</span>
          </div>
          <div className="my-dnd-vault__scroll bst-sh-scroll">{packList}</div>
        </section>
      </div>
      {tillBar}
    </div>
  )
}

/** Below this the two columns become a Buy / Sell switch (the narrow board). */
const WIDE_WIDTH = 760

const SHELF_FILTERS: ReadonlyArray<{ id: ShelfFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'gear', label: 'Gear' },
  { id: 'magic', label: 'Magic' },
]

/** `copperLabel`, except an empty purse is "0 gp" rather than a dash. */
const coins = (cp: number): string => (cp === 0 ? '0 gp' : (copperLabel(cp) ?? '—'))

const purseCp = (c: InventoryCurrency): number => c.pp * 1000 + c.gp * 100 + c.sp * 10 + c.cp

function packSub(
  item: InventoryItem,
  magicRow: MagicItemRow | undefined,
  mundaneRow: ItemRow | undefined,
  locked: boolean,
): string {
  return [
    item.quantity > 1 ? `×${item.quantity}` : null,
    magicRow ? shelfOf(magicRow.rarity).label.toLowerCase() : mundaneRow?.itemType ? mundaneRow.itemType.toLowerCase() : null,
    item.quirks && item.quirks.length > 0 ? `${item.quirks.length} quirk${item.quirks.length === 1 ? '' : 's'}` : null,
    // Under the loadout system the slot *is* what puts an item on the sheet,
    // so selling an equipped one is an AC change nobody asked for.
    locked ? 'equipped — unequip to sell' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A catalog row in the shape `hydrateRow` wants. */
function toLookup(row: { id: string; name: string; itemType?: string | null } | undefined) {
  if (!row) return null
  const full = row as MagicItemRow & { costCp?: number | null; weaponCategory?: string | null }
  return {
    id: full.id,
    name: full.name,
    itemType: full.itemType ?? null,
    weaponCategory: full.weaponCategory ?? null,
    costCp: full.costCp ?? null,
    rarity: full.rarity ?? null,
    bearingCost: full.bearingCost ?? null,
    bearingBonus: full.bearingBonus ?? null,
    cursed: full.cursed ?? false,
    loadoutSlot: full.loadoutSlot ?? null,
    setName: full.setName ?? null,
  }
}

// `hydrateRow` is re-exported from the state layer and used by `sellPrice`; this
// page only needs the lookup shape above. Named here so the dependency is
// visible rather than implied.
void hydrateRow
