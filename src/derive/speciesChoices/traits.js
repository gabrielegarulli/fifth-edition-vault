// @ts-check
// Species N-of-M trait choices (MYDND-259) and the assembled `speciesTraitsAt`
// reader. Re-exported by name from `../speciesChoices.js`.

import { data, levelOf, listOf, recordOf } from './base.js'
import {
  levelChoiceAnswer,
  levelChoices,
  ownVersionTraits,
  selectedVersion,
  speciesAndLineageTraits,
  versionTraits,
} from './versions.js'

/**
 * @typedef {import('./base.js').RaceData} RaceData
 * @typedef {import('./base.js').SpeciesTrait} SpeciesTrait
 */

// ## N of M: trait choices (MYDND-259)
//
// The Lotol's Adaptive Polymorphism and the Mycelian's Symbiotic Assimilation
// are "choose two of the following adaptations": neither a version (one
// answer) nor a level choice (one answer, later). The exporter writes them as
//
//   traitChoices: [{ key: 'adaptations', question: 'Adaptations', count: 2,
//     trait: 'adaptive_polymorphism', options: [{ name: 'Shocking Skin',
//     traits: [...], effects: [...] }, { name: 'Muscle Memory (Any)',
//     repeatable: true, proficiencies: [...] }] }]
//
// The answer is `race.traitChoices[key]`, **one option name per slot**, so the
// step asks "Adaptation 1" and "Adaptation 2" and a repeatable option is the
// same name in both. An option's traits join the species' (`speciesTraitsAt`),
// its proficiencies its choices (`proficiencyEntries`, one per time picked),
// and its effects are baked as a version's are (`speciesTraitChoiceEffects`).
// An unanswered slot grants nothing: no option is guessed.

/**
 * One answer to a trait choice. `repeatable` may fill more than one slot.
 *
 * @typedef {{ name: string, traits: SpeciesTrait[], effects: Record<string, unknown>[], proficiencies: Record<string, unknown>[], repeatable: boolean }} TraitChoiceOption
 */
/**
 * A question of `count` picks from `options`. `trait` is the key of the trait
 * that asks it, or null.
 *
 * @typedef {{ key: string, question: string, count: number, trait: string | null, options: TraitChoiceOption[] }} TraitChoice
 */

/**
 * The trait choices a species asks. One without a key, a whole count, or an
 * option with a name is dropped: it could be neither stored nor shown. The
 * count is capped at what the options can fill.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {TraitChoice[]}
 */
export function traitChoices(raceData) {
  return listOf(data(raceData).traitChoices).flatMap((raw) => {
    const c = recordOf(raw)
    const count = c?.count
    if (!c || typeof c.key !== 'string' || !c.key) return []
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return []
    const options = listOf(c.options).flatMap((o) => {
      const opt = recordOf(o)
      if (!opt || typeof opt.name !== 'string' || !opt.name) return []
      return [{
        name: opt.name,
        traits: /** @type {SpeciesTrait[]} */ (listOf(opt.traits).filter((t) => t && typeof t === 'object')),
        effects: /** @type {Record<string, unknown>[]} */ (listOf(opt.effects).filter((e) => e && typeof e === 'object')),
        proficiencies: listOf(opt.proficiencies).map(recordOf).filter(/** @returns {p is Record<string, unknown>} */ (p) => p != null),
        repeatable: opt.repeatable === true,
      }]
    })
    if (options.length === 0) return []
    const fillable = options.some((o) => o.repeatable) ? count : Math.min(count, options.length)
    return [{
      key: c.key,
      question: typeof c.question === 'string' && c.question ? c.question : c.key,
      count: fillable,
      trait: typeof c.trait === 'string' && c.trait ? c.trait : null,
      options,
    }]
  })
}

/**
 * The stored slots of one choice, `race.traitChoices[key]`, as `count` entries:
 * the option name, or null for an empty slot. Anything else stored is null.
 *
 * @param {unknown} race
 * @param {TraitChoice} choice
 * @returns {(string | null)[]}
 */
