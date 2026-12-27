// The campaign store: a table's rules (prices, loadout, books in play), read
// from and written to one note per campaign.

import {
  CAMPAIGN_VALUE_PERCENT_DEFAULT,
  campaignValuePercent,
} from '@vault/derive/campaignPricing.js'
import {
  MAGIC_ITEM_LADDER_DEFAULT,
  magicItemLadder,
  type MagicItemLadder,
} from '@vault/derive/magicItemLadders.js'

import {
  ARMOUR_MASTERIES_NOTE_LINE,
  bool,
  createOnly,
  DEFAULT_CAMPAIGNS_FOLDER,
  noteName,
  parseNote,
  PLUGIN_TITLE,
  QUIRK_COSTS_NOTE_LINE,
  serialiseNote,
  type StateVault,
  str,
  strList,
  uniqueName,
} from '../../platform'


/** The default campaigns folder. The one in use is `Campaigns.folder()` (MYDND-184). */
export const CAMPAIGNS_FOLDER = DEFAULT_CAMPAIGNS_FOLDER

export interface Campaign {
  /** The note's slug. The identity — see the note about `campaign_id` above. */
  id: string
  path: string
  name: string
  /** Thirteen slots and Bearing, in place of attunement-to-three. */
  loadoutSystem: boolean
  quirkCosts: boolean
  /** Optional Advanced Armour Masteries rule (MYDND-344). Off by default. */
  armourMasteries: boolean
  /** The book's Carrying Capacity rule (MYDND-408): a character's Inventory weighs its bag. Off by default. */
  carryingCapacity: boolean
  /** What this campaign's magic economy runs at, as a whole percent of book. */
  magicItemValuePercent: number
  /** Which price ladder that percentage scales: the Vault's, or the 2024 DMG's (MYDND-407). */
  magicItemPrices: MagicItemLadder
  /**
   * The books turned off for this table (MYDND-219): `source` keys, sorted and
   * unique. Empty means every book is in play, which is also what a note
   * without the key says, so a book exported later shows up without anyone
   * turning it on. Read by `useBooksInPlay`.
   */
  sourcesOff: string[]
}

export interface Campaigns {
  /** Where campaign notes are read from and created, as the settings have it (MYDND-184). */
  folder(): string
  list(): Campaign[]
  byId(id: string | null | undefined): Campaign | null
  create(name: string): Promise<Campaign>
  setLoadoutSystem(campaign: Campaign, enabled: boolean): Promise<void>
  setQuirkCosts(campaign: Campaign, enabled: boolean): Promise<void>
  setArmourMasteries(campaign: Campaign, enabled: boolean): Promise<void>
  setCarryingCapacity(campaign: Campaign, enabled: boolean): Promise<void>
  setMagicItemValuePercent(campaign: Campaign, percent: number): Promise<void>
  setMagicItemPrices(campaign: Campaign, ladder: MagicItemLadder): Promise<void>
  setSourcesOff(campaign: Campaign, sources: readonly string[]): Promise<void>
}

/**
 * Frontmatter keys, spelled as the web app's columns are.
 *
 * Deliberately not renamed to camelCase or shortened: `docs/lessons/loadout.md`,
 * the plpgsql RPCs and fifteen tickets of reasoning all talk about
 * `loadout_system` and `magic_item_value_percent`, and a GM reading the note
 * beside that documentation should see the same words.
 */
const KEY = {
  loadoutSystem: 'loadout_system',
  quirkCosts: 'quirk_costs',
  armourMasteries: 'armour_masteries',
  carryingCapacity: 'carrying_capacity',
  valuePercent: 'magic_item_value_percent',
  prices: 'magic_item_prices',
  sourcesOff: 'sources_off',
} as const

