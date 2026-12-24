// @ts-check
// Ruling 10's prerequisite predicates, answered against a derived sheet (VAULT-159).
//
// `prerequisiteParser.js` is the writer — 5e.tools' AST into the envelope
// `content_feat.prerequisite` stores. `featBenefitState.js` is the renderer.
// This is the third side: given a character, does the prerequisite *hold*?
//
// **The answer has three values, and that is the whole design.** `qualified` is
// `'yes' | 'no' | 'unknown'`, following `proficiency.js`, which fought the same
// argument for weapon training and settled it the same way. A boolean would
// have to fold "the sheet says this character is a Wizard" and "the sheet does
// not record which campaign this is" into the same `false`, and those two are
// not the same statement. The first is evidence; the second is absence.
//
// That matters because of what the caller does with it. Ruling 10 is *advisory*
// — the badge tells a player whether they qualify, it never blocks the pick. A
// `false` on an unanswerable predicate renders as **"you do not qualify"** over
// a feat the player may well be entitled to, and the player has no way to tell
// that apart from a real refusal. It is VAULT-148's defect wearing the other
// hat: there, a half-translated prerequisite rendered as a *shorter* one and so
// looked easier than the book; here, an undecidable one would look *harder*.
// **A `no` is evidence. Absence is `unknown`.**
//
// ## What the sheet can and cannot answer
//
// Six of the ten predicate kinds are answerable from `deriveCharacterSheet`
// alone — `level`, `ability`, `species`, `feat`, `proficiency`, and the size
// half of `species`. Four are not, because the sheet simply does not carry the
// fact:
//
//   - `spellcasting` — there is no `spellcasting` field on the sheet, and the
//     progression it would need lives on `content_class.data.casterProgression`,
//     which `SpellPanel.jsx` fetches for itself. Inferring it from class names
//     via `casterProgression.js`'s `CLASS_PROGRESSION` was considered and
//     rejected: that map documents itself as serving DDB payloads only, and it
//     has no entry for a third-caster, so an Eldritch Knight would be told `no`.
//   - `class` — `sheet.classes` is a *display string* ("Fighter (Champion) 3 /
//     Rogue 2"), not a list. Parsing a label back into data is how a rename
//     becomes a rules bug.
//   - `background`, `campaign`, `feature` — nowhere on the sheet at all, and
//     `campaign` is a fact about the table rather than about the character.
//
// Those four are what `context` is for. A caller that knows one passes it; a
// caller that does not gets `unknown` and can say so. **Nothing here fetches.**
//
// ## Counts
//
// Of the 185 structured rows in `content_feat` at the time of writing: 144
// `level`, 30 `feat`, 25 `species`, 24 `ability`, 16 `feature`, 13
// `spellcasting`, 6 `proficiency`, 2 `class`, 2 `campaign`, 1 `background`. No
// row carries `any` — `parsePrerequisite` refuses disjunctions rather than
// flattening them — but `any` is evaluated anyway, because the renderer reads it
// and a hand-authored row could use it.

import { ABILITY_FULL_NAMES } from './dnd5e.js'

/**
 * The lists this file tests with `Array.isArray` are typed mutable: on a
 * `readonly` one that test narrows to `any[]`, and the public lint refuses it.
 *
 * @typedef {'yes' | 'no' | 'unknown'} Qualification
 * @typedef {{ answer: Qualification, text: string | null }} PredicateEvaluation
 * @typedef {{
 *   armor?: readonly string[],
 *   weapons?: readonly { category?: string | null, weapon?: unknown }[],
 *   known?: boolean,
 *   unresolvedArmor?: readonly unknown[],
 *   unresolvedWeapons?: readonly unknown[],
 * }} SheetProficiency
 * @typedef {{
 *   abilityScores?: readonly ({ key?: string, score?: number } | null | undefined)[],
 *   feats?: ({ name?: string } | null | undefined)[],
 *   totalLevel?: number,
 *   size?: string | null,
 *   race?: string | null,
 *   lineage?: string | null,
 *   proficiency?: SheetProficiency | null,
 * }} PrerequisiteSheet
 * @typedef {{
 *   classes?: ({ name?: string, level?: number } | null | undefined)[],
 *   spellcasting?: boolean,
 *   pactMagic?: boolean,
 *   background?: string | readonly string[] | null,
 *   campaign?: string | readonly string[] | null,
 *   features?: string | readonly string[] | null,
 * }} PrerequisiteContext
 * @typedef {{
 *   all?: PrerequisiteNode[],
 *   any?: PrerequisiteNode[],
 *   level?: number,
 *   class?: string | readonly string[],
 *   ability?: Record<string, unknown>,
 *   species?: string | readonly string[],
 *   feat?: string | readonly string[],
 *   proficiency?: string | readonly string[],
 *   spellcasting?: boolean | 'pact',
 *   campaign?: string | readonly string[],
 *   background?: string | readonly string[],
 *   feature?: string | readonly string[],
 *   other?: string,
 * }} PrerequisiteNode
 */

