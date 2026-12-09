// @ts-check
// Languages: the tables, and what a class feature, a subclass feature or a feat
// grants (MYDND-332).
//
// Every character knows Common and picks two Standard languages (the
// background step asks, MYDND-171); a species' are its fence's `proficiencies`
// (MYDND-243). The rest arrive with a class, a subclass or a feat, and before
// this module none of them reached a sheet: a Druid did not know Druidic, a
// Rogue knew neither Thieves' Cant nor its extra language, and a level 2
// Ranger's two Deft Explorer picks were never asked.
//
// ## Where a grant is read from, in order
//
// 1. **`data.languages`**, the structured shape a homebrew note, the language
//    builder or a future exporter writes:
//
//        languages:
//          fixed: [Druidic]
//          choose: { count: 1, category: any, suggested: Giant }
//
// 2. **`language_proficiency` effects** (`{ type, language }`), each a fixed
//    language. The 5etools importer writes one for a feat's fixed grant.
// 3. **The text**, when neither is there. No exporter writes the shape above
//    for a class feature, because 5e.tools has none: Thieves' Cant is prose in
//    the book and prose in its JSON. `parseLanguageGrant` reads the four ways
//    the books say it (measured over Lore's 160 class, subclass and feat notes
//    that mention a language, 2026-12-05): "You know Druidic", "two languages
//    of your choice", "Giant or one other language of your choice", and the
//    two together, "Thieves' Cant and one other language of your choice". A
//    sentence that offers a language *instead of* something else ("one skill
//    or learn one language", "Alternatively, you learn…") is not read: it is a
//    choice between benefits, which the builder does not model.
//
// ## Where a pick is kept
//
// `json.languagePicks`, keyed by the grant (`languageGrantKey`), never in
// `featureChoices`: Deft Explorer's `featureChoices` entry is already its
// Expertise answer, and one key cannot hold two answers.

/** Every character knows it, and no table offers it. */
export const COMMON = 'Common'

/** The SRD 5.2's Standard Languages table, less Common. */
export const STANDARD_LANGUAGES = Object.freeze([
  'Common Sign Language',
  'Draconic',
  'Dwarvish',
  'Elvish',
  'Giant',
  'Gnomish',
  'Goblin',
  'Halfling',
  'Orc',
])

/** The SRD 5.2's Rare Languages table, less the two a class keeps secret. */
export const RARE_LANGUAGES = Object.freeze([
  'Abyssal',
  'Celestial',
  'Deep Speech',
  'Infernal',
  'Primordial',
  'Sylvan',
  'Undercommon',
])

/**
 * On the Rare table too, but a class's own: no "language of your choice"
 * offers either (the SRD: "Druidic and Thieves' Cant are secret languages
 * known by certain classes").
 */
export const SECRET_LANGUAGES = Object.freeze(['Druidic', "Thieves' Cant"])

/** @typedef {'standard' | 'any'} LanguageCategory */
/**
 * @typedef {{ count: number, category: LanguageCategory, suggested: string | null }} LanguageChoice
 * `suggested` is the language the text names first ("Giant or one other
 * language of your choice"): offered first, and the one to take unless it is
 * already known.
 */
/** @typedef {{ fixed: string[], choice: LanguageChoice | null }} LanguageGrant */

/** @type {LanguageGrant} */
const NONE = Object.freeze({ fixed: [], choice: null })

const NUMBER = /** @type {Record<string, number>} */ ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 })

const nameKey = (/** @type {string} */ s) => s.trim().toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ')

/**
 * A language as the tables spell it, whatever its case or apostrophe:
 * `thieves’ cant` → `Thieves' Cant`. A name the tables do not know is
 * trimmed and kept: a homebrew language is a language too.
 *
 * @param {unknown} name
 * @param {readonly string[]} [known] the vault's own language notes, by name
 * @returns {string | null}
 */
