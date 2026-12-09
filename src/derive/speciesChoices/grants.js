// @ts-check
// Species proficiencies (MYDND-243), species feat grants (MYDND-244), and
// overall species choice completeness checks. Re-exported by name from
// `../speciesChoices.js`.

import {
  abilityQuestion,
  data,
  lineageOptions,
  listOf,
  needsAbilityChoice,
  needsSizeChoice,
  recordOf,
  resolvedSize,
  speciesSpellcastingAbility,
  strings,
  versionsBlock,
} from './base.js'
import {
  selectedVersion,
  versionCantripProblem,
  versionProblem,
} from './versions.js'
import {
  distinctOptions,
  traitChoicePicks,
  traitChoiceProblem,
  traitChoices,
} from './traits.js'

/**
 * @typedef {import('./base.js').RaceData} RaceData
 * @typedef {import('./base.js').DraftRace} DraftRace
 */

// ## Proficiencies: skills, tools, languages and weapons (MYDND-243)
//
// 5e.tools states a species' proficiencies as structure, and the exporter
// writes them as one list on the fence. The species' own sit beside its chosen
// lineage's (`subraces[].proficiencies`) and its chosen version's
// (`versions.options[].proficiencies`, Custom Lineage's skill):
//
//   proficiencies:
//     - { kind: skill, fixed: [stealth] }
//     - { kind: skill, key: skill, count: 1, from: [insight, perception, survival] }
//     - { kind: tool, key: tool, count: 1, category: artisan }
//
// A fixed entry is simply had. A choice is asked, and its answer stored on
// `race.proficiencies[key]`. It is never guessed, so an unanswered Elf has no
// Keen Senses skill rather than the first of three. The values are already the
// plugin's vocabulary: a skill slug, a `tools.js` slug, a language or weapon
// by name.

/** @typedef {'skill' | 'tool' | 'language' | 'weapon'} ProficiencyKind */
/**
 * One choice a species' proficiencies ask. `from` null is any of the kind,
 * narrowed by `category` where there is one (`artisan`, `standard`).
 *
 * @typedef {{ kind: ProficiencyKind, key: string, count: number, from: string[] | null, category: string | null }} ProficiencyChoice
 */

/** @type {readonly ProficiencyKind[]} */
export const PROFICIENCY_KINDS = Object.freeze(/** @type {ProficiencyKind[]} */ (['skill', 'tool', 'language', 'weapon']))

/** @param {unknown} v @returns {v is ProficiencyKind} */
const isKind = (v) => typeof v === 'string' && /** @type {readonly string[]} */ (PROFICIENCY_KINDS).includes(v)

/**
 * Every `proficiencies` entry that applies: the species' own, then its chosen
 * lineage's, then its chosen version's.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @returns {Record<string, unknown>[]}
 */
function proficiencyEntries(raceData, race) {
  const named = (/** @type {unknown} */ list, /** @type {string | null | undefined} */ name) =>
    name ? listOf(list).map(recordOf).find((r) => r?.name === name) ?? null : null
  const lineage = named(data(raceData).subraces, race?.subrace)
  const version = named(versionsBlock(raceData)?.options, race?.version)
  // A picked trait choice's, once per time it was picked (MYDND-259): a
  // Mycelian with Muscle Memory twice has two skills to choose.
  const picked = traitChoices(raceData).flatMap((c) => {
    const picks = traitChoicePicks(race, c)
    return distinctOptions(picks).flatMap((o) => {
      const times = picks.filter((p) => p === o).length
      return o.proficiencies.map((p) => (typeof p.count === 'number' ? { ...p, count: p.count * times } : p))
    })
  })
  return [data(raceData).proficiencies, lineage?.proficiencies, version?.proficiencies, picked]
    .flatMap(listOf)
    .map(recordOf)
    .filter(/** @returns {e is Record<string, unknown>} */ (e) => e != null)
}

/**
 * What the species simply has, of one kind.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @param {ProficiencyKind} kind
 * @returns {string[]}
 */
export function fixedProficiencies(raceData, race, kind) {
  const out = proficiencyEntries(raceData, race)
    .filter((e) => e.kind === kind && !e.key)
    .flatMap((e) => strings(e.fixed))
  return [...new Set(out)]
}

