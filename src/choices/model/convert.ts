// Converting a D&D Beyond import into a Vault character: proposing the
// conversion plan (`buildConversionPlan`) and re-exporting matching, species
// hints, hole checks, and emission (`./convert/*`).

import { VAULT_SKILLS } from '@vault/derive/vaultDerive.js'

import type { InventoryCurrency, DdbPayload, Sheet } from '../../characterModel'
import { buildSheet, readHpMaxOverride, type AbilityAdjustment, type AbilityOverrides } from '../../characterModel'
import { speciesHints } from './convert/speciesHints'
import {
  ABILITIES,
  matchByName,
  matchKey,
  type ClassPlan,
  type ConversionCatalog,
  type ConversionPlan,
  type ConvertAbilityKey as AbilityKey,
  type ItemPlan,
} from './convert/types'

/**
 * A D&D Beyond payload, turned into a Vault character (MYDND-105).
 *
 * The plugin's port of `the-vault`'s `apps/vault/src/lib/ddbToVault.js`
 * (VAULT-46). Vault characters are canonical and the import is the bridge; this
 * is the crossing. Pure, like the original: catalog rows come in as arguments
 * and nothing here reads a note, so the review page can re-run it after every
 * pick the GM corrects.
 *
 * **Nothing here decides anything on its own.** Every catalog match is a
 * *proposal* carried next to the D&D Beyond name it came from, and the review
 * page shows all of them before a byte is written. The web app's measurement is
 * the reason: 7 of 21 live characters resolved fully. This vault's, 2026-10-22:
 * 29 of the 42 in the Disposable Heroes campaign.
 *
 * ## Where it differs from the web app, on purpose
 *
 * - **Numbers come from `buildSheet`**, the plugin's own D&D Beyond reader, not
 *   from `ddbDerive`'s. It is what the imported sheet already showed, and it
 *   filters item modifiers to what is worn and attuned (MYDND-53); the web
 *   reader does not.
 * - **Ability scores are the finals without the items' modifiers.** The items
 *   move into the vault's inventory, where the loadout applies them again on
 *   read. The finals *with* items are kept for the review to show the difference.
 *   A Manual's or Tome's bonus is the exception: it is permanent, so it stays.
 * - **Aliases match too.** The exporter writes a note's other spellings as
 *   `aliases`, and five of this vault's D&D Beyond subclasses are spelled only
 *   that way (`Circle of the Stars` → `Circle of Stars`).
 * - **The json goes through the builder's own `toVaultJson`**, not
 *   `finalVaultJson` direct, so a converted character has exactly the keys a
 *   built one does. The skills that do not fit the class's pick are kept as a
 *   `featureChoices` array, which `finalVaultJson` folds back in on every save
 *   — `finalVaultJson` alone cuts them to the class's count.
 * - **The payload is not parked in the json.** The web app keeps it on the row
 *   so its Items tab can read it; here the items move into ` ```vault-inventory `
 *   and the note would only carry a large copy of what is already in it.
 */

export {
  matchByName,
  planHoles,
  planIsConvertible,
  type ClassPlan,
  type ConversionCatalog,
  type ConversionPlan,
  type Hole,
  type HoleKind,
  type ItemPlan,
  type Match,
  type MatchHow,
} from './convert/types'
export {
  speciesAnswersFromDdb,
  speciesHints,
  versionFromDdb,
  type DdbSpeciesAnswers,
  type SpeciesHints,
} from './convert/speciesHints'
export {
  DDB_SKILLS_KEY,
  planInventoryRows,
  planToVaultJson,
  type DdbImportRecord,
  type PlanSources,
} from './convert/emit'

// D&D Beyond's `feats` array is not a list of feats: the web app measured 27
// `Weapon Mastery` class-feature entries (four spellings) and 20 background
// ability bonuses recorded as pseudo-feats in 165. Dropped rather than reported
// as holes, because "no feat called Weapon Mastery" is noise, not a question.
const NOT_A_FEAT = [/weapon mastery/i, /ability score improvements?$/i]
const isNotAFeat = (name: string): boolean => NOT_A_FEAT.some(re => re.test(name))

const skillSlugByName = new Map(
  VAULT_SKILLS.map(s => [s.name.toLowerCase(), s.slug]),
)

