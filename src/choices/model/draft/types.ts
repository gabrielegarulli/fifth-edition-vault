// The Character Builder's draft types, step list, and note-to-row adapters
// (`classData`, `raceData`) shared across draft operations, gating, and persistence.

import { INITIAL_DRAFT } from '@vault/derive/builderDraft.js'
import { SIZE_FULL } from '@vault/derive/speciesChoices.js'

import type { ClassFence, ClassRow, LineageFence, SpeciesRow } from '../../../compendium'
import type { AbilityAdjustment, AbilityOverrides, CharacterDetails } from '../../../characterModel'
import type { EquipmentDraft } from '../choices'

export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type AbilityKey = (typeof ABILITY_KEYS)[number]

export type AbilityMethod = 'pointbuy' | 'standard' | 'manual'

export const MANUAL_MIN = 1
export const MANUAL_MAX = 20

export interface DraftClass {
  id: string | null
  name: string | null
  source: string | null
  level: number
  subclass: { id: string; name: string } | null
  spellcastingAbility: string | null
  /** The tools picked for the class's tool choices (MYDND-280), as `tools.js` slugs. */
  toolPicks?: string[]
}

export interface DraftRace {
  id: string
  name: string
  source: string | null
  subrace: string | null
  size: string | null
  spellcastingAbility: string | null
  /**
   * The cantrip held in place of the lineage's own: a High Elf's, for
   * Prestidigitation (MYDND-402). `null` keeps the lineage's.
   */
  cantrip: SpellPick | null
  /**
   * The answer to the species' `versions` question — "Red", "Fire Giant
   * Ancestry" (MYDND-242). Optional: a character saved before it has none,
   * and reads as unanswered.
   */
  version?: string | null
  /**
   * The answers to the species' `proficiencies` choices, by each choice's key —
   * `{ skill: ['perception'], tool: ['smiths-tools'] }` (MYDND-243). Optional,
   * as `version` is.
   */
  proficiencies?: Record<string, string[]> | null
  /**
   * The answers to the species' `levelChoices`, by key — `{ metamorphosis:
   * 'Adult' }` (MYDND-246). Written by level-up, never by the species step;
   * picking another species drops them with the rest.
   */
  levelChoices?: Record<string, string> | null
  /**
   * The picks of the species' `traitChoices`, by key, one option name (or
   * null) per slot — a Lotol's `{ adaptations: ['Gecko Cling', 'Shocking
   * Skin'] }` (MYDND-259). Optional, as `version` is.
   */
  traitChoices?: Record<string, Array<string | null>> | null
  /**
   * The cantrip a version asks for, as a spell pick stores one — a Red
   * Ryujin's Innate Magic, a Sorcerer cantrip (MYDND-260). Asked only of the
   * version's lineage (`versionCantripChoice`), and cleared with the version.
   */
  versionCantrip?: SpellPick | null
}

/**
 * `builderDraft`'s draft, typed. `INITIAL_DRAFT` is a literal, so TypeScript
 * infers `race: null` from it, and the shape is restated here once. The
 * library's `with…` operations are generic over the draft they are given, so
 * only `INITIAL_DRAFT` and `draftFromCharacter` are cast to it.
 */
export interface BuilderDraft {
  step: number
  name: string
  avatarUrl: string
  race: DraftRace | null
  classes: DraftClass[]
  background: { id: string; name: string; source: string | null } | null
  originFeat: { id: string; name: string; source: string | null; choices: unknown } | null
  backgroundBonuses: Record<string, string | null | undefined>
  abilityMethod: AbilityMethod
  abilityScores: Record<AbilityKey, number>
  featureChoices: Record<string, unknown>
  saveProficiencies: string[]
  skillProficiencies: string[]
  masteredWeapons: Array<{ id: string; name: string }>
  /** The two languages picked beside Common (MYDND-171). */
  languages?: string[]
  /**
   * The languages a class feature, a subclass feature or a feat lets the
   * player pick (MYDND-332), by grant key: the json's `languagePicks`.
   */
  languagePicks?: Record<string, string[]>
  /**
   * Tool slugs the background grants or the player picked (MYDND-171). A pick
   * also pre-fills the matching line of the background's kit (MYDND-174).
   */
  backgroundTools?: string[]
  /**
   * The tools picked in place of a background tool the class grants too
   * (MYDND-275, the 2024 Proficiency Overlap rule), by doubled tool in order.
   */
  toolReplacements?: string[]
  familiars: Array<Record<string, unknown>>
  spells: { cantrips: SpellPick[]; known: SpellPick[]; prepared?: string[] }
  equipment: EquipmentDraft
  /**
   * A vault path to an image already in the vault (MYDND-216), saved as the
   * json's `portrait`, the key a D&D Beyond conversion sets. `null` is "none",
   * and removes one an edited character had.
   */
  portrait?: string | null
  /**
   * The background step's optional details (MYDND-216): never a gate, and never
   * in the fence. Saved as `characterDetails`, which the store writes to the
   * note's frontmatter and body. Absent leaves the note's own untouched.
   */
  details?: CharacterDetails
  /** Other modifiers with a reason, and overrides (MYDND-216, `abilityAdjustments.ts`). */
  abilityAdjustments?: AbilityAdjustment[]
  abilityOverrides?: AbilityOverrides
  /** A hand-set maximum hit points (MYDND-389), or null to derive it. */
  hpMaxOverride?: number | null
  [k: string]: unknown
}