/**
 * The choices the species asks. One with no key or no whole count is dropped:
 * it could be shown, but its answer could never be stored.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @returns {ProficiencyChoice[]}
 */
export function proficiencyChoices(raceData, race) {
  return proficiencyEntries(raceData, race).flatMap((e) => {
    const count = e.count
    if (!isKind(e.kind) || typeof e.key !== 'string' || !e.key) return []
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return []
    const from = strings(e.from)
    return [{
      kind: e.kind,
      key: e.key,
      count,
      from: from.length > 0 ? from : null,
      category: typeof e.category === 'string' && e.category ? e.category : null,
    }]
  })
}

/**
 * The answers given to one choice: distinct strings, at most `count`, and
 * inside `from` where it has one. A stale answer outside the list is not
 * counted, so it neither satisfies the step nor reaches the sheet.
 *
 * @param {DraftRace | null | undefined} race
 * @param {ProficiencyChoice} choice
 * @returns {string[]}
 */
export function proficiencyPicks(race, choice) {
  const from = choice.from
  const raw = strings(race?.proficiencies?.[choice.key])
  const allowed = from ? raw.filter((p) => from.includes(p)) : raw
  return [...new Set(allowed)].slice(0, choice.count)
}

/** @type {Record<ProficiencyKind, [string, string]>} */
const NOUN = {
  skill: ['skill', 'skills'],
  tool: ['tool', 'tools'],
  language: ['language', 'languages'],
  weapon: ['weapon', 'weapons'],
}

/**
 * The question as the step labels it: "Skill", "2 skills".
 *
 * @param {ProficiencyChoice} choice
 * @returns {string}
 */
