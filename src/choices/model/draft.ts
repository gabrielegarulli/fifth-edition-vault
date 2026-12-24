// The Character Builder's draft: its pure `with…` operations and the public
// barrel re-exporting its shape, gating, and persistence (`./draft/*`).

import {
  withClassAdded,
  withClassLevel,
  withClassRemoved,
  withClassSelected,
} from '@vault/derive/builderDraft.js'
import { STANDARD_ARRAY } from '@vault/derive/dnd5e.js'
import { isSpeciesFeatKey, withTraitChoice } from '@vault/derive/speciesChoices.js'

import { baseClassName, type ClassFence, type SpeciesRow } from '../../compendium'
import { defaultEquipmentChoices, type EquipmentOption } from './choices'
import {
  ABILITY_KEYS,
  blankDraft,
  classData,
  type AbilityKey,
  type AbilityMethod,
  type BuilderDraft,
  type ClassSource,
  type DraftRace,
} from './draft/types'

/**
 * The Character Builder's pure half (MYDND-24; the choices are `./choices.ts`,
 * MYDND-29).
 *
 * The rules are `@vault/derive/builderDraft.js` — the web builder's own draft
 * functions, moved into the shared library by VAULT-241 so this file does not
 * re-derive any of them. What lives here is only what the plugin has and the web
 * app does not:
 *
 * - **Notes, not rows** (`./draft/types.ts`).
 * - **Gating per step** (`./draft/gating.ts`).
 * - **Edit mode's merge** (`./draft/persist.ts`).
 *
 * Nothing here imports `obsidian` or React, so it runs in the `logic` project.
 */

export {
  ABILITY_KEYS,
  MANUAL_MAX,
  MANUAL_MIN,
  STEPS,
  blankDraft,
  classData,
  pickableSpecies,
  raceData,
  sizeCodes,
  totalLevelOf,
  visibleSteps,
  type AbilityKey,
  type AbilityMethod,
  type BuilderDraft,
  type ClassSource,
  type DraftClass,
  type DraftRace,
  type SpellPick,
  type Step,
  type StepKey,
} from './draft/types'
export {
  kitComplete,
  saveErrors,
  stepProblems,
  type BuilderProblem,
  type StepContext,
} from './draft/gating'
export { draftFromJson, invocationFeats, languagePicksToJson, toVaultJson } from './draft/persist'

// --- Draft operations ---------------------------------------------------------

/**
 * Picking a species. Every per-species answer is cleared with it, as the web
 * builder does: a Drow's spellcasting ability means nothing to a Dwarf, and a
 * stale one would be invisible but still stored.
 *
 * That includes the feat the species granted (MYDND-244), which lives in
 * `featureChoices` rather than on `race`: a Human's Alert left behind on a Dwarf
 * would still be baked.
 */
export function withSpecies(draft: BuilderDraft, row: SpeciesRow | null): BuilderDraft {
  const featureChoices = Object.fromEntries(Object.entries(draft.featureChoices).filter(([key]) => !isSpeciesFeatKey(key)))
  return {
    ...draft,
    featureChoices,
    race: row
      ? {
          id: row.id,
          name: row.name,
          source: row.source,
          subrace: null,
          size: null,
          spellcastingAbility: null,
          cantrip: null,
          version: null,
          proficiencies: null,
          traitChoices: null,
          versionCantrip: null,
        }
      : null,
  }
}

/**
 * One slot of a species trait choice answered, or cleared with `null`
 * (MYDND-259). A slot is kept in place rather than compacted, so "Adaptation
 * 2" stays the second pick when the first is cleared.
 */
export function withSpeciesTraitChoice(
  draft: BuilderDraft,
  raceDataArg: Parameters<typeof withTraitChoice>[0],
  key: string,
  slot: number,
  name: string | null,
): BuilderDraft {
  if (!draft.race) return draft
  const next = withTraitChoice(raceDataArg, { ...draft.race }, key, slot, name)
  return { ...draft, race: next }
}