export function languageName(name, known = []) {
  if (typeof name !== 'string' || !name.trim()) return null
  const key = nameKey(name)
  const table = [COMMON, ...STANDARD_LANGUAGES, ...RARE_LANGUAGES, ...SECRET_LANGUAGES, ...known]
  return table.find(l => nameKey(l) === key) ?? name.trim().replace(/\s+/g, ' ')
}

/**
 * What a "language of your choice" offers: the Standard and Rare tables (or
 * the Standard only), the vault's own notes of those categories, never a
 * secret language nor Common. Sorted, the suggested one first.
 *
 * @param {LanguageChoice | { category?: LanguageCategory, suggested?: string | null } | null | undefined} choice
 * @param {ReadonlyArray<{ name: string, category?: string | null }>} [notes] the vault's language notes
 * @returns {string[]}
 */
export function languageOptions(choice, notes = []) {
  const category = choice?.category === 'standard' ? 'standard' : 'any'
  const fromNotes = notes
    .filter(n => {
      const c = (n.category ?? '').toLowerCase()
      if (c === 'secret') return false
      return category === 'standard' ? c === 'standard' : c === 'standard' || c === 'rare' || c === 'exotic' || c === ''
    })
    .map(n => n.name)
  const tables = category === 'standard' ? [...STANDARD_LANGUAGES] : [...STANDARD_LANGUAGES, ...RARE_LANGUAGES]
  const secret = new Set(SECRET_LANGUAGES.map(nameKey))
  const seen = new Set([nameKey(COMMON)])
  /** @type {string[]} */
  const out = []
  for (const raw of [...tables, ...fromNotes]) {
    const name = languageName(raw)
    if (!name || seen.has(nameKey(name)) || secret.has(nameKey(name))) continue
    seen.add(nameKey(name))
    out.push(name)
  }
  out.sort((a, b) => a.localeCompare(b))
  const suggested = choice?.suggested ? languageName(choice.suggested) : null
  if (suggested && !secret.has(nameKey(suggested))) {
    return [suggested, ...out.filter(l => nameKey(l) !== nameKey(suggested))]
  }
  return out
}

// --- reading a grant -----------------------------------------------------------

/**
 * A structured `languages` value, or null when it is not one.
 *
 * @param {unknown} value
 * @returns {LanguageGrant | null}
 */
export function structuredLanguageGrant(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = /** @type {{ fixed?: unknown, choose?: unknown }} */ (value)
  const fixed = (Array.isArray(v.fixed) ? v.fixed : [])
    .map(l => languageName(l))
    .filter(/** @returns {l is string} */ l => !!l)
  const c = /** @type {{ count?: unknown, category?: unknown, suggested?: unknown } | null} */ (
    v.choose && typeof v.choose === 'object' ? v.choose : null
  )
  const count = Math.floor(Number(c?.count))
  const choice =
    c && Number.isFinite(count) && count > 0
      ? {
          count,
          category: /** @type {LanguageCategory} */ (c.category === 'standard' ? 'standard' : 'any'),
          suggested: languageName(c.suggested),
        }
      : null
  return fixed.length > 0 || choice ? { fixed, choice } : null
}

/**
 * The fixed languages a list of effects grants.
 *
 * @param {unknown} effects
 * @returns {string[]}
 */
export function languageEffects(effects) {
  if (!Array.isArray(effects)) return []
  /** @type {string[]} */
  const out = []
  for (const item of /** @type {unknown[]} */ (effects)) {
    if (!item || typeof item !== 'object') continue
    const effect = /** @type {{ type?: unknown, language?: unknown }} */ (item)
    if (effect.type !== 'language_proficiency') continue
    const name = languageName(effect.language)
    if (name) out.push(name)
  }
  return out
}

/** Strips the markup a note's prose carries, so a pattern reads words. */
function plain(/** @type {string} */ text) {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\{@\w+ ([^}|]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/[’]/g, "'")
}