export function proficiencyLabel(choice) {
  const [one, many] = NOUN[choice.kind]
  const text = choice.count === 1 ? one : `${choice.count} ${many}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * The warning shown until a choice is answered: "Choose a skill", "Choose 2
 * skills". One function, so the step and the problem list agree.
 *
 * @param {ProficiencyChoice} choice
 * @returns {string}
 */
export function proficiencyProblem(choice) {
  const [one, many] = NOUN[choice.kind]
  return choice.count === 1 ? `Choose a ${one}` : `Choose ${choice.count} ${many}`
}

/**
 * Everything the species grants of one kind: fixed, then picked.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @param {ProficiencyKind} kind
 * @returns {string[]}
 */
export function speciesProficiencies(raceData, race, kind) {
  const picked = proficiencyChoices(raceData, race)
    .filter((c) => c.kind === kind)
    .flatMap((c) => proficiencyPicks(race, c))
  return [...new Set([...fixedProficiencies(raceData, race, kind), ...picked])]
}

/**
 * What the player still has to answer before the species is complete.
 *
 * Returned as prose because it is shown to the player, not matched on.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @returns {string[]}
 */
export function speciesChoiceProblems(raceData, race) {
  if (!raceData) return []
  /** @type {string[]} */
  const problems = []
  if (needsSizeChoice(raceData) && !resolvedSize(raceData, race?.size ?? null)) {
    problems.push('Choose a size')
  }
  if (lineageOptions(raceData).length > 0 && !race?.subrace) {
    problems.push('Choose a lineage')
  }
  const versionAsk = versionProblem(raceData)
  if (versionAsk && !selectedVersion(raceData, race?.version ?? null)) {
    problems.push(versionAsk)
  }
  // A Ryujin's Innate Magic cantrip, once the colour is chosen (MYDND-260).
  const cantripAsk = versionCantripProblem(raceData, race)
  if (cantripAsk) problems.push(cantripAsk)
  // Only worth asking once a lineage is settled, because that is when the
  // rules ask it, and asking earlier reads as a second unrelated question.
  if (needsAbilityChoice(raceData) && !speciesSpellcastingAbility(raceData, race)) {
    problems.push(abilityQuestion(raceData).problem)
  }
  // Two of N adaptations (MYDND-259), before the proficiencies a pick opens.
  for (const choice of traitChoices(raceData)) {
    if (traitChoicePicks(race, choice).length < choice.count) problems.push(traitChoiceProblem(choice))
  }
  // Skills, tools, languages, weapons (MYDND-243): one warning per short choice.
  for (const choice of proficiencyChoices(raceData, race)) {
    if (proficiencyPicks(race, choice).length < choice.count) problems.push(proficiencyProblem(choice))
  }
  return problems
}

// ## A feat of the player's choice (MYDND-244)
//
// The 2024 Human's Versatile grants "an Origin feat of your choice", and Custom
// Lineage "one feat of your choice for which you qualify". The exporter writes
// it on the fence, the species' own or a lineage's (Variant Human):
//
//   feat:
//     count: 1
//     kinds: [origin]    # absent: any feat
//
// The answer is **not** stored on `race`. It is a `featureChoices` entry under
// `SPECIES_FEAT_KEY`, in the shape a feat taken at an Ability Score Improvement
// has (`{ type: 'feat', featId, featName, featSource, abilityBonus, choices }`),
// because that shape is what every reader of a held feat already reads: the
// json's `feats`, `featToEffects` and its `abilityBonus`, `heldFeatEffects` for
// Magic Initiate's spells, the builder's score arithmetic. A second `originFeat`
// would have needed a branch in each.

/** Where the species' feat is answered in `featureChoices`; `species:feat_2` for a second. */
export const SPECIES_FEAT_KEY = 'species:feat'

/**
 * The kinds "any feat" offers at creation: not an Epic Boon (level 19) nor a
 * Fighting Style (taken through the Fighting Style feature).
 *
 * @type {readonly string[]}
 */
export const ANY_SPECIES_FEAT_KINDS = Object.freeze(['origin', 'general'])

/**
 * A feat the species grants a choice of: how many, and of which kinds. `kinds`
 * null is any feat.
 *
 * @typedef {{ count: number, kinds: string[] | null }} SpeciesFeatGrant
 */

/**
 * The species' feat grant, its own or its chosen lineage's, or null.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race
 * @returns {SpeciesFeatGrant | null}
 */
export function speciesFeatGrant(raceData, race) {
  const lineage = race?.subrace
    ? listOf(data(raceData).subraces).map(recordOf).find((r) => r?.name === race.subrace) ?? null
    : null
  const raw = recordOf(data(raceData).feat) ?? recordOf(lineage?.feat)
  const count = raw?.count
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null
  const kinds = strings(raw?.kinds)
  return { count, kinds: kinds.length > 0 ? kinds : null }
}

/**
 * The `featureChoices` keys a grant's picks are stored under, one per feat.
 *
 * @param {SpeciesFeatGrant | null | undefined} grant
 * @returns {string[]}
 */
export function speciesFeatKeys(grant) {
  return Array.from({ length: grant?.count ?? 0 }, (_, i) => (i === 0 ? SPECIES_FEAT_KEY : `${SPECIES_FEAT_KEY}_${i + 1}`))
}

/**
 * Whether a `featureChoices` key is a species feat's, whichever number.
 *
 * @param {string} key
 * @returns {boolean}
 */
export function isSpeciesFeatKey(key) {
  return key === SPECIES_FEAT_KEY || key.startsWith(`${SPECIES_FEAT_KEY}_`)
}

/**
 * Whether a feat note may answer the grant: its kind is one the grant names,
 * or, for "any feat", an Origin or a General feat.
 *
 * @param {SpeciesFeatGrant | null | undefined} grant
 * @param {{ kind?: string | null } | null | undefined} feat
 * @returns {boolean}
 */
export function speciesFeatAllowed(grant, feat) {
  if (!grant || !feat?.kind) return false
  return (grant.kinds ?? ANY_SPECIES_FEAT_KINDS).includes(feat.kind)
}

/**
 * The question as the step labels it, and the warning until it is answered:
 * "Origin feat" / "Choose an Origin feat", "Feat" / "Choose a feat".
 *
 * @param {SpeciesFeatGrant} grant
 * @returns {{ label: string, problem: string }}
 */
export function speciesFeatText(grant) {
  const origin = grant.kinds?.length === 1 && grant.kinds[0] === 'origin'
  return origin
    ? { label: 'Origin feat', problem: 'Choose an Origin feat' }
    : { label: 'Feat', problem: 'Choose a feat' }
}
