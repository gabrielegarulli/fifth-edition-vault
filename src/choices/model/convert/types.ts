// D&D Beyond conversion plan types, catalog name matching, and unresolved hole checks.

import type {
  BackgroundRow,
  ClassRow,
  FeatRow,
  ItemRow,
  MagicItemRow,
  SpeciesRow,
  SpellRow,
  SubclassRow,
} from '../../../compendium'
import type { AbilityAdjustment, AbilityOverrides, InventoryCurrency, Sheet } from '../../../characterModel'
import type { SpeciesHints } from './speciesHints'

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type ConvertAbilityKey = (typeof ABILITIES)[number]

// --- Matching -----------------------------------------------------------------

export type MatchHow = 'exact' | 'suffix' | 'alias'

export interface Match<R> {
  ddbName: string | null
  chosen: R | null
  how: MatchHow | null
}

interface Nameable {
  name: string
  aliases?: string[]
}

export const matchKey = (name: unknown): string =>
  String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

// D&D Beyond appends the book to a name it holds more than one printing of —
// `Phantom (TCoE)`, `Magic Initiate (Wizard)`. Trimming it is a second, weaker
// attempt, and the match says which attempt worked so the review can mark a
// suffix match as the guess it is: `Twilight Domain (TCoE)` lands on the 5.5e note.
const trimmedKey = (name: unknown): string => matchKey(String(name ?? '').replace(/\s*\([^)]*\)\s*$/, ''))

/** Exact name, then the name with its `(Book)` trimmed, then any alias under either. */
export function matchByName<R extends Nameable>(ddbName: string | null | undefined, rows: readonly R[]): Match<R> {
  const base: Match<R> = { ddbName: ddbName ?? null, chosen: null, how: null }
  if (!ddbName) return base
  const wanted = matchKey(ddbName)
  const trimmed = trimmedKey(ddbName)

  const exact = rows.find(r => matchKey(r.name) === wanted)
  if (exact) return { ...base, chosen: exact, how: 'exact' }
  // A trim that changes nothing is not a second attempt, and would report an
  // exact miss as a suffix match.
  const suffix = trimmed !== wanted ? rows.find(r => matchKey(r.name) === trimmed) : undefined
  if (suffix) return { ...base, chosen: suffix, how: 'suffix' }
  const alias = rows.find(r => (r.aliases ?? []).some(a => matchKey(a) === wanted || matchKey(a) === trimmed))
  return alias ? { ...base, chosen: alias, how: 'alias' } : base
}

// --- The plan -----------------------------------------------------------------

export interface ConversionCatalog {
  classes: readonly ClassRow[]
  subclasses: readonly SubclassRow[]
  species: readonly SpeciesRow[]
  backgrounds: readonly BackgroundRow[]
  feats: readonly FeatRow[]
  spells: readonly SpellRow[]
  items: readonly ItemRow[]
  magicItems: readonly MagicItemRow[]
}

export interface ClassPlan extends Match<ClassRow> {
  level: number
  /** Searched only among the matched class's subclasses; `null` when D&D Beyond names none. */
  subclass: Match<SubclassRow> | null
}

export interface ItemPlan {
  ddbName: string
  quantity: number
  equipped: boolean
  attuned: boolean
  magic: boolean
  /** The catalog note it becomes, or neither — then it is a row with just a name. */
  item: ItemRow | null
  magicItem: MagicItemRow | null
}

export interface ConversionPlan {
  ddbId: string
  name: string
  avatarUrl: string | null
  race: Match<SpeciesRow>
  classes: ClassPlan[]
  background: Match<BackgroundRow> | null
  /** D&D Beyond's finals, less what worn items add — see the module comment. */
  abilityScores: Record<ConvertAbilityKey, number>
  /** Abilities a worn item raises on D&D Beyond: `[ability, with, without]`. */
  itemRaisedScores: Array<{ ability: ConvertAbilityKey; withItems: number; without: number }>
  /**
   * D&D Beyond's "Other modifier" per score (`bonusStats`), as the builder's
   * modifier lines (MYDND-216). Out of `abilityScores`, so it is not counted twice.
   */
  abilityAdjustments: AbilityAdjustment[]
  /** D&D Beyond's "Override score" (`overrideStats`), as the builder's overrides. */
  abilityOverrides: AbilityOverrides
  /**
   * D&D Beyond's hand-set maximum hit points (`overrideHitPoints`), as the
   * builder's Max HP override (MYDND-389), or null when it has none.
   */
  hpMaxOverride?: number | null
  saveProficiencies: ConvertAbilityKey[]
  /** Vault skill slugs (`sleight_of_hand`). */
  skillProficiencies: string[]
  skillExpertise: string[]
  feats: Match<FeatRow>[]
  ignoredFeats: string[]
  /**
   * `classRows`: which of `classes` D&D Beyond lists it under (MYDND-401), by
   * index, so a class corrected in the review carries its spells; absent when
   * it does not say.
   */
  spells: Array<Match<SpellRow> & { ddbLevel: number; classRows?: number[] }>
  items: ItemPlan[]
  currency: InventoryCurrency
  /** The sheet as imported, for the review's before/after and the vitals seed. */
  ddbSheet: Sheet
  ddbBonusHp: number
  xp: number | null
  /**
   * What the payload says about the species' choices (MYDND-242): the answers
   * to its racial-trait choices, its trait and action names, its resistances.
   * Matched against the species note's `versions` once its fence is read, so a
   * Red Dragonborn converts as Red. Optional: a plan built before it has none.
   */
  speciesHints?: SpeciesHints
}

// --- Holes --------------------------------------------------------------------

export type HoleKind = 'species' | 'class' | 'subclass' | 'background' | 'feat' | 'spell'

export interface Hole {
  kind: HoleKind
  name: string
  /** A character with no class or no species cannot be derived at all. */
  blocking: boolean
}

/**
 * Everything the plan could not resolve. A class or species hole blocks the
 * conversion — `vaultHp` needs a hit die and `vaultSpeed` a species speed. The
 * rest converts with a gap the builder can fill afterwards.
 */
export function planHoles(plan: ConversionPlan): Hole[] {
  const holes: Hole[] = []
  if (!plan.race.chosen) holes.push({ kind: 'species', name: plan.race.ddbName ?? '(none)', blocking: true })
  for (const c of plan.classes) {
    if (!c.chosen) holes.push({ kind: 'class', name: c.ddbName ?? '(none)', blocking: true })
    if (c.subclass?.ddbName && !c.subclass.chosen) {
      holes.push({ kind: 'subclass', name: c.subclass.ddbName, blocking: false })
    }
  }
  if (plan.background?.ddbName && !plan.background.chosen) {
    holes.push({ kind: 'background', name: plan.background.ddbName, blocking: false })
  }
  for (const f of plan.feats) if (!f.chosen) holes.push({ kind: 'feat', name: f.ddbName ?? '', blocking: false })
  for (const s of plan.spells) if (!s.chosen) holes.push({ kind: 'spell', name: s.ddbName ?? '', blocking: false })
  return holes
}

export function planIsConvertible(plan: ConversionPlan): boolean {
  return plan.classes.length > 0 && !planHoles(plan).some(h => h.blocking)
}