/**
 * Which campaign is in play, given the stored choice (MYDND-204).
 *
 * The chosen campaign when a note by that name exists; otherwise **the only
 * campaign, and never the first of several**. A vault with one campaign should
 * not make the GM choose it; a vault with three and no choice made has no
 * answer, and inventing one is the bug `campaignCodes.listAll` was written to
 * fix — the web app read `limit(1)` for years, so a second campaign was
 * invisible and the active one could not be picked.
 *
 * A choice naming a missing campaign — its note renamed or deleted — answers
 * like no choice, rather than sending the log and the encounter to a folder no
 * campaign owns.
 *
 * Resolved **once, here**, because it used to be resolved in one hook and read
 * raw everywhere else: with one campaign and no choice, Home named the campaign
 * and priced at its rules while the log, the encounter and every roll said none
 * was active and silently skipped their writes.
 */
export function resolveCampaignId(campaigns: readonly Campaign[], chosen: string | null): string | null {
  if (chosen !== null && campaigns.some(c => c.id === chosen)) return chosen
  return campaigns.length === 1 ? campaigns[0].id : null
}

/**
 * The active campaign's sheet-affecting rules, read live as one object so new
 * campaign switches do not add another getter parameter across the host wiring
 * (MYDND-278, MYDND-344).
 */
export interface ActiveCampaignRules {
  loadoutSystem: boolean
  armourMasteries: boolean
}

export const DEFAULT_CAMPAIGN_RULES: ActiveCampaignRules = {
  loadoutSystem: false,
  armourMasteries: false,
}

/**
 * The rules the campaign in play runs under. Everything reads as `false` with
 * no campaign resolved.
 */
export function activeCampaignRules(campaigns: readonly Campaign[], chosen: string | null): ActiveCampaignRules {
  const id = resolveCampaignId(campaigns, chosen)
  const active = campaigns.find(c => c.id === id)
  return {
    loadoutSystem: active?.loadoutSystem === true,
    armourMasteries: active?.armourMasteries === true,
  }
}

/** Trimmed, unique and sorted, so the same set always writes the same list. */
const sourceSet = (sources: readonly string[]): string[] =>
  [...new Set(sources.map(s => s.trim()).filter(s => s !== ''))].sort((a, b) => a.localeCompare(b))