/**
 * A book whose reading raises a score for good: Manual of Bodily Health, Tome of
 * Clear Thought and the rest. D&D Beyond keeps it in the inventory, equipped,
 * with the increase as an item modifier.
 */
const PERMANENT_BOOST = /^(manual|tome) of /i

/**
 * The payload with the item modifiers removed — the scores a character has on
 * its own, which the loadout adds a worn item to again.
 *
 * **Except a Manual's or a Tome's score bonus** (MYDND-112). Its increase is
 * permanent, and no loadout re-applies a book once it is read: stripped, Shade's
 * Manual of Bodily Health cost him 2 CON and 15 hit points for good. It stays in
 * the score, and the book comes across as a carried item like any other.
 */
function withoutItemModifiers(payload: DdbPayload): DdbPayload {
  const mods = payload?.modifiers
  if (!mods || typeof mods !== 'object') return payload
  const books = new Set(
    (payload?.inventory ?? [])
      .filter(i => PERMANENT_BOOST.test(i?.definition?.name ?? ''))
      .map(i => i?.definition?.id)
      .filter((id): id is number => typeof id === 'number'),
  )
  const kept = (mods.item ?? []).filter(
    m => !!m && typeof m.componentId === 'number' && books.has(m.componentId) && /-score$/.test(m.subType ?? ''),
  )
  return { ...payload, modifiers: { ...mods, item: kept } }
}

/** D&D Beyond's stat ids, 1 to 6, in the order of `ABILITIES`. */
const statAbility = (id: unknown): AbilityKey | null =>
  typeof id === 'number' && id >= 1 && id <= 6 ? ABILITIES[id - 1] : null

/**
 * The payload without its per-score "Other modifier" and "Override score"
 * (MYDND-216), so the base the conversion keeps is the score before them: they
 * come across as the builder's own modifier lines and overrides instead, which
 * the bake and derive add back.
 */
function withoutStatEdits(payload: DdbPayload): DdbPayload {
  return { ...payload, bonusStats: [], overrideStats: [] }
}

/** `bonusStats` and `overrideStats` as modifier lines and overrides. */
function statEditsOf(payload: DdbPayload): { adjustments: AbilityAdjustment[]; overrides: AbilityOverrides } {
  const adjustments: AbilityAdjustment[] = []
  for (const s of payload?.bonusStats ?? []) {
    const ability = statAbility(s?.id)
    if (ability && typeof s?.value === 'number' && Number.isInteger(s.value) && s.value !== 0) {
      adjustments.push({ ability, value: s.value, reason: 'D&D Beyond: other modifier' })
    }
  }
  const overrides: AbilityOverrides = {}
  for (const s of payload?.overrideStats ?? []) {
    const ability = statAbility(s?.id)
    if (ability && typeof s?.value === 'number' && Number.isInteger(s.value) && s.value >= 1 && s.value <= 30) {
      overrides[ability] = s.value
    }
  }
  return { adjustments, overrides }
}

function scoresOf(sheet: Sheet): Record<AbilityKey, number> {
  const out = {} as Record<AbilityKey, number>
  for (const key of ABILITIES) out[key] = sheet.abilities.find(a => a.label === key.toUpperCase())?.score ?? 10
  return out
}

// Electrum is the one coin the Vault has none of, so it comes across as the
// silver it is worth. The alternative was dropping it.
function currencyOf(sheet: Sheet): InventoryCurrency {
  const c = sheet.ddb_currency
  const n = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0)
  return { pp: n(c?.pp), gp: n(c?.gp), sp: n(c?.sp) + 5 * n(c?.ep), cp: n(c?.cp) }
}

/** The payload's classes the character has levels in, in the order `ConversionPlan.classes` keeps. */
const classRowsOf = (payload: DdbPayload) =>
  (payload?.classes ?? []).filter((c): c is NonNullable<typeof c> => !!c && (c.level ?? 0) > 0)

/** The class rows whose `classSpells` bucket holds a spell, by `characterClassId` (MYDND-401). */
function spellClassRows(payload: DdbPayload, name: string): number[] {
  const wanted = name.toLowerCase()
  const ids = (payload?.classSpells ?? [])
    .filter(b => (b?.spells ?? []).some(s => s?.definition?.name?.toLowerCase() === wanted))
    .map(b => b?.characterClassId)
    .filter(id => id !== null && id !== undefined)
  return classRowsOf(payload).flatMap((c, i) => (typeof c.id === 'number' && ids.includes(c.id) ? [i] : []))
}