/** @type {Record<string, string>} */
const ABILITY_NAMES = ABILITY_FULL_NAMES

/** The three answers, in the order "best known" to "least known". */
export const QUALIFICATIONS = Object.freeze(['yes', 'no', 'unknown'])

/**
 * Every predicate kind this evaluator answers.
 *
 * The test file asserts this is a superset of `PREDICATE_KINDS`, which is the
 * same guard `featBenefitState.test.js` holds over the renderer and for the same
 * reason: a kind added to the parser with no branch here does not fail loudly,
 * it quietly scores `unknown` and drags the whole feat's answer down with it.
 * `levelClass` is the two-key `{ level, class }` shape, answered by the `level`
 * branch — the parser names it separately, so this list does too.
 */
export const EVALUATED_KINDS = Object.freeze([
  'level', 'levelClass', 'ability', 'species', 'feat',
  'proficiency', 'spellcasting', 'campaign', 'background', 'feature',
])

// ---------------------------------------------------------------------------
// Three-valued logic
// ---------------------------------------------------------------------------

// Kleene AND: one refusal settles it, otherwise any gap leaves it open.
/**
 * @param {readonly Qualification[]} answers
 * @returns {Qualification}
 */
function andAll(answers) {
  if (answers.some(a => a === 'no')) return 'no'
  if (answers.some(a => a === 'unknown')) return 'unknown'
  return 'yes'
}

// Kleene OR: one pass settles it, otherwise any gap leaves it open. The
// asymmetry is the point — `{ any: [Elf, Half-Elf] }` on a confirmed Elf is
// `yes` even though Half-Elf was never checked.
/**
 * @param {readonly Qualification[]} answers
 * @returns {Qualification}
 */
function anyOf(answers) {
  if (answers.some(a => a === 'yes')) return 'yes'
  if (answers.some(a => a === 'unknown')) return 'unknown'
  return 'no'
}

// ---------------------------------------------------------------------------
// Reading the sheet
// ---------------------------------------------------------------------------

/**
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @param {string} slug
 * @returns {number | null}
 */
function abilityScore(sheet, slug) {
  const row = (sheet?.abilityScores ?? []).find(a => a?.key === slug)
  return typeof row?.score === 'number' ? row.score : null
}

// Feat names off the sheet, lowercased. `sheet.feats` carries the origin feat
// and the rest in one array (see `deriveCharacterSheet`), and each entry is a
// row object rather than a string.
/**
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {string[] | null}
 */
function featNames(sheet) {
  if (!Array.isArray(sheet?.feats)) return null
  return sheet.feats
    .map(f => (typeof f?.name === 'string' ? f.name.toLowerCase() : null))
    .filter(/** @returns {n is string} */ n => Boolean(n))
}

// Several predicates hold either one name or a choice of them, and the parser
// spells a choice both ways — an array for `species`, a joined `' or '` string
// for `feat` and `proficiency`. Both are read the same way here so no caller has
// to know which kind it is holding.
//
// Splitting on `' or '` is safe against today's catalog: no feat name and no
// proficiency phrase contains the word. It is the parser's own join, reversed.
/**
 * @param {unknown} value
 * @returns {string[]}
 */
function choices(value) {
  if (Array.isArray(value)) return value.filter(/** @returns {v is string} */ v => typeof v === 'string' && Boolean(v))
  if (typeof value === 'string' && value) return value.split(' or ').map(s => s.trim()).filter(Boolean)
  return []
}

