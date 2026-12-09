// @ts-check
// Species versions (MYDND-242), version cantrips (MYDND-260), and level-gated
// species choices (MYDND-246). Re-exported by name from `../speciesChoices.js`.

import { data, levelOf, listOf, recordOf, versionsBlock } from './base.js'

/**
 * @typedef {import('./base.js').RaceData} RaceData
 * @typedef {import('./base.js').SpeciesTrait} SpeciesTrait
 * @typedef {import('./base.js').SpeciesVersion} SpeciesVersion
 * @typedef {import('./base.js').VersionCantrip} VersionCantrip
 */

// ## Versions: the choices that are not spell lineages (MYDND-242)
//
// A Goliath's Giant Ancestry and a Dragonborn's Draconic Ancestry are neither a
// size, a lineage nor an ability, so until MYDND-242 the builder never asked
// them. The exporter writes them from 5e.tools' `_versions` as one shape:
//
//   versions: { question: 'Draconic Ancestry', options: [{ name: 'Red',
//     traits: [{ key: 'breath_weapon', … }], removes: ['draconic_ancestry'],
//     effects: [{ type: 'resistance', value: 'fire' }, …] }] }
//
// The answer is `race.version`, a field of its own rather than `subrace`:
// `subrace` names a lineage, which the spell table and the roll log read, and a
// Red Dragonborn is not a lineage of anything.

/**
 * The question a species' versions answer — "Giant Ancestry" — or null.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {string | null}
 */
export function versionQuestion(raceData) {
  if (versionOptions(raceData).length === 0) return null
  const q = versionsBlock(raceData)?.question
  return typeof q === 'string' && q ? q : 'Variant'
}

/**
 * The answers a species' versions offer. An option without a name is dropped:
 * it could be stored but never shown.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {SpeciesVersion[]}
 */
export function versionOptions(raceData) {
  return listOf(versionsBlock(raceData)?.options).flatMap((raw) => {
    const o = /** @type {Record<string, unknown> | null} */ (raw && typeof raw === 'object' ? raw : null)
    if (!o || typeof o.name !== 'string' || !o.name) return []
    return [{
      name: o.name,
      traits: /** @type {SpeciesTrait[]} */ (listOf(o.traits).filter((t) => t && typeof t === 'object')),
      removes: listOf(o.removes).filter(/** @returns {k is string} */ (k) => typeof k === 'string'),
      effects: /** @type {Record<string, unknown>[]} */ (listOf(o.effects).filter((e) => e && typeof e === 'object')),
      cantrips: listOf(o.cantrips).flatMap((raw) => {
        const c = recordOf(raw)
        if (!c || typeof c.spellList !== 'string' || !c.spellList) return []
        return [{
          lineage: typeof c.lineage === 'string' && c.lineage ? c.lineage : null,
          spellList: c.spellList,
          level: typeof c.level === 'number' && Number.isInteger(c.level) && c.level >= 0 ? c.level : 0,
          ability: typeof c.ability === 'string' && c.ability ? c.ability : null,
        }]
      }),
    }]
  })
}

/**
 * The chosen version, or null.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {string | null | undefined} name
 * @returns {SpeciesVersion | null}
 */
export function selectedVersion(raceData, name) {
  if (!name) return null
  return versionOptions(raceData).find((o) => o.name === name) ?? null
}

/**
 * The species' traits as the chosen version has them: the removed ones gone, a
 * rewritten one in its place (by key), a new one at the end. With no version
 * chosen they are the species' own.
 *
 * @template {SpeciesTrait} T
 * @param {readonly T[] | null | undefined} traits the fence's `traits`
 * @param {SpeciesVersion | null | undefined} version
 * @returns {(T | SpeciesTrait)[]}
 */
export function versionTraits(traits, version) {
  const base = [...(traits ?? [])]
  if (!version) return base
  const removed = new Set(version.removes)
  const byKey = new Map(version.traits.filter((t) => t.key).map((t) => [t.key, t]))
  /** @type {(T | SpeciesTrait)[]} */
  const out = []
  for (const t of base) {
    if (t.key && removed.has(t.key)) continue
    const swap = t.key ? byKey.get(t.key) : undefined
    if (swap) {
      // A rewritten trait keeps the species' own effects (Dwarven Toughness
      // style) — the version's effects are baked from the version itself.
      out.push({ ...t, ...swap })
      byKey.delete(t.key)
    } else {
      out.push(t)
    }
  }
  return [...out, ...byKey.values()]
}

/**
 * The warning shown until the version question is answered — "Choose your
 * Giant Ancestry". One function so the step and the problem list agree.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {string | null}
 */
export function versionProblem(raceData) {
  const q = versionQuestion(raceData)
  return q ? `Choose your ${q}` : null
}

// ## A version's cantrip (MYDND-260)
//
// The Ryujin's Innate Magic is "one cantrip of your choice from the spell list
// of the class associated with your primary colouration", cast with that
// colour's ability. The exporter writes it on the colour's option, scoped to
// the lineage: `cantrips: [{ lineage: 'Ryujin Tatsumi', spellList: 'Sorcerer',
// level: 0, ability: 'str' }]`. So it is asked only once the character is a
// Ryujin, which for a Tatsumi is level 7 (Draconic Metamorphosis).
//
// The answer is `race.versionCantrip`, a field of its own: `race.cantrip` is
// the High Elf's swap of a lineage cantrip, which this is not.