export interface SpellPick {
  id: string
  name: string
  source: string | null
  /** The spell's level, stored since MYDND-124 so the sheet files it under its rank; absent on older picks. */
  level?: number
  /** The casting class it was picked for, by id (MYDND-401); absent on older picks, which `withSpellOwners` settles. */
  class?: string
}

/**
 * Every step, in order — D&D Beyond's since MYDND-216: **Class, Background,
 * Species, Abilities, Equipment**, then Spells (casters only, `visibleSteps`)
 * and Review. There is no Features step: each feature's question is asked
 * under its class, on the Class step, as D&D Beyond asks it.
 */
export const STEPS = [
  { key: 'class', label: 'Class' },
  { key: 'background', label: 'Background' },
  { key: 'species', label: 'Species' },
  { key: 'abilities', label: 'Abilities' },
  { key: 'equipment', label: 'Equipment' },
  { key: 'spells', label: 'Spells' },
  { key: 'review', label: 'Review' },
] as const
export type StepKey = (typeof STEPS)[number]['key']
export type Step = (typeof STEPS)[number]

export function visibleSteps(hasCaster: boolean): Step[] {
  return STEPS.filter(s => s.key !== 'spells' || hasCaster)
}

export function blankDraft(): BuilderDraft {
  return structuredClone(INITIAL_DRAFT) as unknown as BuilderDraft
}

export function totalLevelOf(draft: BuilderDraft): number {
  return draft.classes.reduce((sum, c) => sum + (c.level ?? 0), 0)
}

// --- Rows ---------------------------------------------------------------------

/** What the builder has in hand for one class: its catalog row and its fence. */
export interface ClassSource {
  row: ClassRow
  fence: ClassFence | null
}

/** A class note as a `content_class` row — the shape `builderDraft` reads. */
export function classData({ row, fence }: ClassSource) {
  return {
    id: row.id,
    name: row.name,
    source: fence?.source ?? row.source,
    hit_die: fence?.hit_die ?? null,
    spellcasting_ability: fence?.spellcasting_ability ?? null,
    data: fence?.data ?? {},
  }
}

const SIZE_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(SIZE_FULL).map(([code, word]) => [word.toLowerCase(), code]),
)

/**
 * The size codes a species' frontmatter allows, in its own order.
 *
 * `speciesChoices` wants `data.size` as an array of codes (`['S', 'M']`), which
 * is how `content_race` stores it. The exporter writes prose instead — `Medium`,
 * `Small or Medium` — 36 of 100 species notes on 2026-10-08 offer two. Parsing
 * it here turns that into a real choice; prose naming no size word yields `[]`,
 * which `speciesChoices` reads as "nothing to ask" rather than a blocked step.
 */
export function sizeCodes(size: string | null | undefined): string[] {
  if (!size) return []
  const words = size.toLowerCase().match(/[a-z]+/g) ?? []
  return [...new Set(words.map(w => SIZE_CODE[w]).filter((c): c is string => Boolean(c)))]
}

/**
 * The species the picker offers: every note except a subrace its parent already
 * offers as a lineage (MYDND-30). Offering both would list every homebrew
 * subrace twice — once on its own and once through its parent — and only the
 * second carries the parent's traits too.
 *
 * The draft's current species is kept even when offered, so a character saved
 * before the exporter stamped `offered_by` still shows what it is.
 */
export function pickableSpecies<T extends Pick<SpeciesRow, 'id' | 'offeredBy'>>(
  rows: readonly T[],
  selectedId: string | null,
): T[] {
  return rows.filter(r => !r.offeredBy || r.id === selectedId)
}

/** A species note as a `content_race` row — what `speciesChoices` reads. */
export function raceData(row: SpeciesRow, fence: LineageFence | null) {
  const sizes = sizeCodes(row.size)
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    data: {
      ...(fence ?? {}),
      ...(row.speed != null ? { speed: { walk: row.speed } } : {}),
      ...(sizes.length > 0 ? { size: sizes } : {}),
    },
  }
}