// ---------------------------------------------------------------------------
// One predicate at a time
//
// Each returns { answer, text }. `text` is the predicate as the player should
// read it, with the character's own numbers folded in where they help — the
// whole value of the badge over the plain chip is that it says *why*.
// ---------------------------------------------------------------------------

/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @param {PrerequisiteContext} context
 * @returns {PredicateEvaluation}
 */
function evalLevel(predicate, sheet, context) {
  const required = predicate.level ?? 0
  // The two-key `{ level, class }` shape: "Level 1 Fighter" is one statement,
  // and answering only its level half would pass a Wizard 1 for a Fighter feat.
  if (typeof predicate.class === 'string') {
    const level = classLevel(context, predicate.class)
    const text = `Level ${required} ${predicate.class}`
    if (level === null) return { answer: 'unknown', text }
    return { answer: level >= required ? 'yes' : 'no', text: `${text} (you have ${level})` }
  }
  const total = sheet?.totalLevel
  if (typeof total !== 'number') return { answer: 'unknown', text: `Level ${required}` }
  return {
    answer: total >= required ? 'yes' : 'no',
    text: `Level ${required} (you are level ${total})`,
  }
}

// `{ ability: { str: 13, dex: 13 } }` is a **choice** — either score qualifies.
//
// This is the single most consequential rule in the file. 5e.tools stores the
// alternatives as separate one-key objects and `parsePrerequisite` folds them
// into one multi-key object precisely because no object in either tree carries
// two keys meaning *both*. Reading it as an AND would tell a Strength 15 /
// Dexterity 10 fighter they fail "Strength 13 or Dexterity 13" — a refusal the
// book never made, on the surface a player uses to decide what to take.
/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {PredicateEvaluation}
 */
function evalAbility(predicate, sheet) {
  /** @type {Array<[string, number]>} */
  const entries = []
  for (const [slug, score] of Object.entries(predicate.ability ?? {})) {
    if (typeof score === 'number') entries.push([slug, score])
  }
  if (entries.length === 0) return { answer: 'unknown', text: 'Ability score' }

  /** @type {Qualification[]} */
  const answers = []
  /** @type {string[]} */
  const parts = []
  for (const [slug, required] of entries) {
    const name = ABILITY_NAMES[slug] ?? slug
    const current = abilityScore(sheet, slug)
    answers.push(current === null ? 'unknown' : (current >= required ? 'yes' : 'no'))
    parts.push(current === null ? `${name} ${required}` : `${name} ${required} (you have ${current})`)
  }
  return { answer: anyOf(answers), text: parts.join(' or ') }
}

// "Small Race" is a size, not a species — the one entry in the `species` data
// that is not a name. It rides here rather than in its own predicate kind
// because that is where 5e.tools puts it and where the renderer prints it.
/** @type {Record<string, string>} */
const SIZE_ALIASES = { 'small race': 'S', 'medium race': 'M' }

/**
 * @param {string} name
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {Qualification}
 */
function evalOneSpecies(name, sheet) {
  const sizeCode = SIZE_ALIASES[name.toLowerCase()]
  if (sizeCode) {
    // `json.size` is the 5e.tools single-letter code, and it is null on every
    // character built before VAULT-170 — which is all of them today.
    const size = sheet?.size
    if (typeof size !== 'string' || !size) return 'unknown'
    return size.toUpperCase() === sizeCode ? 'yes' : 'no'
  }

  const race = sheet?.race
  if (typeof race !== 'string' || !race) return 'unknown'

  // `Elf (wood)` is a subrace, and a derived sheet does not record one, so a
  // base *match* leaves the parenthetical unverified: claiming `yes` there
  // would be the guess this file exists to refuse. A base mismatch is still a
  // real refusal: a Dwarf is not a wood elf by any reading.
  //
  // A caller that knows the lineage passes it (MYDND-402), and then both halves
  // are judged. A subrace may also be a species of its own, named base last:
  // "Karasu Tengu" is a Tengu, and answers "Tengu (Karasu)".
  const match = name.match(/^([^(]+?)\s*\(([^)]+)\)$/)
  const base = (match ? match[1] : name).trim().toLowerCase()
  const is = race.replace(/\s*\((?:19|20)\d{2}\)\s*$/, '').trim().toLowerCase()
  if (is !== base && !is.endsWith(` ${base}`)) return 'no'
  if (!match) return 'yes'
  const wanted = match[2].trim().toLowerCase()
  if (is !== base) return is.startsWith(`${wanted} `) ? 'yes' : 'no'
  const lineage = sheet?.lineage
  if (typeof lineage !== 'string' || !lineage) return 'unknown'
  return ` ${lineage.toLowerCase()} `.includes(` ${wanted} `) ? 'yes' : 'no'
}