/**
 * The cantrip this character's version asks for, or null: none without a
 * version, or when it asks one of another lineage.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race `character.json.race`, or the draft's
 * @returns {VersionCantrip | null}
 */
export function versionCantripChoice(raceData, race) {
  const r = recordOf(race)
  const version = selectedVersion(raceData, typeof r?.version === 'string' ? r.version : null)
  const subrace = typeof r?.subrace === 'string' ? r.subrace : null
  return version?.cantrips.find((c) => c.lineage === null || c.lineage === subrace) ?? null
}

/**
 * The cantrip picked for it, as the spell pickers store one, or null.
 *
 * @param {unknown} race `character.json.race`
 * @returns {{ name: string, id: string | null, source: string | null } | null}
 */
export function versionCantripPick(race) {
  const p = recordOf(recordOf(race)?.versionCantrip)
  if (!p || typeof p.name !== 'string' || !p.name) return null
  return {
    name: p.name,
    id: typeof p.id === 'string' && p.id ? p.id : null,
    source: typeof p.source === 'string' && p.source ? p.source : null,
  }
}

/**
 * "Choose your Sorcerer cantrip" while one is asked and none is picked. Said,
 * never a gate, as an unpicked class cantrip is.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race
 * @returns {string | null}
 */
export function versionCantripProblem(raceData, race) {
  const choice = versionCantripChoice(raceData, race)
  return choice && !versionCantripPick(race) ? `Choose your ${choice.spellList} cantrip` : null
}

// ## After level 1: gated traits and level choices (MYDND-246)
//
// The species step is creation only, and two kinds of species rule arrive
// later. The exporter writes both:
//
// - **A trait's `level`**: the Aasimar's Celestial Revelation "when you reach
//   character level 3". Nothing is chosen then, so the trait is simply not the
//   character's below it (`speciesTraitsAt`).
// - **`levelChoices`**: a question asked at a level, answered on level-up — the
//   Opteran's Metamorphosis at 5, the Nishikin Tatsumi's Draconic
//   Metamorphosis at 7:
//
//     levelChoices: [{ key: 'metamorphosis', level: 5, question: 'Metamorphosis',
//       automatic: { level: 6, option: 'Adult' },
//       options: [{ name: 'Adult', traits: [...] }, { name: 'Larval' }] }]
//
// The answer is `race.levelChoices[key]`, the option's name. An option that
// names a `subrace` moves the character to that lineage when it is answered
// (`withLevelChoice`): the Tatsumi's change is one-way, so `race.subrace` is
// rewritten rather than read through the answer, and every reader of the
// lineage (its spells, its traits, the roll log) sees the Ryujin unchanged.

/**
 * One answer to a level choice. `subrace` is the lineage it moves the
 * character to, or null.
 *
 * @typedef {{ name: string, traits: SpeciesTrait[], subrace: string | null }} LevelChoiceOption
 */
/**
 * A question a species asks at a character level. `lineage` scopes it to a
 * character of that lineage; `automatic` is the answer from a level on,
 * asked or not (the Opteran is an adult from 6).
 *
 * @typedef {{ key: string, level: number, question: string, lineage: string | null, automatic: { level: number, option: string } | null, options: LevelChoiceOption[] }} LevelChoice
 */

/**
 * The level choices a species asks. One without a key, a level, or an option
 * with a name is dropped: it could be neither stored nor shown.
 *
 * @param {RaceData | null | undefined} raceData
 * @returns {LevelChoice[]}
 */
export function levelChoices(raceData) {
  return listOf(data(raceData).levelChoices).flatMap((raw) => {
    const c = recordOf(raw)
    const level = levelOf(c?.level)
    if (!c || typeof c.key !== 'string' || !c.key || level === null) return []
    const options = listOf(c.options).flatMap((o) => {
      const opt = recordOf(o)
      if (!opt || typeof opt.name !== 'string' || !opt.name) return []
      return [{
        name: opt.name,
        traits: /** @type {SpeciesTrait[]} */ (listOf(opt.traits).filter((t) => t && typeof t === 'object')),
        subrace: typeof opt.subrace === 'string' && opt.subrace ? opt.subrace : null,
      }]
    })
    if (options.length === 0) return []
    const auto = recordOf(c.automatic)
    const autoLevel = levelOf(auto?.level)
    const autoOption = typeof auto?.option === 'string' ? auto.option : null
    return [{
      key: c.key,
      level,
      question: typeof c.question === 'string' && c.question ? c.question : c.key,
      lineage: typeof c.lineage === 'string' && c.lineage ? c.lineage : null,
      automatic: autoLevel !== null && autoOption && options.some((o) => o.name === autoOption)
        ? { level: autoLevel, option: autoOption }
        : null,
      options,
    }]
  })
}

