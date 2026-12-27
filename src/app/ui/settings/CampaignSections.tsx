// Campaign selector, creation form, active campaign rules (pricing, loadout,
// quirk costs), and the Books-in-Play filter on the Settings page.

import { useEffect, useRef, useState } from 'react'
import {
  CAMPAIGN_VALUE_PERCENT_MAX,
  CAMPAIGN_VALUE_PERCENT_MIN,
  campaignValuePercent,
} from '@vault/derive/campaignPricing.js'
import { MAGIC_ITEM_LADDERS, magicItemLadder, type MagicItemLadder } from '@vault/derive/magicItemLadders.js'
import { rarityValueCp } from '@vault/derive/magicItemValue.js'

import { booksOf, copperLabel, type ShelfKind } from '../../../compendium'
import { useCompendium } from '../../../compendium/host'
import { useCatalogRows, Empty } from '../../../platform/host'
import { Problem, Section, SettingRow, Switch, errorMessage } from './primitives'
import type { Campaign } from '../../../campaign'
import { useActiveCampaign, useCampaigns, useCampaignHost } from '../../../campaign/host'
import { reported } from '../../../platform'

/** The rarities the price strip shows, at the campaign's percentage. */
const BANDS: readonly { rarity: string; label: string; tone: string }[] = [
  { rarity: 'uncommon', label: 'Uncommon', tone: 'uncommon' },
  { rarity: 'rare', label: 'Rare', tone: 'rare' },
  { rarity: 'very rare', label: 'Very rare', tone: 'veryrare' },
  { rarity: 'legendary', label: 'Legendary', tone: 'legendary' },
]

const LADDER_LABEL: Record<MagicItemLadder, string> = {
  vault: 'The Vault’s prices',
  'dmg-2024': '2024 DMG prices',
}

interface Overlay {
  /** The rows this overlay was built against. Identity is the reset signal. */
  rows: Campaign[]
  patch: Record<string, Partial<Campaign>>
  added: Campaign[]
}

const EMPTY_OVERLAY: Overlay = { rows: [], patch: {}, added: [] }