export function withRaceChoice(draft: BuilderDraft, patch: Partial<DraftRace>): BuilderDraft {
  return draft.race ? { ...draft, race: { ...draft.race, ...patch } } : draft
}

/**
 * A species proficiency choice answered (MYDND-243): the picks for one key,
 * compacted as `SlotSelects` hands them over. An empty list removes the key.
 */
export function withSpeciesProficiencyPicks(draft: BuilderDraft, key: string, picks: readonly string[]): BuilderDraft {
  if (!draft.race) return draft
  const rest = Object.fromEntries(Object.entries(draft.race.proficiencies ?? {}).filter(([k]) => k !== key))
  return withRaceChoice(draft, { proficiencies: picks.length > 0 ? { ...rest, [key]: [...picks] } : rest })
}

/**
 * The level a class's subclass arrives at — **read from its own fence**, not
 * assumed to be 3.
 *
 * `builderDraft.withClassLevel` hard-codes 3, which is the 2024 rule for every
 * class. The vault also holds 2014 classes, where a Cleric's Divine Domain and a
 * Sorcerer's Origin come at 1 and a Wizard's Tradition at 2. The fence names the
 * feature after `data.subclassTitle` ("Divine Domain", "Fighter Subclass"), so
 * its level is the answer; a fence naming none falls back to 3.
 *
 * **The title is not always the choice.** Twelve homebrew classes (measured
 * 2026-10-08) carry `subclassTitle: Subclass Feature` — the name of the *later*
 * subclass features, at 6 — while their pick is "Alchemist Subclass" at 3.
 * Matching the title alone put the subclass three levels late for all twelve.
 * Two defences, each sufficient for those twelve on its own (the negative
 * control had to remove both to fail):
 *
 * - `<Class> Subclass`, the 2024 books' own name for the choice, is tried
 *   alongside the title, and the **earliest** match wins;
 * - a title ending in "feature" is not trusted at all, so a class shaped like
 *   those twelve but *without* a `<Class> Subclass` entry falls back to 3
 *   rather than landing on 6.
 */
export function subclassLevel(fence: ClassFence | null): number {
  const norm = (s: unknown) => String(s ?? '').trim().toLowerCase()
  const names = new Set<string>()
  const title = norm(fence?.data?.subclassTitle)
  if (title && !/\bfeatures?$/.test(title)) names.add(title)
  if (fence?.name) names.add(`${norm(baseClassName(fence.name))} subclass`)

  const levels = (fence?.features ?? [])
    .filter(f => names.has(norm(f?.name)) && typeof f?.level === 'number')
    .map(f => f.level)
  return levels.length > 0 ? Math.min(...levels) : 3
}

/**
 * Every `featureChoices` answer a class or subclass owns, dropped.
 *
 * A choice is keyed `<owner slug>:<level>:<feature>` (`bake.featureId`), so the
 * owner is its prefix. Swapping a subclass or removing a class would otherwise
 * leave its answers in the json — invisible in the builder, and still baked if
 * the same owner came back.
 */
function withoutChoicesOf(choices: Record<string, unknown>, ownerId: string | null | undefined) {
  if (!ownerId) return choices
  return Object.fromEntries(Object.entries(choices).filter(([key]) => !key.startsWith(`${ownerId}:`)))
}

/**
 * The spells picked for a class, dropped with it (MYDND-401): left behind, they
 * would count as the remaining caster's. A pick naming no class stays.
 */
function withoutSpellsOf(spells: BuilderDraft['spells'], classId: string | null | undefined): BuilderDraft['spells'] {
  const gone = (s: { class?: string }): boolean => !!classId && s.class === classId
  if (![...spells.cantrips, ...spells.known].some(gone)) return spells
  const known = spells.known.filter(s => !gone(s))
  const dropped = new Set(spells.known.filter(gone).map(s => s.id))
  return {
    ...spells,
    cantrips: spells.cantrips.filter(s => !gone(s)),
    known,
    ...(spells.prepared
      ? { prepared: spells.prepared.filter(id => !dropped.has(id) || known.some(s => s.id === id)) }
      : {}),
  }
}

