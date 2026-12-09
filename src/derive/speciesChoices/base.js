// @ts-check
// Core species creation choices: size, spellcasting ability, lineage, and
// innate species spells (VAULT-170).
//
// Shared foundation for `./versions.js`, `./traits.js`, and `./grants.js`;
// public symbols are re-exported by name from `../speciesChoices.js`.

/**
 * A species as the builder hands it over: `content_race.data`, read off a
 * lineage fence, so every field in it is whatever the note says.
 *
 * @typedef {{ data?: { size?: unknown, subraces?: unknown, speciesSpellcasting?: unknown, versions?: unknown, [field: string]: unknown } | null }} RaceData
 */
/**
 * The draft's `race`: the answers given so far. `version` is the answer to the
 * species' `versions` question — "Red", "Fire Giant Ancestry" (MYDND-242).
 *
 * `proficiencies` holds the picks a species' `proficiencies` choices ask, by
 * each choice's `key` (MYDND-243): `{ skill: ['perception'] }`.
 *
 * `levelChoices` holds the answers to the species' `levelChoices`, by key — a
 * Metamorphosis made at level 5 (MYDND-246). Answered on level-up, never here.
 *
 * `traitChoices` holds the picks of the species' `traitChoices`, by key, one
 * option name per slot — a Lotol's `{ adaptations: ['Gecko Cling', 'Shocking
 * Skin'] }` (MYDND-259).
 *
 * @typedef {{ size?: string | null, subrace?: string | null, spellcastingAbility?: string | null, cantrip?: unknown, version?: string | null, proficiencies?: Readonly<Record<string, unknown>> | null, levelChoices?: Readonly<Record<string, unknown>> | null, traitChoices?: Readonly<Record<string, unknown>> | null, versionCantrip?: unknown }} DraftRace
 */
/** @typedef {{ key?: string, name?: string, text?: string, [k: string]: unknown }} SpeciesTrait */
/**
 * One answer to a species' `versions` question, as the exporter writes it:
 * the traits it rewrites (by key), the keys it removes, its effects, and the
 * cantrips it asks for (MYDND-260).
 *
 * @typedef {{ name: string, traits: SpeciesTrait[], removes: string[], effects: Record<string, unknown>[], cantrips: VersionCantrip[] }} SpeciesVersion
 */
/**
 * A cantrip a version asks for, from `spellList`, cast with `ability`, by a
 * character of `lineage` (any lineage when null): a Red Ryujin's Innate Magic
 * is a Sorcerer cantrip cast with Strength (MYDND-260).
 *
 * @typedef {{ lineage: string | null, spellList: string, level: number, ability: string | null }} VersionCantrip
 */
/** @typedef {{ spellList: string, level: number, count: number, replaces: string | null }} CantripChoice */
/** @typedef {{ name?: string, level?: number | null, [key: string]: unknown }} SpeciesSpell */
/**
 * `speciesSpellcasting`, as the enrichment script writes it.
 *
 * @typedef {{
 *   ability?: unknown,
 *   spells?: SpeciesSpell[] | null,
 *   lineages?: unknown,
 * }} SpeciesSpellcasting
 */
/**
 * `effects` is what the lineage's 5e.tools version states as data (MYDND-245):
 * a Tiefling legacy's resistance, a Drow's Darkvision. `[]` for a homebrew
 * subrace, which carries traits instead.
 *
 * @typedef {{ name: string, benefit: string, spells: SpeciesSpell[], cantripChoice: CantripChoice | null, traits: unknown[], effects: Record<string, unknown>[] }} Lineage
 */

/** @type {Record<string, string>} */
export const SIZE_FULL = { T: 'Tiny', S: 'Small', M: 'Medium', L: 'Large', H: 'Huge', G: 'Gargantuan' }

/** @type {Record<string, string>} */
export const ABILITY_FULL = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
}

