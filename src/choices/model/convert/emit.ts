// Turning a reviewed D&D Beyond `ConversionPlan` into `VaultCharacterJson` and
// `vault-inventory` rows via the builder's `toVaultJson`.

import { fixedProficiencies } from '@vault/derive/speciesChoices.js'

import type { LineageFence, SubclassFence } from '../../../compendium'
import type { InventoryItem, VaultCharacterJson } from '../../../characterModel'
import { blankDraft, raceData, toVaultJson, type BuilderDraft, type ClassSource } from '../draft'
import { classLanguageGrants } from '../choices/languageGrants'
import { ddbLanguageAnswers, withDdbLanguages } from '../ddbLanguages'
import { speciesAnswersFromDdb } from './speciesHints'
import { planHoles, type ConversionPlan, type HoleKind } from './types'

/** The `featureChoices` key holding the skills that are not the class's pick. */
export const DDB_SKILLS_KEY = 'ddb:skills'

/** What the review page has loaded for the plan's picks: each class's fence, the species' fence. */
export interface PlanSources {
  /** One per `plan.classes` entry with a match, in order. */
  classSources: ReadonlyArray<ClassSource | null>
  /** Each class's matched subclass fence, in the same order; an Eldritch Knight's ability is on it (MYDND-182). */
  subclassFences?: ReadonlyArray<SubclassFence | null>
  speciesFence: LineageFence | null
}

const asRef = <R extends { id: string; name: string; source: string | null }>(row: R | null) =>
  row ? { id: row.id, name: row.name, source: row.source ?? null } : null

/**
 * A matched spell as the picks it becomes: one per class D&D Beyond lists it
 * under, or one naming no class, which is worked out on read (MYDND-401).
 */
function spellPicks(spell: ConversionPlan['spells'][number], classes: ConversionPlan['classes']) {
  const ref = asRef(spell.chosen)
  if (!ref) return []
  const ids = (spell.classRows ?? []).map(i => classes[i]?.chosen?.id).filter((id): id is string => !!id)
  return ids.length > 0 ? [...new Set(ids)].map(id => ({ ...ref, class: id })) : [ref]
}

const slugKey = (s: unknown): string => String(s ?? '').toLowerCase().replace(/[\s-]+/g, '_')

/**
 * The record a conversion leaves in the json. `finalizedBonusSources` is
 * stamped by the caller after the first bake — see `characterModel/model/vaultCharacter/finals.ts`.
 */
export interface DdbImportRecord {
  ddbId: string
  convertedAt: string
  /** D&D Beyond's hit points, kept because the Vault re-derives the maximum. */
  ddbHp: { current: number; max: number }
  ddbBonusHp: number
  unmatched: Array<{ kind: HoleKind; name: string }>
  ignoredFeats: string[]
  finalizedBonusSources?: Array<string | null>
}

/**
 * The converted character's choices.
 *
 * Built as a builder draft and handed to `toVaultJson`, so the json has exactly
 * the keys the builder writes and re-opens. D&D Beyond's scores are **finals**:
 * `abilityMethod: 'manual'` with no background bonuses, and `ddbImport` is what
 * tells every later bake so (`scoresAreFinal`).
 */
