// Reading a D&D Beyond payload's species hints (racial trait answers, names,
// resistances, skills) and resolving unambiguous species choices from them.

import { VAULT_SKILLS } from '@vault/derive/vaultDerive.js'
import {
  ABILITY_FULL,
  SIZE_FULL,
  abilityOptions,
  fixedProficiencies,
  lineageOptions,
  proficiencyChoices,
  sizeOptions,
  versionOptions,
} from '@vault/derive/speciesChoices.js'

import type { DdbPayload } from '../../../characterModel'
import type { raceData } from '../draft'

const SKILL_SLUGS = new Set<string>(VAULT_SKILLS.map(s => s.slug))

/** The species-side strings of a D&D Beyond payload, read once at plan time. */
export interface SpeciesHints {
  /** Choice answers, racial trait names and species action names. */
  labels: string[]
  /** Damage types the species resists on D&D Beyond, lowercase. */
  resistances: string[]
  /**
   * The racial-trait choice answers alone, without the trait and action names
   * (MYDND-250): what a size or a spellcasting ability is read from, so a trait
   * called "Large Form" never answers a size. Optional, as `speciesHints` is.
   */
  answers?: string[]
  /** `race.fullName`, which names a 2014 lineage ("Drow", "Wood Elf"). */
  fullName?: string | null
  /** The skills D&D Beyond's species bucket grants, as the Vault's slugs. */
  skills?: string[]
}

/**
 * The species-side strings of a payload. A choice's answer resolves through
 * `choiceDefinitions`, as `featurePicks` does; one with no definition is
 * skipped rather than read as a number.
 */