export function CampaignSections({ narrow }: { narrow: boolean }) {
  const { campaigns: campaignsStore, chosenCampaignId, setActiveCampaignId, campaignsReadOnly } = useCampaignHost()
  const campaigns = useCampaigns()
  const active = useActiveCampaign()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  /**
   * An optimistic overlay, because a write and the re-read are not the same
   * tick.
   *
   * `vault.process` resolves when the file is written; Obsidian then re-indexes
   * asynchronously and `useVaultGeneration` debounces the event by 250ms. Reading
   * the campaign back immediately gives the *old* frontmatter, so a toggle
   * without this snaps back under the GM's finger for a quarter of a second.
   *
   * It clears by comparing `campaigns` **by identity** rather than in an effect:
   * `useCatalogRows` memoises the array per vault generation, so a new array
   * *is* the signal that the re-read has happened. That is the "adjust during
   * render" shape the `react-hooks/set-state-in-effect` rule asks for, and it
   * needs no dependency array to get right.
   */
  const [overlay, setOverlay] = useState<Overlay>(() => ({ rows: campaigns, patch: {}, added: [] }))
  const { patch, added } = overlay.rows === campaigns ? overlay : EMPTY_OVERLAY

  // A campaign just created is not in `campaigns` yet either, for the same
  // reason a toggle's new value is not — so it is carried here until the re-read
  // catches up, and dropped as soon as the list contains it.
  const shown = [...campaigns, ...added.filter(a => !campaigns.some(c => c.id === a.id))]
    .map(c => ({ ...c, ...patch[c.id] }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const resolved = active ?? (added.length === 1 ? added[0] : null)
  // The stored choice first, not the resolved one (MYDND-204): a campaign
  // created and chosen a moment ago is in `shown` but not yet in the vault's
  // list, so the provider cannot resolve to it until the re-read lands.
  const activeShown = shown.find(c => c.id === chosenCampaignId) ?? (resolved ? { ...resolved, ...patch[resolved.id] } : null)

  const run = async (campaign: Campaign, change: Partial<Campaign>, write: () => Promise<void>) => {
    setError(null)
    // `added`, not the raw overlay's: a re-read has dropped those already, and a
    // campaign since deleted or renamed would show again (MYDND-460).
    setOverlay({ rows: campaigns, added, patch: { ...patch, [campaign.id]: { ...patch[campaign.id], ...change } } })
    try {
      await write()
    } catch (cause) {
      // Roll the overlay back, so the control shows what the note says rather
      // than what the GM asked for. `parseNote` refuses a note whose
      // frontmatter it cannot read, which is the error that actually turns up.
      setOverlay({ rows: campaigns, patch: {}, added })
      setError(reported('5NAY6X', errorMessage(cause), cause))
    }
  }

  const create = async () => {
    setError(null)
    try {
      const created = await campaignsStore.create(name)
      setName('')
      setOverlay({ rows: campaigns, patch, added: [...added, created] })
      // Selected straight away — creating a campaign is choosing it.
      setActiveCampaignId(created.id)
    } catch (cause) {
      setError(reported('3BMMSN', errorMessage(cause), cause))
    }
  }

  return (
    <>
      <Section id="campaign" title="Campaign" file={`${campaignsStore.folder()}/*.md`} narrow={narrow}>
        {error && <Problem>{error}</Problem>}

        {shown.length === 0 ? (
          <Empty title="No campaigns yet">
            Everything campaign-scoped — the magic economy, the equipment system, crafting costs — needs one. Name it
            below and it becomes a note you can open.
          </Empty>
        ) : null}

        <div
          role="radiogroup"
          aria-label="Active campaign"
          className={narrow ? 'bst-st-campaigns bst-st-campaigns--narrow' : 'bst-st-campaigns'}
        >
          {shown.map(campaign => {
            const isActive = activeShown?.id === campaign.id
            return (
              <label key={campaign.id} className={isActive ? 'bst-st-campaign bst-st-campaign--on' : 'bst-st-campaign'}>
                <input
                  type="radio"
                  name="my-dnd-vault-campaign"
                  className="bst-st-radio"
                  checked={isActive}
                  onChange={() => setActiveCampaignId(campaign.id)}
                />
                <span className="bst-st-campaign-names">
                  <strong>{campaign.name}</strong>
                  <span className="bst-note">
                    {[
                      `magic at ${campaign.magicItemValuePercent}%`,
                      campaign.magicItemPrices === 'vault' ? null : LADDER_LABEL[campaign.magicItemPrices],
                      campaign.loadoutSystem ? 'loadout slots' : 'attunement',
                      campaign.quirkCosts ? 'quirk costs on' : null,
                      null,
                      campaign.carryingCapacity ? 'carrying capacity on' : null,
                      campaign.sourcesOff.length > 0
                        ? `${campaign.sourcesOff.length} ${campaign.sourcesOff.length === 1 ? 'book' : 'books'} off`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {isActive ? <span className="bst-st-current">Current</span> : null}
              </label>
            )
          })}
          {/* A player on the web cannot create a campaign note (MYDND-223). */}
          {campaignsReadOnly ? null : (
            <form
              className="bst-st-create"
              onSubmit={e => {
                e.preventDefault()
                if (name.trim() !== '') void create()
              }}
            >
              <input
                type="text"
                value={name}
                placeholder="New campaign name"
                aria-label="New campaign name"
                className="bst-input"
                onChange={e => setName(e.target.value)}
                spellCheck={false}
              />
              <button type="submit" className="bst-plain bst-btn-primary bst-btn-sm" disabled={name.trim() === ''}>
                Create
              </button>
            </form>
          )}
        </div>
        <span className="bst-note">
          A campaign is its note. Renaming the note in Obsidian renames the campaign; which one is <em>open</em> is this
          machine&rsquo;s choice, kept in the plugin&rsquo;s own data.
        </span>
      </Section>

      {/* The three rules. Hidden rather than disabled when there is no campaign:
          a switch that cannot be switched is an invitation to try. */}
      {activeShown && (
        <Section
          id="rules"
          title="Rules this campaign plays by"
          file={`${campaignsStore.folder()}/${activeShown.id}.md`}
          narrow={narrow}
        >
          {campaignsReadOnly ? (
            <p className="bst-note">
              Set by your GM. You can see the rules this campaign plays by, but only the GM can change them.
            </p>
          ) : null}
          <SettingRow
            name="Magic item prices"
            description="Which price list this campaign uses. On both, a consumable is worth half its rarity's price, and the shop sells at twice what it pays."
          >
            <select
              className="bst-select"
              aria-label="Magic item price list"
              disabled={campaignsReadOnly}
              value={activeShown.magicItemPrices}
              onChange={e => {
                const next = magicItemLadder(e.target.value)
                void run(activeShown, { magicItemPrices: next }, () =>
                  campaignsStore.setMagicItemPrices(activeShown, next),
                )
              }}
            >
              {MAGIC_ITEM_LADDERS.map(ladder => (
                <option key={ladder} value={ladder}>
                  {LADDER_LABEL[ladder]}
                </option>
              ))}
            </select>
          </SettingRow>
          {/* Keyed by campaign, so a number typed for one is never saved to another. */}
          <MagicItemPercentage
            key={activeShown.id}
            value={activeShown.magicItemValuePercent}
            ladder={activeShown.magicItemPrices}
            disabled={campaignsReadOnly}
            onSave={next =>
              void run(activeShown, { magicItemValuePercent: next }, () =>
                campaignsStore.setMagicItemValuePercent(activeShown, next),
              )
            }
          />

          <SettingRow
            name="Loadout system"
            description="Thirteen equipment slots and a Bearing budget, in place of attunement to three items. Both systems' data is kept either way, so switching back is free."
          >
            <Switch
              label="Loadout system"
              disabled={campaignsReadOnly}
              checked={activeShown.loadoutSystem}
              onChange={next =>
                void run(activeShown, { loadoutSystem: next }, () => campaignsStore.setLoadoutSystem(activeShown, next))
              }
            />
          </SettingRow>

          {/* Prices crafted quirks, so the SRD edition, with no crafting, has no use for it (MYDND-129). */}
          {null}

          {/* Optional martial-level armour techniques (MYDND-344), full edition only. */}
          {null}

          <SettingRow
            name="Carrying capacity"
            description="Each character's Inventory adds up what it carries and says when it is over what its Strength and size allow. The Speed on the sheet does not change. An item whose note gives no weight is left out of the total, and the line says how many are."
          >
            <Switch
              label="Carrying capacity"
              disabled={campaignsReadOnly}
              checked={activeShown.carryingCapacity}
              onChange={next =>
                void run(activeShown, { carryingCapacity: next }, () => campaignsStore.setCarryingCapacity(activeShown, next))
              }
            />
          </SettingRow>

          <BooksInPlay
            off={activeShown.sourcesOff}
            disabled={campaignsReadOnly}
            onChange={next => void run(activeShown, { sourcesOff: next }, () => campaignsStore.setSourcesOff(activeShown, next))}
          />
        </Section>
      )}
    </>
  )
}

/**
 * The percentage box and the prices it makes. What is typed is a draft: the
 * prices follow it, and the campaign's note is written once, on Enter, on
 * leaving the box, or as the settings close (MYDND-460). Writing on each key
 * saved 1 and 12 on the way to 120, and 0% for a box cleared to type over.
 */
function MagicItemPercentage({
  value,
  ladder,
  disabled,
  onSave,
}: {
  value: number
  ladder: MagicItemLadder
  disabled: boolean
  onSave: (next: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  // An empty box is nothing to save: it goes back to the campaign's number.
  const percent = draft === null || draft.trim() === '' ? value : campaignValuePercent({ magic_item_value_percent: draft })

  const commit = () => {
    if (draft === null) return
    setDraft(null)
    if (percent !== value) onSave(percent)
  }
  // Escape and a press outside close the settings with no blur, so what is
  // still a draft is saved as the box goes.
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => () => latest.current(), [])

  return (
    <>
      <SettingRow
        name="Magic item percentage"
        description="What this campaign's magic economy runs at, as a whole percentage of that list. It scales the rarity bands, never a price written on an item by hand."
      >
        <span className="bst-st-percent">
          <input
            type="number"
            min={CAMPAIGN_VALUE_PERCENT_MIN}
            max={CAMPAIGN_VALUE_PERCENT_MAX}
            step={5}
            value={draft ?? value}
            aria-label="Magic item value percent"
            disabled={disabled}
            className="bst-input bst-st-number"
            onChange={e => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={e => {
              if (e.key === 'Enter') commit()
            }}
          />
          <span className="bst-mono">%</span>
        </span>
      </SettingRow>
      <div className="bst-st-bands">
        <span className="bst-note">{`At ${percent}%:`}</span>
        {BANDS.map(b => (
          <span key={b.rarity} className="bst-st-band">
            <span aria-hidden="true" className={`bst-dot bst-dot--sm bst-dot--r-${b.tone}`} />
            {b.label}
            <span className="bst-mono">{copperLabel(rarityValueCp(b.rarity, percent, ladder)) ?? '—'}</span>
          </span>
        ))}
      </div>
    </>
  )
}

const KIND_LABEL: Record<ShelfKind, string> = {
  core: 'Core rules',
  official: 'Official',
  book: 'Third-party',
  legacy: 'Legacy (5e)',
}

/**
 * Which books this table plays with (MYDND-219): a checkbox per book the
 * vault's classes, species and backgrounds come from, ticked while in play.
 * The list is the vault's own (`booksOf`), so a book exported tomorrow is on it
 * tomorrow, ticked. Unticking writes `sources_off` on the campaign's note; the
 * builder's lists and the Classes page leave the book out, and a character
 * already built from it keeps its picks.
 */
function BooksInPlay({
  off,
  onChange,
  disabled = false,
}: {
  off: readonly string[]
  onChange: (next: string[]) => void
  /** A player on the web build: the table's books, shown and not changeable (MYDND-223). */
  disabled?: boolean
}) {
  const compendium = useCompendium()
  const classes = useCatalogRows(() => compendium.classes.list(), compendium.classes)
  const species = useCatalogRows(() => compendium.species.list(), compendium.species)
  const backgrounds = useCatalogRows(() => compendium.backgrounds.list(), compendium.backgrounds)
  const books = booksOf([...classes, ...species, ...backgrounds])
  const offSet = new Set(off)
  // One book is nothing to choose between (the SRD edition): no control.
  if (books.length < 2) return null
  const kinds = [...new Set(books.map(b => b.kind))]
  const toggle = (source: string, inPlay: boolean) =>
    onChange(inPlay ? off.filter(s => s !== source) : [...off, source])

  return (
    <div className="bst-st-books-row">
      <span className="bst-st-row-text">
        <strong>Books in play</strong>
        <span className="bst-note">
          Untick a book this table does not play with. Its classes, species and backgrounds leave the Character Builder
          and the Classes page; a character already built from it keeps its picks. The count is how many of those the
          book holds.
        </span>
      </span>
      {kinds.map(kind => (
        <div key={kind} role="group" aria-label={`${KIND_LABEL[kind]} books`} className="bst-st-books">
          <span aria-hidden="true" className="bst-st-books-kind">
            {KIND_LABEL[kind]}
          </span>
          {books
            .filter(b => b.kind === kind)
            .map(b => (
              <label key={b.source} className="bst-check">
                <input
                  type="checkbox"
                  className="bst-checkbox"
                  checked={!offSet.has(b.source)}
                  disabled={disabled}
                  onChange={e => toggle(b.source, e.target.checked)}
                />
                <span className="bst-check-label">{b.label}</span>{' '}
                <span className="bst-tier-count">{b.count.toLocaleString('en-US')}</span>
              </label>
            ))}
        </div>
      ))}
    </div>
  )
}