/**
 * Picking a class at `index`. Resets what the class decides — see
 * `withClassSelected`: at index 0 that is every class-decided answer (the first
 * class sets saves, skills and the kit); beyond it, only that class's own.
 */
export function withClass(draft: BuilderDraft, source: ClassSource | null, index = 0): BuilderDraft {
  const before = draft.classes[index]
  const level = before?.level ?? 1
  const featureChoices = withoutChoicesOf(withoutChoicesOf(draft.featureChoices, before?.id), before?.subclass?.id)
  const spells = before?.id === source?.row.id ? draft.spells : withoutSpellsOf(draft.spells, before?.id)
  const cleared = { ...draft, featureChoices, spells }
  if (!source) {
    const blank = blankDraft().classes[0]
    return { ...cleared, classes: draft.classes.map((c, i) => (i === index ? { ...blank, level } : c)) }
  }
  let next = withClassSelected(cleared, classData(source), index)
  // The kit is the first class's, so a new first class offers a different one.
  // `granted` is kept: it records what an earlier save already handed over.
  if (index === 0) next = { ...next, equipment: { ...draft.equipment, option: null, choices: {} } }
  return withLevel(next, level, source.fence, index)
}

/**
 * Setting a class's level, keeping the subclass when the level still allows it.
 *
 * `withClassLevel` drops the subclass below 3; that is wrong for a 2014 Cleric
 * at level 1, so the pick is restored whenever this class's own subclass level
 * says it is still legal — and cleared whenever it says it is not.
 */
export function withLevel(draft: BuilderDraft, level: number, fence: ClassFence | null, index = 0): BuilderDraft {
  const before = draft.classes[index]
  const next = withClassLevel(draft, Math.floor(level) || 1, index)
  const cls = next.classes[index]
  if (!cls) return next
  const subclass = cls.level >= subclassLevel(fence) ? (before?.subclass ?? null) : null
  const classes = next.classes.map((c, i) => (i === index ? { ...cls, subclass } : c))
  const featureChoices = subclass ? next.featureChoices : withoutChoicesOf(next.featureChoices, before?.subclass?.id)
  return { ...next, classes, featureChoices }
}

export function withSubclass(
  draft: BuilderDraft,
  sub: { id: string; name: string } | null,
  index = 0,
): BuilderDraft {
  const before = draft.classes[index]
  if (!before) return draft
  const picked = sub ? { id: sub.id, name: sub.name } : null
  const classes = draft.classes.map((c, i) => (i === index ? { ...c, subclass: picked } : c))
  const featureChoices =
    before.subclass?.id === sub?.id ? draft.featureChoices : withoutChoicesOf(draft.featureChoices, before.subclass?.id)
  return { ...draft, classes, featureChoices }
}

export function withFlexibleAbility(draft: BuilderDraft, ability: string | null, index = 0): BuilderDraft {
  if (!draft.classes[index]) return draft
  const classes = draft.classes.map((c, i) => (i === index ? { ...c, spellcastingAbility: ability || null } : c))
  return { ...draft, classes }
}

/** A blank class row appended — multiclassing. The caller then picks it with `withClass`. */
export const withExtraClass: (draft: BuilderDraft) => BuilderDraft = withClassAdded

// The `with…` operations the steps call straight from derive. Each is generic
// over the draft it is given, so a `BuilderDraft` comes back as one.
export {
  withBackgroundBonus,
  withBackgroundBonusMode,
  withFamiliarChoiceCleared,
  withFamiliarImprovements,
  withFamiliarUpserted,
  withFeatureChoice,
} from '@vault/derive/builderDraft.js'

/** Removing a class beyond the first, and every answer it or its subclass owned. */
export function withoutClass(draft: BuilderDraft, index: number): BuilderDraft {
  const gone = draft.classes[index]
  const next = withClassRemoved(draft, index)
  if (next === draft || !gone) return next
  const featureChoices = withoutChoicesOf(withoutChoicesOf(next.featureChoices, gone.id), gone.subclass?.id)
  return { ...next, featureChoices, spells: withoutSpellsOf(next.spells, gone.id) }
}