export function createCampaigns(vault: StateVault, folder: () => string = () => CAMPAIGNS_FOLDER): Campaigns {
  const rows = (): Campaign[] =>
    vault.notesIn(folder()).map(note => ({
      id: note.slug,
      path: note.path,
      name: str(note.frontmatter.title) ?? note.slug,
      loadoutSystem: bool(note.frontmatter[KEY.loadoutSystem]),
      quirkCosts: bool(note.frontmatter[KEY.quirkCosts]),
      armourMasteries: bool(note.frontmatter[KEY.armourMasteries]),
      carryingCapacity: bool(note.frontmatter[KEY.carryingCapacity]),
      // Through derive rather than `num()`: `campaignPricing.js` is canonical
      // for this one number and already handles every shape that reaches it,
      // including the `Number(null) === 0` trap that would price a whole
      // campaign at nothing.
      magicItemValuePercent: campaignValuePercent({
        magic_item_value_percent: note.frontmatter[KEY.valuePercent],
      }),
      magicItemPrices: magicItemLadder(note.frontmatter[KEY.prices]),
      // `strList`, so a hand-typed `sources_off: GHPG` is one book, not nothing.
      sourcesOff: sourceSet(strList(note.frontmatter[KEY.sourcesOff])),
    }))

  /** One field, one atomic write. */
  const setKey = (campaign: Campaign, key: string, value: unknown): Promise<void> =>
    vault.write(campaign.path, markdown => {
      const doc = parseNote(markdown)
      return serialiseNote({ ...doc, frontmatter: { ...doc.frontmatter, [key]: value } })
    })

  return {
    folder,

    list: () => rows().sort((a, b) => a.name.localeCompare(b.name)),

    byId: id => (id == null ? null : (rows().find(c => c.id === id) ?? null)),

    create: async name => {
      const title = name.trim() === '' ? 'New campaign' : name.trim()
      const taken = new Set(vault.notesIn(folder()).map(n => n.slug))
      const slug = uniqueName(noteName(title), taken)
      const path = `${folder()}/${slug}.md`

      const note = serialiseNote({
        frontmatter: {
          title,
          tags: ['campaign'],
          [KEY.loadoutSystem]: false,
          [KEY.quirkCosts]: false,
          [KEY.armourMasteries]: false,
          [KEY.carryingCapacity]: false,
          [KEY.valuePercent]: CAMPAIGN_VALUE_PERCENT_DEFAULT,
          [KEY.prices]: MAGIC_ITEM_LADDER_DEFAULT,
          [KEY.sourcesOff]: [],
        },
        body: BODY(title),
      })
      // `createOnly`, as a harvest: the index can miss a note that is there.
      await vault.write(path, createOnly(path, note))

      return {
        id: slug,
        path,
        name: title,
        loadoutSystem: false,
        quirkCosts: false,
        armourMasteries: false,
        carryingCapacity: false,
        magicItemValuePercent: CAMPAIGN_VALUE_PERCENT_DEFAULT,
        magicItemPrices: MAGIC_ITEM_LADDER_DEFAULT,
        sourcesOff: [],
      }
    },

    setLoadoutSystem: (campaign, enabled) => setKey(campaign, KEY.loadoutSystem, enabled),
    setQuirkCosts: (campaign, enabled) => setKey(campaign, KEY.quirkCosts, enabled),
    setArmourMasteries: (campaign, enabled) => setKey(campaign, KEY.armourMasteries, enabled),
    setCarryingCapacity: (campaign, enabled) => setKey(campaign, KEY.carryingCapacity, enabled),

    setMagicItemValuePercent: (campaign, percent) =>
      // Clamped here, where the web app clamps it in a CHECK constraint and in
      // the RPCs. There is no database to refuse a bad value, so the writer is
      // the only place left that can.
      setKey(campaign, KEY.valuePercent, campaignValuePercent({
        magic_item_value_percent: percent,
      })),

    setMagicItemPrices: (campaign, ladder) => setKey(campaign, KEY.prices, ladder),

    setSourcesOff: (campaign, sources) => setKey(campaign, KEY.sourcesOff, sourceSet(sources)),
  }
}

/**
 * What a new campaign note says.
 *
 * Prose rather than an empty file, because the note is going to be read by a
 * human in Obsidian long before anything else reads it, and "where did this
 * come from and may I edit it" is the first question it should answer. The
 * three settings are editable in Properties — they are authored scalars, not
 * derived keys, so unlike a generated frontmatter key there is nothing here to
 * clobber on a regeneration.
 */
const BODY = (title: string) => `
# ${title}

Campaign settings for ${PLUGIN_TITLE}. Edit the properties above here or in the
plugin's Settings page — they are the same values.

- **Loadout system** — thirteen equipment slots and a Bearing budget, in place
  of attunement to three items. Both systems' data is kept either way, so
  switching back is free.
${QUIRK_COSTS_NOTE_LINE}${ARMOUR_MASTERIES_NOTE_LINE}- **Carrying capacity** — a character's Inventory adds up what it carries and says
  when it is over what its Strength and size allow. It changes no number.
- **Magic item value percent** — what this campaign's magic economy runs at, as
  a whole percentage of the prices chosen below. It scales the rarity bands and
  never a price written on an item by hand. 100 leaves them as they are.
- **Magic item prices** — the price list that percentage scales: \`vault\`, this
  plugin's own, or \`dmg-2024\`, the 2024 rules' values. On both, a consumable is
  worth half its rarity's price.
- **Sources off** — the books this table does not play with, by source key
  (\`GHPG\`, \`TDCSR\`). Their classes, subclasses, species, backgrounds,
  feats and spells leave the Character Builder and the Classes page, and start
  unticked in every other catalog's Source filter; a character already built
  from one keeps it. Empty means every book is in play.

Players on the website read this note, this text included, and cannot change
it. Keep anything they should not see in another note.
`.trimStart()