/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {PredicateEvaluation}
 */
function evalSpecies(predicate, sheet) {
  const names = choices(predicate.species)
  if (names.length === 0) return { answer: 'unknown', text: 'Species' }
  const race = typeof sheet?.race === 'string' && sheet.race ? sheet.race : null
  return {
    answer: anyOf(names.map(n => evalOneSpecies(n, sheet))),
    text: race ? `${names.join(' or ')} (you are ${race})` : names.join(' or '),
  }
}

/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {PredicateEvaluation}
 */
function evalFeat(predicate, sheet) {
  const names = choices(predicate.feat)
  if (names.length === 0) return { answer: 'unknown', text: 'Feat' }
  const held = featNames(sheet)
  const text = names.join(' or ')
  // An absent `feats` array is a sheet that does not track them, not a
  // character with none — an empty array is the latter and answers `no`.
  if (held === null) return { answer: 'unknown', text }
  return { answer: names.some(n => held.includes(n.toLowerCase())) ? 'yes' : 'no', text }
}

// The parser emits phrases, not objects: `medium armor`, `martial weapons`, and
// `shield armor` — which is `{ armor: 'shield' }` run through its own
// `${armor} armor` template. Awkward to read, but it is what the column holds
// and what the chip prints, so it is what this has to parse.
const ARMOR_PHRASE = /^(light|medium|heavy|shield)\s+armor$/
const WEAPON_PHRASE = /^(simple|martial|advanced|improvised)\s+weapons?$/

/**
 * @param {string} phrase
 * @param {SheetProficiency} proficiency
 * @returns {Qualification}
 */
function evalOneProficiency(phrase, proficiency) {
  const normalised = phrase.trim().toLowerCase()

  const armor = normalised.match(ARMOR_PHRASE)
  if (armor) {
    if ((proficiency.armor ?? []).includes(armor[1])) return 'yes'
    // The baseline is what says "this character has no medium armour training";
    // without it, the grants list only ever says what *was* granted and silence
    // means nothing. `resolveProficiencies` calls that `known`.
    if (proficiency.known !== true) return 'unknown'
    // A grant the baseline could not place may well name this tier.
    if (namesTier(proficiency.unresolvedArmor, armor[1])) return 'unknown'
    return 'no'
  }

  const weapon = normalised.match(WEAPON_PHRASE)
  if (weapon) {
    // `weapon: null` is the whole tier. A grant narrowed to one weapon —
    // `{ category: 'martial', weapon: 'Longsword' }` — is not proficiency with
    // martial weapons, and counting it would pass a Rogue for Heavily Armored's
    // sibling feats on the strength of a single rapier.
    const tier = (proficiency.weapons ?? []).some(w => w?.category === weapon[1] && !w?.weapon)
    if (tier) return 'yes'
    if (proficiency.known !== true) return 'unknown'
    if (namesTier(proficiency.unresolvedWeapons, weapon[1])) return 'unknown'
    return 'no'
  }

  // A phrase in neither shape — a tool, a language, something new from the
  // parser. Not understood is not refused.
  return 'unknown'
}

/**
 * @param {readonly unknown[] | undefined} unresolved
 * @param {string} tier
 * @returns {boolean}
 */
function namesTier(unresolved, tier) {
  return (unresolved ?? []).some(s => typeof s === 'string' && s.toLowerCase().includes(tier))
}

/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @returns {PredicateEvaluation}
 */
function evalProficiency(predicate, sheet) {
  const phrases = choices(predicate.proficiency)
  if (phrases.length === 0) return { answer: 'unknown', text: 'Proficiency' }
  const text = `Proficiency with ${phrases.join(' or ')}`
  const proficiency = sheet?.proficiency
  if (!proficiency || typeof proficiency !== 'object') return { answer: 'unknown', text }
  return { answer: anyOf(phrases.map(p => evalOneProficiency(p, proficiency))), text }
}

