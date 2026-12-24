import { CAMPAIGN_VALUE_PERCENT_DEFAULT } from '@vault/derive/campaignPricing.js'
import { MAGIC_ITEM_LADDER_DEFAULT, type MagicItemLadder } from '@vault/derive/magicItemLadders.js'
import { useMemo } from 'react'

import { touchesFolder } from '../../../platform'
import { useCatalogRows } from '../../../platform/host'
import type { Campaign } from '../../store/campaigns'
import { useCampaignHost } from '../context'

/**
 * Every campaign in the vault, rebuilt only when the vault changes.
 *
 * Through `useCatalogRows` for the same reason the catalogs are: `list()` walks
 * every markdown file. There are rarely more than two campaigns, so the cost is
 * nothing — but the *referential stability* is what the settings page's
 * optimistic overlay keys off, and that matters at any size.
 */
export function useCampaigns(): Campaign[] {
  const { campaigns } = useCampaignHost()
  return useCatalogRows(
    () => campaigns.list(),
    path => touchesFolder(campaigns.folder(), path),
  )
}

/**
 * The campaign whose rules are in play, or `null`.
 *
 * A lookup of the provider's `activeCampaignId`, which is already resolved —
 * the chosen campaign, else the only one, never the first of several
 * (`resolveCampaignId`). It used to do that resolving itself while every other
 * reader took the raw choice, which is how Home and the log came to disagree
 * (MYDND-204); now there is one answer and this is its row.
 *
 * It returns `null` rather than a default-shaped campaign so that a surface
 * which needs one can say so. The one caller that only wants the economy uses
 * `useMagicEconomy` below, where "no campaign" has a correct answer.
 */
export function useActiveCampaign(): Campaign | null {
  const { activeCampaignId } = useCampaignHost()
  const campaigns = useCampaigns()
  return campaigns.find(c => c.id === activeCampaignId) ?? null
}

/**
 * What the magic economy runs at: the price ladder, and a whole percent of it.
 *
 * The two travel together because no price can be read from one alone: a page
 * that passed the percentage and forgot the ladder would quote the Vault's
 * prices in a campaign on the 2024 ones. With no campaign, or none chosen, it
 * is the Vault ladder at 100, `@vault/derive`'s own defaults.
 */
export function useMagicEconomy(): { percent: number; ladder: MagicItemLadder } {
  const active = useActiveCampaign()
  const percent = active?.magicItemValuePercent ?? CAMPAIGN_VALUE_PERCENT_DEFAULT
  const ladder = active?.magicItemPrices ?? MAGIC_ITEM_LADDER_DEFAULT
  return useMemo(() => ({ percent, ladder }), [percent, ladder])
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The books turned off for the active campaign (MYDND-219), as a set of
 * `source` keys for `booksInPlay`. Empty, so nothing is filtered, when there is
 * no campaign: a vault with no table plays with every book it holds.
 *
 * The same set until the campaign's list changes, so a memo keyed on it holds.
 */
export function useSourcesOff(): ReadonlySet<string> {
  const off = useActiveCampaign()?.sourcesOff
  const key = off?.join('|') ?? ''
  return useMemo(() => (key === '' ? NONE : new Set(key.split('|'))), [key])
}