export function planToVaultJson(plan: ConversionPlan, sources: PlanSources, now: Date = new Date()): VaultCharacterJson {
  const featureChoices: Record<string, unknown> = {}

  // A feat is a `featureChoices` entry too, under the key a feat added from the
  // sheet uses (MYDND-58): `finalVaultJson` rebuilds `feats` from those entries,
  // so a feat listed only in `feats` would vanish at the next builder save.
  for (const f of plan.feats) {
    if (!f.chosen) continue
    featureChoices[`feat_${f.chosen.id}`] = {
      type: 'feat',
      featId: f.chosen.id,
      featName: f.chosen.name,
      featSource: f.chosen.source ?? null,
    }
  }
  if (plan.skillExpertise.length > 0) {
    featureChoices['ddb:expertise'] = { type: 'expertise', skills: [...plan.skillExpertise] }
  }

  // The species' answers first (MYDND-250): a skill that answers its Keen
  // Senses is the species' now, and the bake grants it from there, so it
  // leaves the pool below. Left in it, the skill is held twice over, under
  // two sources, and could even be taken as the class's pick.
  const speciesRaceData = plan.race.chosen ? raceData(plan.race.chosen, sources.speciesFence) : null
  const species = speciesAnswersFromDdb(speciesRaceData, plan.speciesHints)
  const speciesSkills = new Set(Object.values(species.proficiencies ?? {}).flat())
  const pool = plan.skillProficiencies.filter(s => !speciesSkills.has(s))

  // The class's own pick is the D&D Beyond skills it offers, up to its count;
  // the rest — background, feats — go in a bare array, which
  // `finalVaultJson` folds into `skillProficiencies` on this save and every
  // later one. Left in `skillProficiencies`, they are cut to the class's count.
  const firstFence = sources.classSources[0]?.fence ?? null
  const choice = firstFence?.data?.skillChoices as { count?: unknown; options?: unknown } | undefined
  const count = Number(choice?.count)
  const offered = new Set((Array.isArray(choice?.options) ? choice.options : []).map(slugKey))
  const classPicks =
    Number.isFinite(count) && count > 0
      ? pool.filter(s => offered.has(slugKey(s))).slice(0, count)
      : []
  const rest = pool.filter(s => !classPicks.includes(s))
  if (rest.length > 0) featureChoices[DDB_SKILLS_KEY] = rest

  const matched = plan.classes.filter(c => c.chosen)
  const draft: BuilderDraft = {
    ...blankDraft(),
    name: plan.name,
    avatarUrl: plan.avatarUrl ?? '',
    race: plan.race.chosen
      ? {
          ...asRef(plan.race.chosen)!,
          // Each carried over where the payload names one answer (MYDND-242,
          // MYDND-250), asked by the Species step otherwise. The High Elf's
          // cantrip is not: unset, it keeps Prestidigitation.
          subrace: species.subrace,
          size: species.size,
          spellcastingAbility: species.spellcastingAbility,
          cantrip: null,
          version: species.version,
          ...(species.proficiencies ? { proficiencies: species.proficiencies } : {}),
        }
      : null,
    classes: matched.map(c => ({
      ...asRef(c.chosen)!,
      level: c.level,
      subclass: c.subclass?.chosen ? { id: c.subclass.chosen.id, name: c.subclass.chosen.name } : null,
      spellcastingAbility: null,
    })),
    background: asRef(plan.background?.chosen ?? null),
    abilityMethod: 'manual',
    abilityScores: { ...plan.abilityScores },
    abilityAdjustments: [...(plan.abilityAdjustments ?? [])],
    abilityOverrides: { ...(plan.abilityOverrides ?? {}) },
    hpMaxOverride: plan.hpMaxOverride ?? null,
    backgroundBonuses: { primary: null, secondary: null },
    saveProficiencies: [...plan.saveProficiencies],
    skillProficiencies: classPicks,
    featureChoices,
    spells: {
      cantrips: plan.spells.filter(s => s.chosen?.level === 0).flatMap(s => spellPicks(s, plan.classes)),
      known: plan.spells.filter(s => s.chosen && s.chosen.level > 0).flatMap(s => spellPicks(s, plan.classes)),
    },
    // Granted already: what the character carries comes across from D&D
    // Beyond, and the builder must never hand it a starting kit on top.
    equipment: { option: null, choices: {}, granted: true },
  }

  // D&D Beyond's languages as the builder's answers (MYDND-332): the
  // background's two, then each class grant's picks, less what the bake
  // grants by itself (`ddbLanguages.ts`).
  const languageDraft = withDdbLanguages(
    draft,
    ddbLanguageAnswers(
      plan.ddbSheet.proficiencies?.languages ?? [],
      speciesRaceData ? fixedProficiencies(speciesRaceData, { subrace: species.subrace, version: species.version }, 'language') : [],
      classLanguageGrants(
        draft,
        draft.classes.map((c, index) => ({
          index,
          source: sources.classSources[index] ?? null,
          subclassId: c.subclass?.id ?? null,
          subclassFence: sources.subclassFences?.[index] ?? null,
        })),
      ),
    ),
  )

  const json = toVaultJson(languageDraft, {
    classSources: sources.classSources,
    subclassFences: sources.subclassFences,
    race: speciesRaceData,
    background: plan.background?.chosen ?? null,
  })

  const ddbImport: DdbImportRecord = {
    ddbId: plan.ddbId,
    convertedAt: now.toISOString(),
    ddbHp: { current: plan.ddbSheet.hp.current, max: plan.ddbSheet.hp.max },
    ddbBonusHp: plan.ddbBonusHp,
    unmatched: planHoles(plan).map(({ kind, name }) => ({ kind, name })),
    ignoredFeats: [...plan.ignoredFeats],
  }
  // Spell levels ride on the stored pick (MYDND-36): the projection reads no
  // catalog, and without it every spell is filed under level 1.
  const withLevels = (list: unknown): unknown =>
    Array.isArray(list)
      ? list.map((s: unknown) => {
          const row = plan.spells.find(p => p.chosen?.id === (s as { id?: string })?.id)?.chosen
          return row ? { ...(s as object), level: row.level } : s
        })
      : list
  const spells = json.spells as { cantrips?: unknown; known?: unknown } | undefined
  return {
    ...json,
    spells: { ...spells, cantrips: withLevels(spells?.cantrips), known: withLevels(spells?.known) },
    ddbImport,
  }
}

/**
 * D&D Beyond's items as inventory rows: a catalog note where one matched, a
 * name where none did.
 *
 * **Carried, never worn.** Equipping here goes through the loadout's slot,
 * two-hander and bearing checks (`equipBlockedReason`), and attunement through
 * its limit; a conversion that set `equipped` itself would put a character in
 * a loadout those checks would refuse. The review lists what was worn on D&D
 * Beyond, so the player equips it from the inventory.
 */
export function planInventoryRows(plan: ConversionPlan, newId: () => string): InventoryItem[] {
  return plan.items.map(i => ({
    id: newId(),
    quantity: i.quantity,
    ...(i.magicItem ? { magic_item_id: i.magicItem.id } : i.item ? { content_item_id: i.item.id } : { name: i.ddbName }),
    equipped: false,
    attuned: false,
  }))
}