/** @param {RaceData | null | undefined} raceData */
export const data = (raceData) => raceData?.data ?? {}

/** @param {unknown} v @returns {unknown[]} */
export const listOf = (v) => (Array.isArray(v) ? v : [])

/** @param {unknown} v @returns {Record<string, unknown> | null} */
export const recordOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : null)

/** @param {unknown} v @returns {string[]} */
export const strings = (v) => listOf(v).filter(/** @returns {s is string} */ (s) => typeof s === 'string' && s.length > 0)

/** @param {unknown} v @returns {number | null} */
export const levelOf = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null)

/**
 * @param {RaceData | null | undefined} raceData
 * @returns {{ question?: unknown, options?: unknown } | null}
 */
export const versionsBlock = (raceData) => {
  const v = data(raceData).versions
  return v && typeof v === 'object' ? /** @type {{ question?: unknown, options?: unknown }} */ (v) : null
}

/**
 * @param {RaceData | null | undefined} raceData
 * @returns {SpeciesSpellcasting | null}
 */
const block = (raceData) => /** @type {SpeciesSpellcasting | null} */ (data(raceData).speciesSpellcasting ?? null)

/**
 * `ability.choose`, where `ability` is an object. A fixed ability is a string,
 * and a string has no `choose`.
 *
 * @param {unknown} ability
 * @returns {unknown}
 */
const chooseOf = (ability) => (ability && typeof ability === 'object' ? /** @type {{ choose?: unknown }} */ (ability).choose : undefined)

/**
 * The size codes a species may be, from the array form only.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {string[]} `[]` when the row stores prose rather than an array
 */
export function sizeOptions(raceData) {
  const size = data(raceData).size
  return Array.isArray(size) ? size.filter(/** @returns {s is string} */ (s) => typeof s === 'string') : []
}

/**
 * Does this species make the player choose a size?
 *
 * @param {RaceData | null | undefined} raceData
 */
export function needsSizeChoice(raceData) {
  return sizeOptions(raceData).length > 1
}

/**
 * The size the character actually is: the choice when there is one, the single
 * option when there is not, and null when the row only has prose.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {string | null | undefined} chosen
 * @returns {string|null}
 */
export function resolvedSize(raceData, chosen) {
  const options = sizeOptions(raceData)
  if (options.length === 0) return null
  if (options.length === 1) return options[0]
  return chosen != null && options.includes(chosen) ? chosen : null
}

/**
 * The abilities a species lets the player pick between for its own spells.
 *
 * A species with a *fixed* ability (the XPHB Aasimar's Charisma) returns `[]` —
 * there is nothing to ask.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {string[]}
 */
export function abilityOptions(raceData) {
  const choose = chooseOf(block(raceData)?.ability)
  return Array.isArray(choose) ? /** @type {string[]} */ (choose) : []
}

/**
 * Does this species make the player choose a spellcasting ability?
 *
 * @param {RaceData | null | undefined} raceData
 */
export function needsAbilityChoice(raceData) {
  return abilityOptions(raceData).length > 0
}

/**
 * What the ability question is called. A species that casts nothing still asks
 * one when a trait's save DC uses it: the 2014 Eladrin's Fey Step, "your
 * Intelligence, Wisdom, or Charisma modifier (choose when you select this
 * race)" (MYDND-254). The exporter writes that as a spellcasting block with no
 * spells, so "spellcasting ability" would name something it does not have.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {{ label: string, problem: string }}
 */
export function abilityQuestion(raceData) {
  const b = block(raceData)
  const casts = listOf(b?.spells).length > 0 || listOf(b?.lineages).length > 0
  return casts
    ? { label: 'Species spellcasting ability', problem: 'Choose a spellcasting ability' }
    : { label: 'Species save DC ability', problem: 'Choose a save DC ability' }
}

/**
 * The lineages a species offers, from either shape.
 *
 * The newer `speciesSpellcasting.lineages` wins where both exist, because it
 * carries the spells; `data.subraces` is the older homebrew shape and has only
 * traits.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {Lineage[]}
 */