/**
 * Switching the ability method resets the scores to that method's start.
 *
 * Point buy starts at all 8s (0 of 27 spent); the standard array starts
 * *unassigned* (0), so "assign each value once" has something to check; manual
 * keeps whatever was there, because typing over numbers is its whole point.
 */
export function withAbilityMethod(draft: BuilderDraft, method: AbilityMethod): BuilderDraft {
  if (method === draft.abilityMethod) return draft
  const fill = (n: number) => Object.fromEntries(ABILITY_KEYS.map(k => [k, n])) as Record<AbilityKey, number>
  const abilityScores =
    method === 'pointbuy' ? fill(8) : method === 'standard' ? fill(0) : { ...draft.abilityScores }
  return { ...draft, abilityMethod: method, abilityScores }
}

export function withScore(draft: BuilderDraft, key: AbilityKey, score: number): BuilderDraft {
  return { ...draft, abilityScores: { ...draft.abilityScores, [key]: score } }
}

/**
 * The standard array's values a given ability may still take: its own, plus
 * any not yet assigned elsewhere. Each value is used exactly once.
 */
export function standardOptions(draft: BuilderDraft, key: AbilityKey): number[] {
  const taken = ABILITY_KEYS.filter(k => k !== key).map(k => draft.abilityScores[k])
  const pool = [...(STANDARD_ARRAY)]
  for (const t of taken) {
    const i = pool.indexOf(t)
    if (i >= 0) pool.splice(i, 1)
  }
  return pool
}

/**
 * Picking or clearing the background's starting-equipment option (MYDND-174).
 *
 * When an option is chosen, any open category choice in it (Artisan's Tools,
 * Musical Instrument, Gaming Set) is pre-filled from `draft.backgroundTools` if
 * a chosen tool matches the category; when cleared, the background kit keys are
 * omitted so `equipment` stays `{ option, choices, granted }`.
 */
export function withBackgroundEquipmentOption(
  draft: BuilderDraft,
  key: string | null,
  option: EquipmentOption | null = null,
): BuilderDraft {
  const { backgroundOption: prev, backgroundChoices: prevChoices, ...rest } = draft.equipment
  if (key === null) return { ...draft, equipment: rest }
  const backgroundChoices =
    key === prev ? (prevChoices ?? {}) : defaultEquipmentChoices(option, draft.backgroundTools)
  return {
    ...draft,
    equipment: {
      ...rest,
      backgroundOption: key,
      backgroundChoices,
    },
  }
}

/**
 * Keeps the background kit's tool lines in step with the Background step's tool
 * picks (MYDND-275). The Soldier's kit holds a "Gaming Set (same as above)": once
 * Option A was picked, changing the gaming set on the Background step left the
 * kit's pre-filled line on the old set, or blank.
 *
 * Only a line that still holds what the old picks pre-filled (or nothing) is
 * moved; one the player changed on the Equipment step by hand is theirs.
 */
export function withBackgroundToolsSynced(
  before: BuilderDraft,
  after: BuilderDraft,
  option: EquipmentOption | null,
): BuilderDraft {
  const current = after.equipment.backgroundChoices
  if (!option || after.equipment.backgroundOption !== option.key || !current) return after
  const was = defaultEquipmentChoices(option, before.backgroundTools)
  const now = defaultEquipmentChoices(option, after.backgroundTools)
  const backgroundChoices = { ...current }
  option.entries.forEach((entry, i) => {
    if (entry.kind !== 'choice') return
    const key = String(i)
    const held = backgroundChoices[key]
    if (held && held.id !== was[key]?.id) return
    if (now[key]) backgroundChoices[key] = now[key]
    else delete backgroundChoices[key]
  })
  return { ...after, equipment: { ...after.equipment, backgroundChoices } }
}