export function speciesHints(payload: DdbPayload): SpeciesHints {
  const options = new Map<string, Map<number, string>>()
  for (const def of payload?.choices?.choiceDefinitions ?? []) {
    if (!def?.id) continue
    const labels = new Map<number, string>()
    for (const o of def.options ?? []) if (typeof o?.id === 'number' && o.label) labels.set(o.id, o.label)
    options.set(def.id, labels)
  }
  const answers: string[] = []
  for (const c of payload?.choices?.race ?? []) {
    if (typeof c?.optionValue !== 'number') continue
    const label = options.get(`${c.componentTypeId}-${c.type}`)?.get(c.optionValue)
    if (label) answers.push(label)
  }
  const labels = [...answers]
  for (const t of payload?.race?.racialTraits ?? []) if (t?.definition?.name) labels.push(t.definition.name)
  for (const a of payload?.actions?.race ?? []) if (a?.name) labels.push(a.name)
  const resistances = (payload?.modifiers?.race ?? [])
    .filter(m => String(m?.type ?? '').toLowerCase() === 'resistance' && m?.subType)
    .map(m => String(m?.subType).toLowerCase())
  const skills = (payload?.modifiers?.race ?? [])
    .filter(m => String(m?.type ?? '').toLowerCase() === 'proficiency')
    .map(m => String(m?.subType ?? '').toLowerCase().replace(/-/g, '_'))
    .filter(s => SKILL_SLUGS.has(s))
  return {
    labels,
    resistances: [...new Set(resistances)],
    answers,
    fullName: payload?.race?.fullName ?? null,
    skills: [...new Set(skills)],
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Does `needle` appear in `text` as whole words, ignoring case? */
const namesWord = (text: string, needle: string): boolean =>
  new RegExp(`(^|[^\\p{L}])${escapeRe(needle)}($|[^\\p{L}])`, 'iu').test(text)

/** The one option named, or null: none or several is no answer (MYDND-250). */
function onlyNamed<T>(options: readonly T[], names: (o: T) => string[], texts: readonly string[]): T | null {
  const hit = options.filter(o => names(o).some(n => n && texts.some(t => namesWord(t, n))))
  return hit.length === 1 ? hit[0] : null
}

/** The species' answers a payload names, beside `version` (MYDND-250). */
export interface DdbSpeciesAnswers {
  subrace: string | null
  size: string | null
  spellcastingAbility: string | null
  version: string | null
  proficiencies: Record<string, string[]> | null
}

/**
 * Every species answer a D&D Beyond character already gave, each only where
 * the payload names exactly one of the species' own options — as
 * `versionFromDdb` does, and for the same reason: a guessed answer is a wrong
 * one the Species step no longer asks about.
 *
 * - **The lineage** by its name, in the choice answers, trait names or
 *   `fullName` ("Drow Lineage"; a 2014 "Drow"). "Elf" alone names none.
 * - **The size and the spellcasting ability** from the choice answers alone,
 *   and only where the species offers a choice: "Small", "Wisdom" or "WIS".
 * - **A skill pick** from the species bucket's skills, less the species' fixed
 *   ones and the earlier picks, inside the choice's `from`: taken only when
 *   exactly `count` are left. The lineage and version answer first, since a
 *   lineage's or a version's choices exist only once it is picked.
 *
 * Tools, languages and weapons are not read: D&D Beyond's arrive elsewhere
 * (a language in `ddbLanguages.ts`, MYDND-332).
 */
export function speciesAnswersFromDdb(
  data: ReturnType<typeof raceData> | null,
  hints: SpeciesHints | null | undefined,
): DdbSpeciesAnswers {
  const none: DdbSpeciesAnswers = { subrace: null, size: null, spellcastingAbility: null, version: null, proficiencies: null }
  if (!data || !hints) return none
  const answers = hints.answers ?? []
  const lineageTexts = [...hints.labels, ...(hints.fullName ? [hints.fullName] : [])]

  const subrace = onlyNamed(lineageOptions(data), l => [l.name], lineageTexts)?.name ?? null
  const sizes = sizeOptions(data)
  const size = sizes.length > 1 ? onlyNamed(sizes, c => [SIZE_FULL[c] ?? c], answers) : null
  const abilities = abilityOptions(data)
  const spellcastingAbility =
    abilities.length > 0 ? onlyNamed(abilities, a => [ABILITY_FULL[a] ?? a, a.toUpperCase()], answers) : null
  const version = versionFromDdb(versionOptions(data), hints)

  const race = { subrace, version }
  const fixed = new Set(fixedProficiencies(data, race, 'skill'))
  const taken = new Set<string>()
  const proficiencies: Record<string, string[]> = {}
  for (const choice of proficiencyChoices(data, race)) {
    if (choice.kind !== 'skill') continue
    const left = (hints.skills ?? []).filter(s => !fixed.has(s) && !taken.has(s) && (!choice.from || choice.from.includes(s)))
    if (left.length !== choice.count) continue
    proficiencies[choice.key] = left
    for (const s of left) taken.add(s)
  }
  return {
    subrace,
    size,
    spellcastingAbility,
    version,
    proficiencies: Object.keys(proficiencies).length > 0 ? proficiencies : null,
  }
}

/**
 * The species version a D&D Beyond character already chose, or null.
 *
 * An option is named by its own name less a trailing "Ancestry" ("Fire Giant"),
 * and by the pools it owns ("Fire's Burn"), each matched as whole words in the
 * payload's labels. More than one match — or none — is narrowed by the
 * resistances D&D Beyond grants, which tells Green from every other dragon but
 * not Red from Gold or Brass. **Anything but one answer is no answer**: the
 * Species step then asks, which beats guessing a dragon.
 */
export function versionFromDdb(
  options: ReadonlyArray<{ name: string; effects: ReadonlyArray<Record<string, unknown>> }>,
  hints: SpeciesHints | null | undefined,
): string | null {
  if (!hints || options.length === 0) return null
  const needles = (o: (typeof options)[number]) => [
    o.name.replace(/\s+Ancestry$/i, ''),
    ...o.effects.filter(e => e.type === 'feature_resource' && typeof e.name === 'string').map(e => e.name as string),
  ]
  const named = options.filter(o => needles(o).some(n => hints.labels.some(l => namesWord(l, n))))
  if (named.length === 1) return named[0].name
  const pool = named.length > 0 ? named : options
  const resisted = new Set(hints.resistances)
  const byResistance = pool.filter(o => {
    const own = o.effects.filter(e => e.type === 'resistance').map(e => String(e.value ?? '').toLowerCase())
    return own.length > 0 && own.every(v => resisted.has(v))
  })
  return byResistance.length === 1 ? byResistance[0].name : null
}