export function lineageOptions(raceData) {
  const lineages = block(raceData)?.lineages
  if (Array.isArray(lineages) && lineages.length > 0) {
    /** @type {{ name: string, benefit?: string | null, spells?: unknown, cantripChoice?: CantripChoice | null, effects?: unknown }[]} */
    const fromSpells = lineages
    return fromSpells.map((l) => ({
      name: l.name,
      benefit: l.benefit ?? '',
      spells: Array.isArray(l.spells) ? /** @type {SpeciesSpell[]} */ (l.spells) : [],
      cantripChoice: l.cantripChoice ?? null,
      traits: [],
      effects: /** @type {Record<string, unknown>[]} */ (listOf(l.effects).filter((e) => e && typeof e === 'object')),
    }))
  }
  const raw = data(raceData).subraces
  if (!Array.isArray(raw)) return []
  /** @type {{ name: string, traits?: unknown }[]} */
  const subraces = raw
  return subraces.map((s) => ({
    name: s.name,
    benefit: '',
    spells: [],
    cantripChoice: null,
    traits: Array.isArray(s.traits) ? /** @type {unknown[]} */ (s.traits) : [],
    effects: [],
  }))
}

/**
 * The chosen lineage, or null.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {string | null | undefined} name
 * @returns {Lineage | null}
 */
export function selectedLineage(raceData, name) {
  if (!name) return null
  return lineageOptions(raceData).find((l) => l.name === name) ?? null
}

/**
 * The cantrip choice the chosen lineage opens, if any.
 *
 * Only the High Elf has one: it starts with Prestidigitation and may replace it
 * with any Wizard cantrip after a Long Rest, so the pick is real but optional —
 * leaving it unset means keeping Prestidigitation.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {string | null | undefined} lineageName
 * @returns {CantripChoice | null}
 */
export function cantripChoiceFor(raceData, lineageName) {
  return selectedLineage(raceData, lineageName)?.cantripChoice ?? null
}

/**
 * The ability the species casts with: the player's pick where there is a
 * choice, the fixed one where there is not, and null where it casts nothing.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {DraftRace | null | undefined} race the draft's `race` object
 * @returns {string|null}
 */
export function speciesSpellcastingAbility(raceData, race) {
  const ability = block(raceData)?.ability
  if (typeof ability === 'string') return ability
  const choose = chooseOf(ability)
  if (!Array.isArray(choose)) return null
  const picked = race?.spellcastingAbility
  return picked != null && choose.includes(picked) ? picked : null
}

/**
 * Every spell the species grants at this character level.
 *
 * `level` on a spell is the character level it arrives at — 1, 3 or 5 — so a
 * level-4 Drow has Dancing Lights and Faerie Fire but not yet Darkness.
 * Lineage spells are included only once a lineage is chosen.
 *
 * A chosen High Elf cantrip *replaces* the lineage's default rather than
 * adding to it, which is what "you can replace that cantrip" means.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {{ race?: DraftRace | null, totalLevel?: number }} [opts]
 * @returns {SpeciesSpell[]}
 */
export function speciesSpells(raceData, { race = null, totalLevel = 1 } = {}) {
  const b = block(raceData)
  if (!b) return []
  const lineage = selectedLineage(raceData, race?.subrace ?? null)
  const all = [...(b.spells ?? []), ...(lineage?.spells ?? [])]

  const swap = /** @type {Record<string, unknown> | null} */ (race?.cantrip ?? null)
  const replaces = lineage?.cantripChoice?.replaces ?? null
  const withSwap = swap && replaces
    ? all.map((s) => (s.name === replaces ? { ...swap, level: s.level, cantrip: true, kind: 'known' } : s))
    : all

  return withSwap.filter((s) => (s.level ?? 1) <= totalLevel)
}