export function traitChoiceSlots(race, choice) {
  const stored = listOf(recordOf(recordOf(race)?.traitChoices)?.[choice.key])
  return Array.from({ length: choice.count }, (_, i) => {
    const v = stored[i]
    return typeof v === 'string' && v ? v : null
  })
}

/**
 * The options a character has picked for one choice, slot by slot: an option
 * the species does not offer is dropped, and so is a second pick of an option
 * that is not repeatable, so a stale answer neither satisfies the step nor
 * reaches the sheet.
 *
 * @param {unknown} race `character.json.race`
 * @param {TraitChoice} choice
 * @returns {TraitChoiceOption[]}
 */
export function traitChoicePicks(race, choice) {
  /** @type {TraitChoiceOption[]} */
  const out = []
  for (const name of traitChoiceSlots(race, choice)) {
    const option = choice.options.find((o) => o.name === name)
    if (!option) continue
    if (!option.repeatable && out.includes(option)) continue
    out.push(option)
  }
  return out
}

/**
 * Each picked option once, in pick order: a trait is had once however many
 * times its option was taken.
 *
 * @param {readonly TraitChoiceOption[]} picks
 * @returns {TraitChoiceOption[]}
 */
export const distinctOptions = (picks) => [...new Set(picks)]

/**
 * `race` with one slot of a trait choice set, or cleared with `null`. A slot
 * past the choice's count changes nothing.
 *
 * @template {Record<string, unknown>} R
 * @param {RaceData | null | undefined} raceData
 * @param {R} race
 * @param {string} key
 * @param {number} slot
 * @param {string | null} name
 * @returns {R}
 */
export function withTraitChoice(raceData, race, key, slot, name) {
  const choice = traitChoices(raceData).find((c) => c.key === key)
  if (!choice || !Number.isInteger(slot) || slot < 0 || slot >= choice.count) return race
  const slots = traitChoiceSlots(race, choice)
  slots[slot] = name && choice.options.some((o) => o.name === name) ? name : null
  return {
    ...race,
    traitChoices: { ...(recordOf(race.traitChoices) ?? {}), [key]: slots },
  }
}

/**
 * The options a slot may offer: every option, less a non-repeatable one picked
 * in another slot.
 *
 * @param {unknown} race
 * @param {TraitChoice} choice
 * @param {number} slot
 * @returns {TraitChoiceOption[]}
 */
export function traitChoiceOffered(race, choice, slot) {
  const others = new Set(traitChoiceSlots(race, choice).filter((_, i) => i !== slot))
  return choice.options.filter((o) => o.repeatable || !others.has(o.name))
}

/**
 * The warning shown until every slot is filled: "Choose 2 adaptations". One
 * function, so the step and the problem list agree.
 *
 * @param {TraitChoice} choice
 * @returns {string}
 */
export function traitChoiceProblem(choice) {
  const noun = choice.question.toLowerCase()
  return choice.count === 1 ? `Choose one of the ${noun}` : `Choose ${choice.count} ${noun}`
}

/**
 * Every species trait a character has at `totalLevel`: the species' own as its
 * version rewrites them, its homebrew lineage's (a carapacean's Decoration, a
 * Ryujin's breath), and its level choices' answers (an adult Opteran's Flight)
 * — less any trait whose `level` it has not reached.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race `character.json.race`
 * @param {number} totalLevel
 * @returns {SpeciesTrait[]}
 */
export function speciesTraitsAt(raceData, race, totalLevel) {
  const r = recordOf(race)
  const version = selectedVersion(raceData, typeof r?.version === 'string' ? r.version : null)
  const { base } = speciesAndLineageTraits(raceData, race)
  const rewritten = versionTraits(base, version && { ...version, traits: ownVersionTraits(raceData, race) })
  const answered = levelChoices(raceData).flatMap((c) => levelChoiceAnswer(c, race, totalLevel)?.traits ?? [])
  const picked = traitChoices(raceData).flatMap((c) => distinctOptions(traitChoicePicks(race, c)).flatMap((o) => o.traits))
  return [...rewritten, ...answered, ...picked].filter((t) => (levelOf(t.level) ?? 1) <= totalLevel)
}