/**
 * Proposes a conversion. Nothing is written: the review page shows this, lets
 * the GM correct any pick, and then calls `planToVaultJson`.
 */
export function buildConversionPlan(payload: DdbPayload, ddbId: string, catalog: ConversionCatalog): ConversionPlan {
  const sheet = buildSheet(payload, ddbId)
  const ownWithStats = buildSheet(withoutItemModifiers(payload), ddbId)
  const own = buildSheet(withoutStatEdits(withoutItemModifiers(payload)), ddbId)
  const withItems = scoresOf(sheet)
  const abilityScores = scoresOf(own)
  const ownScores = scoresOf(ownWithStats)
  const { adjustments: abilityAdjustments, overrides: abilityOverrides } = statEditsOf(payload)

  // `baseName` rather than `fullName`, which carries the lineage ("Mark of
  // Passage Human"); the catalog holds the species.
  const race = matchByName(payload?.race?.baseName || payload?.race?.fullName || null, catalog.species)

  const classes: ClassPlan[] = classRowsOf(payload).map(c => {
      const matched = matchByName(c.definition?.name ?? null, catalog.classes)
      const subclassName = c.subclassDefinition?.name ?? null
      // Only the matched class's subclasses, so one Cleric domain is never
      // matched against another class's archetype of the same name.
      const options = matched.chosen
        ? catalog.subclasses.filter(s => matchKey(s.className) === matchKey(matched.chosen!.name))
        : []
      return {
        ...matched,
        level: c.level ?? 1,
        subclass: subclassName ? matchByName(subclassName, options) : null,
      }
    })

  const backgroundName = payload?.background?.definition?.name ?? null

  const featNames = (sheet.feats ?? []).filter(Boolean)
  const spellMatches = (sheet.spells ?? []).flatMap(group =>
    group.spells.map(name => {
      const classRows = spellClassRows(payload, name)
      return { ...matchByName(name, catalog.spells), ddbLevel: group.level, ...(classRows.length > 0 ? { classRows } : {}) }
    }),
  )

  const items: ItemPlan[] = (sheet.ddb_items ?? []).map(i => {
    const magicItem = i.magic ? matchByName(i.name, catalog.magicItems).chosen : null
    const item = magicItem ? null : matchByName(i.name, catalog.items).chosen
    return {
      ddbName: i.name,
      quantity: Math.max(1, Math.floor(i.quantity || 1)),
      equipped: i.equipped,
      attuned: i.attuned,
      magic: i.magic,
      item,
      magicItem,
    }
  })

  const xp = Number(payload?.currentXp)

  return {
    ddbId,
    name: sheet.name,
    avatarUrl: (payload?.decorations?.avatarUrl) ?? null,
    race,
    speciesHints: speciesHints(payload),
    classes,
    background: backgroundName ? matchByName(backgroundName, catalog.backgrounds) : null,
    abilityScores,
    itemRaisedScores: ABILITIES.filter(k => withItems[k] !== ownScores[k]).map(k => ({
      ability: k,
      withItems: withItems[k],
      without: ownScores[k],
    })),
    abilityAdjustments,
    abilityOverrides,
    // An override already includes everything (MYDND-106), so it crosses as
    // the whole maximum, as the Vault reads it (MYDND-389).
    hpMaxOverride: readHpMaxOverride(payload?.overrideHitPoints),
    saveProficiencies: sheet.saves.filter(s => s.proficient).map(s => s.label.toLowerCase() as AbilityKey),
    skillProficiencies: sheet.skills
      .filter(s => s.proficient)
      .map(s => skillSlugByName.get(s.name.toLowerCase()))
      .filter((s): s is string => !!s),
    skillExpertise: sheet.skills
      .filter(s => s.expertise)
      .map(s => skillSlugByName.get(s.name.toLowerCase()))
      .filter((s): s is string => !!s),
    feats: featNames.filter(n => !isNotAFeat(n)).map(n => matchByName(n, catalog.feats)),
    ignoredFeats: featNames.filter(isNotAFeat),
    spells: spellMatches,
    items,
    currency: currencyOf(sheet),
    ddbSheet: sheet,
    ddbBonusHp: Math.max(0, Math.floor(Number(payload?.bonusHitPoints) || 0)),
    xp: Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : null,
  }
}
