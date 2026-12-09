// @ts-check
// Class catalog readers for proficiencies, tool grants/choices, multiclass
// proficiencies, and primary ability labels. Re-exported by name from
// `../vaultDerive.js`.

import { capitalize } from '../dnd5e.js'
import { resolveToolSlug, toolSlugsIn } from '../tools.js'
import {
  normaliseArmorTraining,
  normaliseProficiencyList,
  normaliseWeaponProficiency,
} from '../effects.js'
import { VAULT_ABILITY_FULL, VAULT_ABILITY_KEYS } from './core.js'

/**
 * A `content_class.data` blob, as far as the class readers below read it.
 *
 * @typedef {{
 *   startingProficiencies?: { armor?: readonly unknown[] | null, weapons?: readonly unknown[] | null, tools?: readonly unknown[] | null } | null,
 *   multiclassProficiencies?: {
 *     armor?: readonly unknown[] | null,
 *     weapons?: readonly unknown[] | null,
 *     tools?: readonly unknown[] | null,
 *     skills?: { count?: number | null, options?: unknown } | null,
 *   } | null,
 *   primaryAbility?: readonly Readonly<Record<string, unknown>>[] | null,
 * }} ClassData
 */
/** @typedef {'gaming' | 'artisan' | 'instrument'} ToolChoiceCategory */
/**
 * One "choose a tool" line of a class: which kinds it may be, and how many.
 * @typedef {{ categories: ToolChoiceCategory[], count: number }} ClassToolChoice
 */

/**
 * @param {unknown} classData
 * @returns {ClassData | null | undefined}
 */
const classDataOf = classData => /** @type {ClassData | null | undefined} */ (classData)

/**
 * @param {unknown} data a `content_class.data` blob
 * @returns {string[]}
 */
export function classArmorProfs(data) {
  const profs = classDataOf(data)?.startingProficiencies?.armor ?? []
  return profs.filter(a => typeof a === 'string').map(a => capitalize(a))
}

/**
 * @param {unknown} data a `content_class.data` blob
 * @returns {string[]}
 */
export function classWeaponProfs(data) {
  const profs = classDataOf(data)?.startingProficiencies?.weapons ?? []
  return profs.filter(w => typeof w === 'string').map(w => capitalize(w))
}

// The Monk is the first class whose Core Traits table carries a Tool
// Proficiencies row. Like the armor list, an empty one renders no row at all.
/**
 * @param {unknown} data a `content_class.data` blob
 * @returns {string[]}
 */
export function classToolProfs(data) {
  const profs = classDataOf(data)?.startingProficiencies?.tools ?? []
  return profs.filter(t => typeof t === 'string').map(t => capitalize(t))
}

/**
 * The tools a class grants, as `tools.js` slugs — MYDND-275. The first class
 * grants its `startingProficiencies.tools`, every later one its
 * `multiclassProficiencies.tools`. A line naming one tool counts, and so does a
 * group, "All Artisan's Tools" (the Craftsman, MYDND-280). A choice, "Choose
 * three Musical Instruments", is `classToolChoices`'s: granting a guess would
 * be worse than granting nothing.
 *
 * Before this nothing read the list, so a Rogue built here had no Thieves'
 * Tools on the sheet at all.
 *
 * @param {unknown} data a `content_class.data` blob
 * @param {boolean} isFirst whether this is the character's first class
 * @returns {string[]}
 */
export function classToolGrants(data, isFirst) {
  /** @type {string[]} */
  const out = []
  for (const line of classToolLines(data, isFirst)) {
    const group = TOOL_GROUP_LINE.exec(line)
    const slugs = group ? toolSlugsIn(toolCategoryOf(group[1]) ?? '') : [resolveToolSlug(line)]
    for (const slug of slugs) if (slug && !out.includes(slug)) out.push(slug)
  }
  return out
}

/**
 * A class's tool lines, as plain text: `{@item Thieves' Tools|XPHB}` becomes
 * its name, and a curly apostrophe a straight one.
 *
 * @param {unknown} data
 * @param {boolean} isFirst
 * @returns {string[]}
 */
function classToolLines(data, isFirst) {
  const d = classDataOf(data)
  const list = (isFirst ? d?.startingProficiencies?.tools : d?.multiclassProficiencies?.tools) ?? []
  return (Array.isArray(list) ? list : [])
    .filter(v => typeof v === 'string')
    .map(v => v.replace(/\{@\w+\s+([^|}]+)[^}]*\}/g, '$1').replace(/[‘’]/g, "'").trim())
}

