// Optional features: maneuvers, runes, arcane shots (MYDND-181), plus merging
// imported `optional-features` notes into the class pickers (MYDND-331).
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.

import { fightingStyleOptions } from '@vault/derive/fightingStyles.js'

import { exporterSlug, nameKey, stripPreamble } from '../../../platform'
import {
  baseClassName,
  type FeatRow,
  type OptionalFeatureFence,
  type OptionalFeatureRow,
} from '../../../compendium'
import { fightingStyleFeats } from './feats'
import type { InvocationOption } from './invocations'
import type { ChoiceKind, FeatureRow, LevelItem } from './types'
import { asRecord, asList } from './shared'

// --- Optional features: maneuvers, runes, arcane shots (MYDND-181) -------------

/** One option of an `optional_features` choice, as the fence writes it. */
export interface OptionalFeatureOption {
  name: string
  description?: string
  minLevel?: number
  requires?: string
}

/** One Metamagic option, as the Sorcerer fence writes it or an imported `MM` note projects it. */
export interface MetamagicOption {
  name: string
  description?: string
  cost?: number
  minLevel?: number
}

/** One note from the `optional-features` catalog, with its fence and prose loaded (MYDND-331). */
export interface OptionalFeatureEntry {
  row: OptionalFeatureRow
  fence: OptionalFeatureFence | null
  prose: string
}

/**
 * One Fighting Style option offered to a class (MYDND-331): either a 2024
 * Fighting Style feat from `feats/` (preferred on same name) or an imported
 * `optional-features` note matching `FS:<class>` / `FS`.
 */
export type FightingStyleChoiceOption =
  | { kind: 'feat'; id: string; name: string; feat: FeatRow }
  | { kind: 'optional'; id: string; name: string; description?: string; minLevel?: number }

/** Prefix that keeps an imported Fighting Style's select value distinct from any feat id. */
export const OPTIONAL_STYLE_ID_PREFIX = 'optional:'

/** Class name (edition suffix stripped) → 5etools Fighting Style `feature_type` code. */
const FIGHTING_STYLE_CODE: Readonly<Record<string, string>> = {
  fighter: 'FS:F',
  paladin: 'FS:P',
  ranger: 'FS:R',
  bard: 'FS:B',
}

/** Standard `optional_features` choice names → default `feature_type` codes when `choices.featureType` is absent. */
const FALLBACK_FEATURE_TYPE_BY_NAME: Readonly<Record<string, readonly string[]>> = {
  maneuvers: ['MV:B'],
  maneuver: ['MV:B'],
  infusions: ['AI'],
  infusion: ['AI'],
  'artificer infusions': ['AI'],
  runes: ['RN'],
  rune: ['RN'],
  'arcane shots': ['AS'],
  'arcane shot': ['AS'],
  'elemental disciplines': ['ED'],
  'elemental discipline': ['ED'],
  invocations: ['EI'],
  'eldritch invocations': ['EI'],
  metamagic: ['MM'],
  'pact boon': ['PB'],
}