/**
 * The stored answers, `race.levelChoices`, by key. Only strings count.
 *
 * @param {unknown} race
 * @returns {Record<string, string>}
 */
export function levelChoiceAnswers(race) {
  const stored = recordOf(recordOf(race)?.levelChoices)
  if (!stored) return {}
  /** @type {Record<string, string>} */
  const out = {}
  for (const [k, v] of Object.entries(stored)) if (typeof v === 'string' && v) out[k] = v
  return out
}

/**
 * The option a character at `totalLevel` has for this choice, or null: none
 * below its level; the automatic one from its level on, whatever was answered
 * (an Opteran that stayed larval at 5 is an adult at 6); else the stored one.
 *
 * @param {LevelChoice} choice
 * @param {unknown} race `character.json.race`
 * @param {number} totalLevel
 * @returns {LevelChoiceOption | null}
 */
export function levelChoiceAnswer(choice, race, totalLevel) {
  if (totalLevel < choice.level) return null
  const name = choice.automatic && totalLevel >= choice.automatic.level
    ? choice.automatic.option
    : levelChoiceAnswers(race)[choice.key]
  return choice.options.find((o) => o.name === name) ?? null
}

/**
 * The level choices a character reaching `totalLevel` is asked: at **or past**
 * the choice's level and still unanswered, as a subclass left at "None yet" is
 * asked again on the next level; of its lineage, when the choice names one; and
 * not once its automatic answer has taken over.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race `character.json.race`, before the level
 * @param {number} totalLevel the level being reached
 * @returns {LevelChoice[]}
 */
export function levelChoicesDue(raceData, race, totalLevel) {
  const answers = levelChoiceAnswers(race)
  const subrace = recordOf(race)?.subrace ?? null
  return levelChoices(raceData).filter(
    (c) =>
      totalLevel >= c.level &&
      !(c.key in answers) &&
      (c.lineage === null || c.lineage === subrace) &&
      !(c.automatic && totalLevel >= c.automatic.level),
  )
}

/**
 * `race` with a level choice answered: the name stored under the choice's key,
 * and the lineage moved when the option names one. `null` clears the answer
 * (and moves nothing back: an answer is applied once, at the save).
 *
 * @template {Record<string, unknown>} R
 * @param {RaceData | null | undefined} raceData
 * @param {R} race
 * @param {string} key
 * @param {string | null} name
 * @returns {R}
 */
export function withLevelChoice(raceData, race, key, name) {
  const rest = Object.fromEntries(Object.entries(levelChoiceAnswers(race)).filter(([k]) => k !== key))
  if (name === null) return { ...race, levelChoices: rest }
  const option = levelChoices(raceData).find((c) => c.key === key)?.options.find((o) => o.name === name) ?? null
  if (!option) return race
  return {
    ...race,
    levelChoices: { ...rest, [key]: name },
    ...(option.subrace ? { subrace: option.subrace } : {}),
  }
}

/** @param {Record<string, unknown> | null | undefined} s @returns {SpeciesTrait[]} */
const traitsOf = (s) => /** @type {SpeciesTrait[]} */ (listOf(s?.traits).filter((t) => t && typeof t === 'object'))

/**
 * The species' own traits and its homebrew lineage's, before any version, and
 * every other lineage's trait keys.
 *
 * The lineage is read off `subraces` by name, not through `selectedLineage`:
 * a carapacean has spell lineages *and* subraces of the same names, and
 * `lineageOptions` answers the spell ones, which carry no traits.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race
 * @returns {{ base: SpeciesTrait[], elsewhere: Set<string | undefined> }}
 */
export function speciesAndLineageTraits(raceData, race) {
  const r = recordOf(race)
  const subraces = listOf(data(raceData).subraces).map(recordOf)
  const subrace = typeof r?.subrace === 'string' ? r.subrace : null
  const lineage = subrace ? subraces.find((s) => s?.name === subrace) : null
  return {
    base: [...traitsOf(data(raceData)), ...traitsOf(lineage)],
    elsewhere: new Set(subraces.filter((s) => s !== lineage).flatMap((s) => traitsOf(s).map((t) => t.key))),
  }
}

/**
 * The chosen version's rewrites this character has. A version rewrites the
 * lineage's traits as well as the species': the Tatsumi's colour is asked of
 * the species and rewrites the Nishikin's Slumbering Dragon and the Ryujin's
 * breath (MYDND-260). A rewrite of another lineage's trait is not this
 * character's, so it is dropped rather than added: a Red Nishikin has no
 * Heartening Breath.
 *
 * @param {RaceData | null | undefined} raceData
 * @param {unknown} race `character.json.race`, or the draft's
 * @returns {SpeciesTrait[]}
 */
export function ownVersionTraits(raceData, race) {
  const r = recordOf(race)
  const version = selectedVersion(raceData, typeof r?.version === 'string' ? r.version : null)
  if (!version) return []
  const { base, elsewhere } = speciesAndLineageTraits(raceData, race)
  const present = new Set(base.map((t) => t.key))
  return version.traits.filter((t) => present.has(t.key) || !elsewhere.has(t.key))
}