// `true` is "can cast at least one spell"; `'pact'` is the 2020 flag, which the
// parser keeps distinct because it means a Spellcasting **or Pact Magic**
// feature and collapsing the two shuts a warlock out of their own feats.
/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteContext} context
 * @returns {PredicateEvaluation}
 */
function evalSpellcasting(predicate, context) {
  const pact = predicate.spellcasting === 'pact'
  const text = pact ? 'Spellcasting or Pact Magic' : 'Spellcasting'
  const casts = context.spellcasting
  const hasPact = context.pactMagic

  if (pact) {
    if (casts === true || hasPact === true) return { answer: 'yes', text }
    if (casts === false && hasPact === false) return { answer: 'no', text }
    return { answer: 'unknown', text }
  }
  if (typeof casts !== 'boolean') return { answer: 'unknown', text }
  return { answer: casts ? 'yes' : 'no', text }
}

/**
 * @param {PrerequisiteContext} context
 * @param {string} name
 * @returns {number | null}
 */
function classLevel(context, name) {
  if (!Array.isArray(context.classes)) return null
  const wanted = name.trim().toLowerCase()
  const row = context.classes.find(c => (c?.name ?? '').trim().toLowerCase() === wanted)
  if (!row) return 0
  return typeof row.level === 'number' ? row.level : 0
}

/**
 * @param {PrerequisiteNode} predicate
 * @param {PrerequisiteContext} context
 * @returns {PredicateEvaluation}
 */
function evalClass(predicate, context) {
  const names = choices(predicate.class)
  if (names.length === 0) return { answer: 'unknown', text: 'Class' }
  const text = names.join(' or ')
  if (!Array.isArray(context.classes)) return { answer: 'unknown', text }
  return {
    answer: names.some(n => {
      const lv = classLevel(context, n)
      return lv !== null && lv > 0
    }) ? 'yes' : 'no',
    text,
  }
}

// One context-supplied list against a predicate's choice of names. `campaign`,
// `background` and `feature` are all this shape: the sheet holds none of them,
// so an absent context is `unknown` and a present one is a real answer.
/**
 * @param {readonly string[]} names
 * @param {unknown} supplied
 * @param {string} text
 * @returns {PredicateEvaluation}
 */
function evalFromContext(names, supplied, text) {
  if (names.length === 0) return { answer: 'unknown', text }
  if (supplied === undefined || supplied === null) return { answer: 'unknown', text }
  const held = (Array.isArray(supplied) ? supplied : [supplied])
    .filter(/** @returns {v is string} */ v => typeof v === 'string')
    .map(v => v.trim().toLowerCase())
  return { answer: names.some(n => held.includes(n.trim().toLowerCase())) ? 'yes' : 'no', text }
}

/**
 * @param {PrerequisiteNode | null | undefined} predicate
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @param {PrerequisiteContext} context
 * @returns {PredicateEvaluation}
 */
function evalPredicate(predicate, sheet, context) {
  if (!predicate || typeof predicate !== 'object') {
    return { answer: 'unknown', text: 'Unreadable prerequisite' }
  }
  // Nested combinators first, so a hand-authored `{ all: [...] }` inside an
  // `any` is walked rather than read as an unknown leaf.
  if (Array.isArray(predicate.all)) return combine(predicate.all, sheet, context, andAll, ' and ')
  if (Array.isArray(predicate.any)) return combine(predicate.any, sheet, context, anyOf, ' or ')

  // `level` before `class`: the two-key shape belongs wholly to the level
  // branch, exactly as `predicateText` orders it.
  if (predicate.level !== undefined) return evalLevel(predicate, sheet, context)
  if (predicate.ability !== undefined) return evalAbility(predicate, sheet)
  if (predicate.class !== undefined) return evalClass(predicate, context)
  if (predicate.species !== undefined) return evalSpecies(predicate, sheet)
  if (predicate.feat !== undefined) return evalFeat(predicate, sheet)
  if (predicate.proficiency !== undefined) return evalProficiency(predicate, sheet)
  if (predicate.spellcasting !== undefined) return evalSpellcasting(predicate, context)
  if (predicate.campaign !== undefined) {
    const names = choices(predicate.campaign)
    return evalFromContext(names, context.campaign, names.join(' or '))
  }
  if (predicate.background !== undefined) {
    const names = choices(predicate.background)
    return evalFromContext(names, context.background, `${names.join(' or ')} background`)
  }
  if (predicate.feature !== undefined) {
    const names = choices(predicate.feature)
    return evalFromContext(names, context.features, names.join(' or '))
  }

  // What `prerequisiteLine.js` could not read, in the note's own words.
  if (typeof predicate.other === 'string') return { answer: 'unknown', text: predicate.other }

  // A kind this file has never heard of. `unknown`, never `no` — the new
  // predicate is a gap in this evaluator, not a gap in the character.
  return { answer: 'unknown', text: 'Unrecognised prerequisite' }
}