const PREREQ_LINE = /^\*\*Prerequisites?:\*\*[^\n]*\n*/i
const REPEATABLE_HEADING = /(?:^|\n)(?:\*\*Repeatable\.?\*\*|#{1,6}\s*Repeatable\b)/i

/**
 * How many a subclass's optional-feature choice has the character know at a
 * class level: the largest total its `progression` reaches by then — Battle
 * Master `{ 3: 3, 7: 5, 10: 7, 15: 9 }` is 5 at level 9. One question that grows,
 * as invocations do, because the 2024 Battle Master has no feature at 7, 10 or 15
 * to hang the extra picks on.
 */
export function optionalFeatureCount(choices: Record<string, unknown> | null | undefined, level: number): number {
  const progression = asRecord(choices?.progression) ?? {}
  return Object.entries(progression)
    .filter(([at]) => Number(at) <= level)
    .reduce((most, [, n]) => Math.max(most, Number(n) || 0), 0)
}

/** The options a choice offers at a level: an option with a higher `minLevel` waits. */
export function optionalFeatureOptions(choices: Record<string, unknown> | null | undefined, level: number): OptionalFeatureOption[] {
  return (asList(choices?.options) as OptionalFeatureOption[]).filter(
    o => typeof o?.name === 'string' && (o.minLevel ?? 1) <= level,
  )
}

/**
 * The options the choice gives without asking — Four Elements' Elemental
 * Attunement. They count toward the total, as the book's "you know Elemental
 * Attunement and one other" does.
 */
export function requiredOptionalFeatures(choices: Record<string, unknown> | null | undefined): string[] {
  return (asList(choices?.required)).filter((n): n is string => typeof n === 'string')
}

/** The names an answer holds, required ones first. */
export function optionalFeaturePicks(answer: unknown): string[] {
  return (asList(asRecord(answer)?.picks) as Array<{ name?: unknown }>)
    .map(p => p?.name)
    .filter((n): n is string => typeof n === 'string' && n.length > 0)
}

/**
 * Whether an optional-feature slot may take `option`, given what `required` and
 * the other slots already hold. Mirrors `invocationOffered`'s prerequisite gate.
 */
export function optionalFeatureOffered(
  option: Pick<OptionalFeatureOption, 'requires'>,
  picks: readonly string[],
  required: readonly string[],
  slot: number,
): boolean {
  if (!option.requires) return true
  const want = nameKey(option.requires)
  if (required.some(n => nameKey(n) === want)) return true
  return picks.some((n, i) => i !== slot && nameKey(n) === want)
}

/**
 * Picks whose prerequisite is gone, dropped along the chain (MYDND-331): an
 * imported optional feature requiring another cannot outlive it.
 */
export function keepingOptionalFeaturePrerequisites(
  names: readonly string[],
  options: readonly OptionalFeatureOption[],
  required: readonly string[] = [],
): string[] {
  const byName = new Map(options.map(o => [nameKey(o.name), o]))
  const held = new Set([...required, ...names].map(nameKey))
  const kept = names.filter(n => {
    const req = byName.get(nameKey(n))?.requires
    return !req || held.has(nameKey(req))
  })
  return kept.length === names.length ? [...kept] : keepingOptionalFeaturePrerequisites(kept, options, required)
}

/**
 * The answer an `optional_features` question stores: each pick with its text, so
 * the sheet can show it without reading the subclass note, as metamagic and
 * invocations are stored. The required options are always in it.
 *
 * `extraOptions` supplies options merged from `optional-features` notes
 * (MYDND-331), so picking an imported maneuver or infusion keeps its name and
 * description instead of being dropped when absent from `choices.options`.
 */
export function optionalFeatureAnswer(
  item: Pick<LevelItem, 'feature'>,
  names: readonly string[],
  extraOptions: readonly OptionalFeatureOption[] = [],
): { type: 'optional_features'; label: string; picks: OptionalFeatureOption[] } {
  const choices: Record<string, unknown> = item.feature.choices ?? {}
  const native = asList(choices.options) as OptionalFeatureOption[]
  const all = [...native, ...extraOptions]
  const req = requiredOptionalFeatures(choices)
  const kept = keepingOptionalFeaturePrerequisites(names.filter(Boolean), all, req)
  const wanted = [...new Set([...req, ...kept])]
  return {
    type: 'optional_features',
    label: typeof choices.name === 'string' ? choices.name : item.feature.name,
    // A required option is kept by name even when the list lacks it, or the
    // question could never be complete.
    picks: wanted.flatMap(n => {
      const o = all.find(x => x?.name === n) ?? all.find(x => typeof x?.name === 'string' && nameKey(x.name) === nameKey(n))
      if (o) return [{ name: o.name, description: o.description }]
      return req.includes(n) ? [{ name: n }] : []
    }),
  }
}

// --- Merging imported `optional-features` notes into class pickers (MYDND-331) -

/**
 * The `feature_type` codes a class or subclass choice accepts from the
 * `optional-features` catalog, uppercase.
 *
 * An explicit `choices.featureType` (written on Lore's `optional_features`
 * choices for Battle Master `MV:B`, Rune Knight `RN`, Arcane Archer `AS`,
 * homebrew codes like `MV:CR`, …) always wins; otherwise each choice kind maps
 * to its 5etools code (`invocations` → `EI`, `metamagic` → `MM`,
 * `fighting_style` → `FS:<class>` + `FS`, and standard `optional_features`
 * names when `featureType` is omitted).
 */
export function choiceFeatureTypes(item: Pick<LevelItem, 'kind' | 'className' | 'feature'>): string[] {
  const choices = item.feature.choices
  const explicit = choices?.featureType
  const listed = (Array.isArray(explicit) ? explicit : typeof explicit === 'string' ? [explicit] : [])
    .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    .map(c => c.trim().toUpperCase())
  if (listed.length > 0) return [...new Set(listed)]

  switch (item.kind) {
    case 'invocations':
      return ['EI']
    case 'metamagic':
      return ['MM']
    case 'fighting_style': {
      const code = FIGHTING_STYLE_CODE[baseClassName(item.className).toLowerCase()]
      return code ? [code, 'FS'] : ['FS']
    }
    case 'optional_features': {
      const label = (typeof choices?.name === 'string' ? choices.name : item.feature.name).trim().toLowerCase()
      return [...(FALLBACK_FEATURE_TYPE_BY_NAME[label] ?? [])]
    }
    default:
      return []
  }
}

/** Whether an `optional-features` row carries any of `wanted` codes (case-insensitive). */
export function matchesFeatureTypes(
  row: Pick<OptionalFeatureRow, 'featureTypes'>,
  wanted: readonly string[],
): boolean {
  if (wanted.length === 0) return false
  const set = new Set(wanted.map(c => c.trim().toUpperCase()))
  return row.featureTypes.some(c => set.has(c.trim().toUpperCase()))
}

/**
 * The `optional-features` note ids whose bodies the builder needs to load for
 * `items`: only rows whose `featureTypes` match an active choice. Empty when no
 * class asks an optional-feature question, so zero note bodies are read.
 */
export function neededOptionalFeatureIds(
  items: readonly Pick<LevelItem, 'kind' | 'className' | 'feature'>[],
  rows: readonly Pick<OptionalFeatureRow, 'id' | 'featureTypes'>[],
): string[] {
  const wanted = new Set<string>()
  for (const item of items) {
    for (const code of choiceFeatureTypes(item)) wanted.add(code)
  }
  if (wanted.size === 0) return []
  const codes = [...wanted]
  return rows.filter(r => matchesFeatureTypes(r, codes)).map(r => r.id)
}

/** The note's prose without its title/source preamble or leading `**Prerequisite:**` line. */
export function optionalFeatureDescription(prose: string): string | undefined {
  const body = stripPreamble(prose).replace(PREREQ_LINE, '').trim()
  return body || undefined
}

/** The lowest level any prerequisite alternative asks for, or undefined when ≤ 1 / none. */
export function optionalFeatureMinLevel(
  row: Pick<OptionalFeatureRow, 'prerequisiteLevel'>,
  fence: OptionalFeatureFence | null,
): number | undefined {
  if (row.prerequisiteLevel !== null && row.prerequisiteLevel > 1) return row.prerequisiteLevel
  const levels = (fence?.prerequisites ?? []).flatMap(p => (typeof p.level === 'number' ? [p.level] : []))
  if (levels.length === 0) return undefined
  const min = Math.min(...levels)
  return min > 1 ? min : undefined
}

/**
 * The pact or feature prerequisite an optional feature requires, or undefined.
 *
 * 5etools' `prerequisites` are OR alternatives: a requirement is returned only
 * when every alternative agrees on the same pact (`Blade` → `Pact of the Blade`)
 * or feature name, so a two-alternative feature ("Level 9 Warlock; or Level 5,
 * Pact of the Blade") is never falsely locked out.
 */
export function optionalFeatureRequires(fence: OptionalFeatureFence | null): string | undefined {
  const alts = fence?.prerequisites ?? []
  if (alts.length === 0) return undefined
  const reqs = alts.map(p => {
    if (typeof p.pact === 'string' && p.pact.trim()) {
      const pact = p.pact.trim()
      return /^pact of\b/i.test(pact) ? pact : `Pact of the ${pact}`
    }
    const feat = p.features?.find(f => typeof f === 'string' && f.trim().length > 0)
    return feat ? feat.trim() : null
  })
  const first = reqs[0]
  if (!first) return undefined
  const key = nameKey(first)
  return reqs.every(r => r !== null && nameKey(r) === key) ? first : undefined
}

/** Sorcery Point cost for a Metamagic note, from its `consumes` block. */
export function optionalFeatureCost(fence: OptionalFeatureFence | null): number | undefined {
  const c = fence?.consumes
  if (!c || typeof c.amount !== 'number' || !Number.isFinite(c.amount)) return undefined
  return /sorcery point/i.test(c.name ?? '') ? c.amount : undefined
}

/** Matching imported entries, deduplicated by `nameKey` against `seen`, sorted by name. */
function extraEntriesFor(
  item: Pick<LevelItem, 'kind' | 'className' | 'feature'>,
  entries: readonly OptionalFeatureEntry[],
  seen: Set<string>,
): OptionalFeatureEntry[] {
  const codes = choiceFeatureTypes(item)
  if (codes.length === 0 || entries.length === 0) return []
  const extras: OptionalFeatureEntry[] = []
  for (const entry of entries) {
    if (!matchesFeatureTypes(entry.row, codes)) continue
    const key = nameKey(entry.row.name)
    if (seen.has(key)) continue
    seen.add(key)
    extras.push(entry)
  }
  return extras.sort((a, b) => a.row.name.localeCompare(b.row.name))
}

/**
 * Eldritch Invocation options: the class note's own `options`, followed by any
 * imported `optional-features` notes matching `EI` (or `choices.featureType`).
 * Same-name options: the class note wins.
 */
export function mergeInvocationOptions(
  item: Pick<LevelItem, 'kind' | 'className' | 'feature'>,
  entries: readonly OptionalFeatureEntry[] = [],
): InvocationOption[] {
  const native = (asList(item.feature.choices?.options) as InvocationOption[]).filter(o => typeof o?.name === 'string')
  const seen = new Set(native.map(o => nameKey(o.name)))
  const extras = extraEntriesFor(item, entries, seen).map((entry): InvocationOption => {
    const description = optionalFeatureDescription(entry.prose)
    const minLevel = optionalFeatureMinLevel(entry.row, entry.fence)
    const requires = optionalFeatureRequires(entry.fence)
    const repeatable = description && REPEATABLE_HEADING.test(description) ? true : undefined
    const cantripNote = repeatable
      ? (entry.fence?.prerequisites ?? [])
          .flatMap(p => p.spells ?? [])
          .find(s => /\bcantrip\b/i.test(s))
      : undefined
    return {
      name: entry.row.name,
      ...(description !== undefined ? { description } : {}),
      ...(minLevel !== undefined ? { minLevel } : {}),
      ...(requires !== undefined ? { requires } : {}),
      ...(repeatable ? { repeatable: true } : {}),
      ...(cantripNote ? { cantripNote } : {}),
    }
  })
  return [...native, ...extras]
}

/**
 * Metamagic options: the class note's own `options`, followed by any imported
 * `MM` notes. Same-name options: the class note wins.
 */
export function mergeMetamagicOptions(
  item: Pick<LevelItem, 'kind' | 'className' | 'feature'>,
  entries: readonly OptionalFeatureEntry[] = [],
  level = 20,
): MetamagicOption[] {
  const native = (asList(item.feature.choices?.options) as MetamagicOption[]).filter(o => typeof o?.name === 'string')
  const seen = new Set(native.map(o => nameKey(o.name)))
  const extras = extraEntriesFor(item, entries, seen)
    .map((entry): MetamagicOption => {
      const description = optionalFeatureDescription(entry.prose)
      const cost = optionalFeatureCost(entry.fence)
      const minLevel = optionalFeatureMinLevel(entry.row, entry.fence)
      return {
        name: entry.row.name,
        ...(description !== undefined ? { description } : {}),
        ...(cost !== undefined ? { cost } : {}),
        ...(minLevel !== undefined ? { minLevel } : {}),
      }
    })
    .filter(o => (o.minLevel ?? 1) <= level)
  return [...native, ...extras]
}

/**
 * `optional_features` options at `level`: the class/subclass note's own options
 * plus matching `optional-features` notes whose `minLevel <= level`.
 *
 * `seen` is seeded from *every* option in `choices.options` (not only those at
 * `level`), so a class-note option gated at a higher level is never shadowed by
 * a same-name imported note with a lower or missing `prerequisite_level`.
 */
export function mergeOptionalFeatureOptions(
  item: Pick<LevelItem, 'kind' | 'className' | 'feature'>,
  entries: readonly OptionalFeatureEntry[] = [],
  level = 20,
): OptionalFeatureOption[] {
  const allNative = (asList(item.feature.choices?.options) as OptionalFeatureOption[]).filter(o => typeof o?.name === 'string')
  const seen = new Set(allNative.map(o => nameKey(o.name)))
  const nativeAtLevel = allNative.filter(o => (o.minLevel ?? 1) <= level)
  const extras = extraEntriesFor(item, entries, seen)
    .map((entry): OptionalFeatureOption => {
      const description = optionalFeatureDescription(entry.prose)
      const minLevel = optionalFeatureMinLevel(entry.row, entry.fence)
      const requires = optionalFeatureRequires(entry.fence)
      return {
        name: entry.row.name,
        ...(description !== undefined ? { description } : {}),
        ...(minLevel !== undefined ? { minLevel } : {}),
        ...(requires !== undefined ? { requires } : {}),
      }
    })
    .filter(o => (o.minLevel ?? 1) <= level)
  return [...nativeAtLevel, ...extras]
}

/**
 * Fighting Style options for a class: 2024 Fighting Style feats from `feats/`
 * plus any imported `FS:<class>` / `FS` notes whose `minLevel <= level`.
 * Same-name options: the feat note wins. Sorted alphabetically by name.
 */
export function mergeFightingStyleOptions(
  item: Pick<LevelItem, 'kind' | 'className' | 'feature'>,
  feats: readonly FeatRow[],
  entries: readonly OptionalFeatureEntry[] = [],
  level = 20,
): FightingStyleChoiceOption[] {
  const styleFeats = fightingStyleOptions(fightingStyleFeats(feats), baseClassName(item.className)) as FeatRow[]
  const seen = new Set(styleFeats.map(f => nameKey(f.name)))
  const featItems: FightingStyleChoiceOption[] = styleFeats.map(feat => ({
    kind: 'feat',
    id: feat.id,
    name: feat.name,
    feat,
  }))
  const extras: FightingStyleChoiceOption[] = extraEntriesFor(item, entries, seen)
    .map((entry): FightingStyleChoiceOption => {
      const description = optionalFeatureDescription(entry.prose)
      const minLevel = optionalFeatureMinLevel(entry.row, entry.fence)
      return {
        kind: 'optional',
        id: `${OPTIONAL_STYLE_ID_PREFIX}${entry.row.id}`,
        name: entry.row.name,
        ...(description !== undefined ? { description } : {}),
        ...(minLevel !== undefined ? { minLevel } : {}),
      }
    })
    .filter(o => (o.kind === 'optional' ? (o.minLevel ?? 1) <= level : true))
  return [...featItems, ...extras].sort((a, b) => a.name.localeCompare(b.name))
}

// --- Questions from an imported `optionalfeatureProgression` (MYDND-335) -------

/**
 * What marks a synthesized feature's id: `<ownerId>#ofp:<slug>`. Its answer is
 * kept under it, so it must not move once a character has saved one.
 */
export const PROGRESSION_FEATURE_MARK = '#ofp:'

/**
 * A 5etools `optionalfeatureProgression[].progression` as `{ level: count }`.
 *
 * Two shapes reach a note: a class's 20-element array (Warlock invocations,
 * Artificer infusions; index 0 is level 1) and a subclass's `{ "3": 3, "7": 5 }`
 * map (Battle Master maneuvers). The array keeps only the levels where the
 * count changes, so it reads like the map; a zero or a junk value is dropped.
 */
export function progressionCounts(progression: unknown): Record<number, number> {
  const out: Record<number, number> = {}
  if (Array.isArray(progression)) {
    let last = 0
    progression.forEach((v, i) => {
      const n = Number(v)
      if (Number.isFinite(n) && n > 0 && n !== last) out[i + 1] = n
      if (Number.isFinite(n)) last = n
    })
    return out
  }
  for (const [at, v] of Object.entries(asRecord(progression) ?? {})) {
    const level = Number(at)
    const n = Number(v)
    if (Number.isInteger(level) && level >= 1 && Number.isFinite(n) && n > 0) out[level] = n
  }
  return out
}

/** One `optionalfeatureProgression` entry, read. */
interface ProgressionEntry {
  name: string
  codes: string[]
  counts: Record<number, number>
}

function progressionEntries(data: Record<string, unknown> | null | undefined): ProgressionEntry[] {
  return asList(data?.optionalfeatureProgression).flatMap(raw => {
    const e = asRecord(raw)
    const name = typeof e?.name === 'string' ? e.name.trim() : ''
    const codes = [...new Set(
      asList(e?.featureType)
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map(c => c.trim().toUpperCase()),
    )]
    const counts = progressionCounts(e?.progression)
    return name && codes.length > 0 && Object.keys(counts).length > 0 ? [{ name, codes, counts }] : []
  })
}

/** The count a `{ level: count }` map gives at `level`: the last step at or below it. */
function countAt(counts: Record<number, number>, level: number): number {
  return optionalFeatureCount({ progression: counts }, level)
}

/**
 * How many options an imported `optionalfeatureProgression` of `code` has the
 * character know at `level`, or 0 when the data names none. The fallback for a
 * class table with no Invocations column (MYDND-335).
 */
export function progressionCountAt(data: Record<string, unknown> | null | undefined, code: string, level: number): number {
  const want = code.trim().toUpperCase()
  return progressionEntries(data)
    .filter(e => e.codes.includes(want))
    .reduce((most, e) => Math.max(most, countAt(e.counts, level)), 0)
}

/** The choice kind an entry's codes ask: `EI` invocations, `MM` metamagic, else optional features. */
function progressionKind(codes: readonly string[]): Extract<ChoiceKind, 'invocations' | 'metamagic' | 'optional_features'> {
  if (codes.includes('EI')) return 'invocations'
  if (codes.includes('MM')) return 'metamagic'
  return 'optional_features'
}

/**
 * The feature codes `rows` already ask for through their own `choices`, so an
 * imported progression never asks the same question twice. A `fighting_style`
 * feature covers every `FS…` code: 5etools spells the 2014 Fighter's `FS:F`,
 * and a homebrew class names its own.
 */
function coveredCodes(rows: readonly FeatureRow[], className: string): { codes: Set<string>; fightingStyle: boolean } {
  const codes = new Set<string>()
  let fightingStyle = false
  for (const f of rows) {
    const type = typeof f.choices?.type === 'string' ? f.choices.type : null
    if (!type) continue
    if (type === 'fighting_style') fightingStyle = true
    for (const c of choiceFeatureTypes({ kind: type as ChoiceKind, className, feature: f })) codes.add(c)
  }
  return { codes, fightingStyle }
}

/**
 * The questions a class or subclass note's `data.optionalfeatureProgression`
 * asks, as feature rows `levelItems` can push beside the note's own (MYDND-335).
 *
 * A 5etools import (MYDND-333) passes the progression through and writes no
 * `choices`, so an imported Warlock, Battle Master or Artificer, or a homebrew
 * class with its own codes, asked nothing. Each entry becomes one question that
 * grows with level, as a Lore subclass's `optional_features` choice does: its
 * `level` is the first with a count, its `progression` the counts, and its
 * `featureType` the entry's codes, which is what `choiceFeatureTypes` matches
 * `optional-features/` notes on. Its description is borrowed from the note's
 * feature of the same name, when there is one.
 *
 * An entry whose codes a feature in `rows` already asks for is skipped: every
 * Lore-exported class carries explicit `choices`, and they win.
 *
 * `level` is the class level, read only for a Metamagic entry's `count`: that
 * picker asks a fixed number of slots, so the count is the one at this level.
 */
export function progressionFeatures(
  ownerId: string,
  className: string,
  data: Record<string, unknown> | null | undefined,
  rows: readonly FeatureRow[],
  level: number,
): FeatureRow[] {
  const entries = progressionEntries(data)
  if (entries.length === 0) return []
  const covered = coveredCodes(rows, className)
  return entries.flatMap(e => {
    if (e.codes.some(c => covered.codes.has(c) || (covered.fightingStyle && c.startsWith('FS')))) return []
    const kind = progressionKind(e.codes)
    const first = Math.min(...Object.keys(e.counts).map(Number))
    const same = rows.find(f => nameKey(f.name) === nameKey(e.name))
    return [{
      id: `${ownerId}${PROGRESSION_FEATURE_MARK}${exporterSlug(e.name)}`,
      name: e.name,
      level: first,
      description: same?.description ?? null,
      choices: {
        type: kind,
        name: e.name,
        featureType: e.codes,
        progression: e.counts,
        ...(kind === 'metamagic' ? { count: countAt(e.counts, level) } : {}),
      },
      data: {},
    }]
  })
}