const TOOL_GROUP_LINE = /^all\s+(.+)$/i
const COUNT_WORDS = /** @type {Record<string, number>} */ ({ one: 1, two: 2, three: 3, four: 4, five: 5 })

/**
 * The kind a phrase names, "artisan's tools", "a musical instrument", "one type
 * of gaming set", or null.
 *
 * @param {string} phrase
 * @returns {ToolChoiceCategory | null}
 */
function toolCategoryOf(phrase) {
  const p = phrase.toLowerCase().replace(/^(?:one\s+|an?\s+)?(?:(?:type|kind)\s+of\s+)?/, '').trim()
  if (/^artisan'?s?\s+tools?$/.test(p)) return 'artisan'
  if (/^musical\s+instruments?$/.test(p)) return 'instrument'
  if (/^gaming\s+sets?$/.test(p)) return 'gaming'
  return null
}

/**
 * The tool choices a class gives — MYDND-280. The class notes carry them as
 * prose only (5e.tools' structured `toolProficiencies` is on the multiclassing
 * block of four 2024 classes, never on the starting list), so they are read
 * against a closed set of shapes, every one the Lore vault had on 2026-11-25:
 *
 * | Line | Choice |
 * | --- | --- |
 * | "Choose three Musical Instruments" (Bard) | 3 instruments |
 * | "Choose one type of Artisan's Tools or Musical Instrument" (Monk) | 1, either kind |
 * | "one type of Artisan's Tools of your choice" (Artificer) | 1 artisan's |
 * | "One type of artisan's tools or one musical instrument of your choice" (Tamer) | 1, either kind |
 * | "One Gaming Set of your choice" (Warmage), "One type of gaming set" (Gunslinger) | 1 gaming set |
 *
 * A line in none of those shapes is no choice at all, as before.
 *
 * @param {unknown} data a `content_class.data` blob
 * @param {boolean} isFirst whether this is the character's first class
 * @returns {ClassToolChoice[]}
 */
export function classToolChoices(data, isFirst) {
  /** @type {ClassToolChoice[]} */
  const out = []
  for (const line of classToolLines(data, isFirst)) {
    const m = /^(?:choose\s+)?(one|two|three|four|five|\d+)\s+(.+?)(?:\s+of\s+your\s+choice)?$/i.exec(line)
    if (!m) continue
    const count = COUNT_WORDS[m[1].toLowerCase()] ?? Number(m[1])
    const categories = m[2].split(/\s+or\s+/i).map(toolCategoryOf)
    if (!count || categories.some(c => c === null)) continue
    out.push({ categories: /** @type {ToolChoiceCategory[]} */ ([...new Set(categories)]), count })
  }
  return out
}

/**
 * The stored picks laid on a class's choices, one slot per pick the choices
 * allow, in order: each pick goes to the first open slot whose kinds take it.
 * A pick no slot takes (a tool from a class swapped out since, a doubled one)
 * is left out, and an open slot is `''`. The builder's selects and the bake
 * both read the picks through this, so the sheet grants exactly what the Class
 * step shows.
 *
 * @param {readonly ClassToolChoice[]} choices
 * @param {readonly unknown[] | null | undefined} picks
 * @returns {{ choice: number, pick: string }[]} per slot, which choice it answers and its pick
 */
export function classToolSlots(choices, picks) {
  /** @type {{ choice: number, pick: string, accepts: Set<string> }[]} */
  const slots = []
  choices.forEach((c, choice) => {
    const accepts = new Set(c.categories.flatMap(cat => toolSlugsIn(cat)))
    for (let i = 0; i < c.count; i++) slots.push({ choice, pick: '', accepts })
  })
  for (const value of picks ?? []) {
    const slug = resolveToolSlug(value)
    if (!slug || slots.some(s => s.pick === slug)) continue
    const slot = slots.find(s => !s.pick && s.accepts.has(slug))
    if (slot) slot.pick = slug
  }
  return slots.map(({ choice, pick }) => ({ choice, pick }))
}

/**
 * The picked tools a class grants: the stored picks its choices take.
 *
 * @param {unknown} data a `content_class.data` blob
 * @param {boolean} isFirst
 * @param {readonly unknown[] | null | undefined} picks the class entry's `toolPicks`
 * @returns {string[]}
 */
export function classToolPickGrants(data, isFirst, picks) {
  return classToolSlots(classToolChoices(data, isFirst), picks).map(s => s.pick).filter(Boolean)
}

/**
 * The class's proficiency baseline in the closed vocabulary — VAULT-92.
 *
 * The three functions above are the *display* path and stay exactly as they are:
 * they `capitalize()` the catalog's prose and `CoreTraitsPanel` prints it, which
 * is right, because a Core Traits table should read like the book it came from.
 * This is the *semantic* path, and it is what a feat's `weapon_proficiency` grant
 * is added to.
 *
 * **`authored` is the important field.** Eleven of the 28 classes, all from one
 * homebrew book, have `armor: []` *and* `weapons: []`, which is an
 * import that never ran, not a class that grants nothing. Nothing else in the row
 * distinguishes them, and both-lists-empty isolates exactly those eleven: the
 * Sorcerer and the Wizard have an empty `armor` and a populated `weapons`, and
 * they are the genuine no-armour classes.
 *
 * This is `classMulticlassProfs`'s rule one table over — "no authored entry" and
 * "grants nothing" are different answers and a caller must not collapse them. A
 * consumer that gates a number on this must treat `authored: false` as *unknown*
 * and leave the number alone; that is the whole reason VAULT-92 stopped short of
 * changing `weaponActions.js`.
 *
 * @param {unknown} data a `content_class.data` blob
 * @returns {{weapons: {granted: import('../effects.js').ProficiencyGrant[], unresolved: string[]}, armor: {granted: {category: string}[], unresolved: string[]}, authored: boolean}}
 */
export function classProficiencyBaseline(data) {
  const starting = classDataOf(data)?.startingProficiencies ?? {}
  const weapons = normaliseProficiencyList(starting.weapons, normaliseWeaponProficiency)
  const armor = normaliseProficiencyList(starting.armor, normaliseArmorTraining)
  /** @param {unknown} list */
  const size = list => (Array.isArray(list) ? list.length : 0)
  return {
    weapons,
    armor,
    authored: size(starting.weapons) > 0 || size(starting.armor) > 0,
  }
}

// PHB 2024 grants a *reduced* subset of a class's starting proficiencies when it
// is taken beyond the first — and never its saving throws or starting equipment.
// Returns null when the class has no authored entry, which is a different answer
// from "grants nothing": every homebrew class is absent, while the Sorcerer and
// the Wizard genuinely grant nothing and say so with an empty entry. Callers must
// not turn the first case into the second.
//
// `skills` is a choice rather than a list, and it is not always absent: the Bard,
// the Ranger and the Rogue each grant one skill pick on multiclass. Reading it as
// "no multiclass ever picks a skill" is what the first version of this got wrong,
// in the data and in the panel both — see the 20260812010000 migration. It
// carries the same `{ count, options }` shape as `skillChoices` so the builder's
// existing picker renders it unchanged.
/**
 * @param {unknown} data a `content_class.data` blob
 */
export function classMulticlassProfs(data) {
  const mc = classDataOf(data)?.multiclassProficiencies
  if (!mc) return null
  /** @param {'armor' | 'weapons' | 'tools'} key */
  const list = (key) => (mc[key] ?? []).filter(v => typeof v === 'string').map(v => capitalize(v))
  const skills = (mc.skills?.count ?? 0) > 0 ? mc.skills : null
  return { armor: list('armor'), weapons: list('weapons'), tools: list('tools'), skills }
}

/**
 * @param {unknown} data a `content_class.data` blob
 * @returns {string[]}
 */
export function classPrimaryAbility(data) {
  const arr = classDataOf(data)?.primaryAbility ?? []
  return arr.flatMap(obj => Object.keys(obj).filter(k => obj[k]))
}

// Display string for the Core Traits table. The 5etools encoding nests two
// operators: keys within one entry are ANDed (Paladin — Strength and Charisma),
// entries are ORed (Fighter — Strength or Dexterity). Flattening both to "and",
// as this used to, misreads every class with a choice.
//
// An ANDed group is listed in canonical ability order rather than key order,
// because these objects come out of a jsonb column: Postgres sorts object keys,
// so the Paladin's {str, cha} reads back as {cha, str} and would otherwise
// render "Charisma and Strength". ORed entries keep their array order, which
// jsonb does preserve.
/**
 * @param {unknown} data a `content_class.data` blob
 * @returns {string}
 */
export function classPrimaryAbilityLabel(data) {
  const groups = (classDataOf(data)?.primaryAbility ?? [])
    .map(obj => VAULT_ABILITY_KEYS.filter(k => obj[k]).map(k => VAULT_ABILITY_FULL[k] ?? k))
    .filter(g => g.length > 0)
    .map(g => g.join(' and '))
  return groups.join(' or ')
}