const CAP_NAME = String.raw`([A-Z][A-Za-z']*(?: [A-Z][A-Za-z']*){0,2})`
const LEARN = String.raw`(?:learn|know|speak|become fluent in|gain fluency in|can speak, read, and write|learn to speak, read, and write)`

/**
 * What a feature's or feat's text grants. See the module comment for the
 * patterns and what is deliberately not read.
 *
 * @param {unknown} text
 * @param {readonly string[]} [known] language names a fixed grant may name, besides the tables
 * @returns {LanguageGrant}
 */
export function parseLanguageGrant(text, known = []) {
  if (typeof text !== 'string' || !text.trim()) return NONE
  const names = [COMMON, ...STANDARD_LANGUAGES, ...RARE_LANGUAGES, ...SECRET_LANGUAGES, ...known].map(nameKey)
  /** @type {string[]} */
  const fixed = []
  /** @type {LanguageChoice | null} */
  let choice = null

  // A fixed grant under a sub-heading is one option of the feature's when the
  // feature also asks for a pick: Monster Grimoire's "learn one language based
  // on the chart", then a heading per creature type, each "you also learn
  // Sylvan". Those wait here, and are dropped if a choice turns up.
  /** @type {string[]} */
  const underHeading = []
  let headed = false
  for (const sentence of plain(text).split(/(?<=[.!?])\s+|\n+/)) {
    if (/^\s*#{2,6}\s/.test(sentence)) headed = true
    if (!/\byou\b/i.test(sentence) || /^\s*\|/.test(sentence)) continue
    // A language offered instead of another benefit is a choice between
    // benefits, not a grant (Samurai's "Alternatively", Jinnbinder's "one skill
    // or learn one language", Path of the Fractured's "Artisan's Tools of your
    // choice or you know one language").
    if (
      /^\s*alternatively\b/i.test(sentence) ||
      /\b(?:skill|tools?|instrument|gaming set)\b[^.]*?\bor\s+(?:you\s+)?(?:learn|know|gain|become)\b[^.]*\blanguage/i.test(sentence)
    ) {
      continue
    }

    // "Giant or one other language of your choice": one pick, Giant suggested.
    const suggested = new RegExp(
      String.raw`\b${LEARN}\s+${CAP_NAME}\s+or\s+(?:another|one other|a different)\s+language\s+of\s+your\s+choice`,
      'i',
    ).exec(sentence)
    if (suggested && names.includes(nameKey(suggested[1]))) {
      choice = mergeChoice(choice, { count: 1, category: 'any', suggested: languageName(suggested[1]) })
      continue
    }

    // "You know Druidic", "You know Thieves' Cant and one other language…".
    const knows = new RegExp(String.raw`\b[Yy]ou\s+(?:also\s+)?(?:know|learn|speak)\s+${CAP_NAME}`, '').exec(sentence)
    if (knows) {
      // "Thieves' Cant and one" would take the name too far: trim to the
      // longest known name at its start.
      const words = knows[1].split(' ')
      for (let n = words.length; n > 0; n--) {
        const candidate = words.slice(0, n).join(' ')
        if (names.includes(nameKey(candidate)) && nameKey(candidate) !== nameKey(COMMON)) {
          const name = languageName(candidate, known)
          // "Deep Speech or Undercommon" is a choice between two, not a grant.
          const rest = sentence.slice((knows.index ?? 0) + knows[0].length - knows[1].length + candidate.length)
          if (name && !/^\s+or\s/i.test(rest)) {
            const into = headed ? underHeading : fixed
            if (!into.includes(name)) into.push(name)
          }
          break
        }
      }
    }

    // "two languages of your choice", "one other language of your choice",
    // "one language from the language tables", "one language based on the chart".
    const counted = new RegExp(
      String.raw`\b(a|an|one|two|three|four)\s+(?:additional\s+|other\s+|extra\s+|more\s+)?(standard\s+|rare\s+|exotic\s+)?languages?\s+(?:of\s+your\s+choice|from\s+the\s+language\s+tables|based\s+on\b|that\s+you\s+choose)`,
      'i',
    ).exec(sentence)
    if (counted && new RegExp(String.raw`\b${LEARN}\b`, 'i').test(sentence)) {
      const category = /standard/i.test(counted[2] ?? '') ? 'standard' : 'any'
      choice = mergeChoice(choice, { count: NUMBER[counted[1].toLowerCase()] ?? 1, category, suggested: null })
    }
  }
  if (!choice) for (const name of underHeading) if (!fixed.includes(name)) fixed.push(name)
  return fixed.length > 0 || choice ? { fixed, choice } : NONE
}

/**
 * Two choices in one text add up; the wider category wins.
 *
 * @param {LanguageChoice | null} a
 * @param {{ count: number, category: string, suggested: string | null }} b
 * @returns {LanguageChoice}
 */
function mergeChoice(a, b) {
  /** @type {LanguageCategory} */
  const bCategory = b.category === 'standard' ? 'standard' : 'any'
  if (!a) return { count: b.count, category: bCategory, suggested: b.suggested }
  return {
    count: a.count + b.count,
    category: a.category === 'any' || bCategory === 'any' ? 'any' : 'standard',
    suggested: a.suggested ?? b.suggested,
  }
}

/**
 * What one feature grants: its `data.languages`, else its effects, else its
 * text. A feature that is one option of another (`data.optionOf`) grants only
 * when picked, so it is the caller's to leave out.
 *
 * @param {{ name?: unknown, description?: unknown, data?: unknown } | null | undefined} feature
 * @param {readonly string[]} [known]
 * @returns {LanguageGrant}
 */
export function featureLanguageGrant(feature, known = []) {
  if (!feature) return NONE
  const data = /** @type {{ languages?: unknown, effects?: unknown }} */ (
    feature.data && typeof feature.data === 'object' ? feature.data : {}
  )
  const structured = structuredLanguageGrant(data.languages)
  if (structured) return structured
  const effects = languageEffects(data.effects)
  const parsed = parseLanguageGrant(feature.description, known)
  // Effects are fixed grants only; the text may still ask for a pick
  // ("Thieves' Cant and one other language").
  if (effects.length > 0) return { fixed: [...new Set([...effects, ...parsed.fixed])], choice: parsed.choice }
  return parsed
}

/**
 * What one feat grants: its fence's top-level `languages`, its benefits'
 * effects, else its benefits' text.
 *
 * @param {{ languages?: unknown, benefits?: unknown, description?: unknown } | null | undefined} fence
 * @param {readonly string[]} [known]
 * @returns {LanguageGrant}
 */
export function featLanguageGrant(fence, known = []) {
  if (!fence) return NONE
  const structured = structuredLanguageGrant(fence.languages)
  if (structured) return structured
  const benefits = /** @type {Array<{ text?: unknown, effects?: unknown }>} */ (Array.isArray(fence.benefits) ? fence.benefits : [])
  const effects = benefits.flatMap(b => languageEffects(b?.effects))
  const text = benefits.length > 0 ? benefits.map(b => (typeof b?.text === 'string' ? b.text : '')).join('\n') : fence.description
  const parsed = parseLanguageGrant(text, known)
  if (effects.length > 0) return { fixed: [...new Set([...effects, ...parsed.fixed])], choice: parsed.choice }
  return parsed
}

// --- picks -----------------------------------------------------------------------

/** Where a grant's picks are kept in `json.languagePicks`. */
export const languageGrantKey = {
  /** @param {string} featureId */
  feature: featureId => `feature:${featureId}`,
  /** @param {string} featId @param {string} [owner] the `featureChoices` key the feat was taken under */
  feat: (featId, owner) => (owner ? `feat:${featId}@${owner}` : `feat:${featId}`),
}

/**
 * A grant's picks as the json holds them: names only, at most `count`, each
 * known to the tables or the vault, none doubled.
 *
 * @param {unknown} picks
 * @param {LanguageChoice | null} choice
 * @returns {string[]}
 */
export function languagePicksFor(picks, choice) {
  if (!choice || !Array.isArray(picks)) return []
  /** @type {string[]} */
  const out = []
  for (const p of picks) {
    const name = languageName(p)
    if (name && !out.some(o => nameKey(o) === nameKey(name))) out.push(name)
  }
  return out.slice(0, choice.count)
}

/**
 * Every language a list of grants adds, fixed and picked, in order, once.
 *
 * @param {ReadonlyArray<{ key: string, grant: LanguageGrant }>} grants
 * @param {Readonly<Record<string, unknown>> | null | undefined} picks `json.languagePicks`
 * @returns {string[]}
 */
export function grantedLanguages(grants, picks) {
  /** @type {string[]} */
  const out = []
  const add = (/** @type {string} */ l) => {
    if (!out.some(o => nameKey(o) === nameKey(l))) out.push(l)
  }
  for (const { key, grant } of grants) {
    grant.fixed.forEach(add)
    languagePicksFor(picks?.[key], grant.choice).forEach(add)
  }
  return out
}

/** Whether two names are one language: case, spacing and apostrophes aside. */
export const sameLanguage = (/** @type {string} */ a, /** @type {string} */ b) => nameKey(a) === nameKey(b)

/**
 * @typedef {{ key: string, source: string, level: number | null, grant: LanguageGrant }} SourcedLanguageGrant
 * One grant with where it is kept (`key`) and what to call it (`source`,
 * "Thieves' Cant", "Feat: Linguist").
 */

/**
 * The grants of a class's or subclass's feature rows, as the bake and the
 * builder both list them (`featureRows`, the bake's `featureRow`): `id`,
 * `name`, `level`, `description`, `data`. A row that is one option of another
 * (`data.optionOf`) grants only when `chosen` holds its id.
 *
 * @param {ReadonlyArray<{ id?: unknown, name?: unknown, level?: unknown, description?: unknown, data?: unknown }>} rows
 * @param {{ chosen?: ReadonlySet<string>, known?: readonly string[] }} [options]
 * @returns {SourcedLanguageGrant[]}
 */
export function featureLanguageGrants(rows, { chosen = new Set(), known = [] } = {}) {
  /** @type {SourcedLanguageGrant[]} */
  const out = []
  for (const row of rows) {
    if (typeof row?.id !== 'string') continue
    const data = /** @type {{ optionOf?: unknown }} */ (row.data && typeof row.data === 'object' ? row.data : {})
    if (data.optionOf && !chosen.has(row.id)) continue
    const grant = featureLanguageGrant(row, known)
    if (grant.fixed.length === 0 && !grant.choice) continue
    out.push({
      key: languageGrantKey.feature(row.id),
      source: typeof row.name === 'string' ? row.name : row.id,
      level: typeof row.level === 'number' ? row.level : null,
      grant,
    })
  }
  return out
}

/**
 * The grants of the feats a character holds, each once by id.
 *
 * @param {ReadonlyArray<{ id?: unknown, name?: unknown, data?: unknown }>} feats `data` is the feat's fence
 * @param {{ known?: readonly string[] }} [options]
 * @returns {SourcedLanguageGrant[]}
 */
export function featLanguageGrants(feats, { known = [] } = {}) {
  /** @type {SourcedLanguageGrant[]} */
  const out = []
  const seen = new Set()
  for (const feat of feats) {
    if (typeof feat?.id !== 'string' || seen.has(feat.id)) continue
    seen.add(feat.id)
    const grant = featLanguageGrant(/** @type {{ languages?: unknown, benefits?: unknown }} */ (feat.data ?? null), known)
    if (grant.fixed.length === 0 && !grant.choice) continue
    out.push({
      key: languageGrantKey.feat(feat.id),
      source: `Feat: ${typeof feat.name === 'string' ? feat.name : feat.id}`,
      level: null,
      grant,
    })
  }
  return out
}