/**
 * @param {readonly PrerequisiteNode[]} list
 * @param {PrerequisiteSheet | null | undefined} sheet
 * @param {PrerequisiteContext} context
 * @param {(answers: readonly Qualification[]) => Qualification} fold
 * @param {string} joiner what the branches' own phrases are joined with
 * @returns {PredicateEvaluation}
 */
function combine(list, sheet, context, fold, joiner) {
  const branches = list.map(p => evalPredicate(p, sheet, context))
  return {
    answer: fold(branches.map(b => b.answer)),
    text: branches.flatMap(b => (b.text ? [b.text] : [])).join(joiner) || null,
  }
}

/**
 * Does this character meet a feat's structured prerequisite?
 *
 * **Advisory only.** Ruling 10: nothing here decides whether a pick is legal,
 * and a caller must never disable a feat on the strength of a `'no'`.
 *
 * @param {PrerequisiteNode | null | undefined} prerequisite  a `content_feat.prerequisite` envelope —
 *   `{ all: [...] }` or `{ any: [...] }`. Null, absent or empty means the feat
 *   has no prerequisite, which qualifies everyone.
 * @param {PrerequisiteSheet | null | undefined} sheet  a `deriveCharacterSheet` result.
 * @param {PrerequisiteContext | null} [context]  the facts the sheet does not carry. Every field is
 *   optional and every absent field yields `unknown` rather than a refusal:
 *   - `classes`  `[{ name, level }]` — for `class` and for `{ level, class }`
 *   - `spellcasting`  boolean — can cast at least one spell
 *   - `pactMagic`  boolean — has a Pact Magic feature
 *   - `background`  string
 *   - `campaign`  string — a fact about the table, not the character
 *   - `features`  string[] — feature names, e.g. `['Fighting Style']`
 * @returns {{
 *   qualified: Qualification,
 *   missing: string[],
 *   unknown: string[],
 *   details: Array<{ text: string, answer: Qualification }>,
 * }}  `missing` names what the character demonstrably lacks; `unknown` names
 *   what could not be established. **Both being empty is the only clean pass.**
 */
export function evaluatePrerequisite(prerequisite, sheet, context = {}) {
  /** @type {{ qualified: Qualification, missing: string[], unknown: string[], details: Array<{ text: string, answer: Qualification }> }} */
  const empty = { qualified: 'yes', missing: [], unknown: [], details: [] }
  if (!prerequisite || typeof prerequisite !== 'object') return empty

  const all = Array.isArray(prerequisite.all) ? prerequisite.all : null
  const any = Array.isArray(prerequisite.any) ? prerequisite.any : null
  const list = all ?? any
  if (!list || list.length === 0) return empty

  const ctx = context ?? {}
  const details = list.map(p => {
    const { answer, text } = evalPredicate(p, sheet, ctx)
    // An empty combinator has no phrase of its own; name it for what it is
    // rather than printing nothing, so a failing branch is still traceable.
    return { text: text ?? (p?.any ? 'One of several requirements' : 'Several requirements'), answer }
  })

  return {
    qualified: (all ? andAll : anyOf)(details.map(d => d.answer)),
    missing: details.filter(d => d.answer === 'no').map(d => d.text),
    unknown: details.filter(d => d.answer === 'unknown').map(d => d.text),
    details,
  }
}
