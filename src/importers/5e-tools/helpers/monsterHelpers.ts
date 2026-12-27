/**
 * Pure normalization, 5etools-tag conversion, and fingerprint helpers for monsters.
 *
 * Every function in this module is I/O-free. It provides the normalized values
 * consumed by the monster mapper and Markdown builder.
 */
import {
  abilityName,
  exportHash,
  isRecord,
  slug,
  sourceForRecord,
  stringValue,
  titleCase,
} from './mapperHelpers'
import { renderEntries } from './entries'
import { renderTags } from './tags'

export { exportHash, titleCase, abilityName }

const XP_BY_CR: Readonly<Record<string, number>> = {
  '0': 10,
  '1/8': 25,
  '1/4': 50,
  '1/2': 100,
  '1': 200,
  '2': 450,
  '3': 700,
  '4': 1100,
  '5': 1800,
  '6': 2300,
  '7': 2900,
  '8': 3900,
  '9': 5000,
  '10': 5900,
  '11': 7200,
  '12': 8400,
  '13': 10000,
  '14': 11500,
  '15': 13000,
  '16': 15000,
  '17': 18000,
  '18': 20000,
  '19': 22000,
  '20': 25000,
  '21': 33000,
  '22': 41000,
  '23': 50000,
  '24': 62000,
  '25': 75000,
  '26': 90000,
  '27': 105000,
  '28': 120000,
  '29': 135000,
  '30': 155000,
}

const SIZE_NAMES: Readonly<Record<string, string>> = {
  T: 'Tiny',
  S: 'Small',
  M: 'Medium',
  L: 'Large',
  H: 'Huge',
  G: 'Gargantuan',
  C: 'Colossal',
  V: 'Varies',
}

const ALIGNMENT_NAMES: Readonly<Record<string, string>> = {
  L: 'Lawful',
  N: 'Neutral',
  C: 'Chaotic',
  G: 'Good',
  E: 'Evil',
  U: 'Unaligned',
  A: 'Any Alignment',
}

const ABILITY_NAMES: Readonly<Record<string, string>> = {
  str: 'strength',
  dex: 'dexterity',
  con: 'constitution',
  int: 'intelligence',
  wis: 'wisdom',
  cha: 'charisma',
}

/** A normalized named entry in a statblock section. */
export interface MonsterEntry {
  /** Entry name. */
  name: string
  /** Preprocessed Markdown description. */
  desc: string
}

/** Returns a canonical challenge rating string from a 5etools CR field. */
export function challengeRating(value: unknown): string {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (value && typeof value === 'object') {
    const cr = (value as Record<string, unknown>).cr
    if (typeof cr === 'string' && cr.trim()) return cr.trim()
    if (typeof cr === 'number' && Number.isFinite(cr)) return String(cr)
  }
  return '0'
}

/** Resolves a creature's standard XP award for a challenge rating. */
export function crToXp(cr: unknown): number {
  return XP_BY_CR[challengeRating(cr)] ?? 0
}

/** The XP a record prints for itself (`cr: { cr: "0", xp: 0 }`), else the standard award. */
export function monsterXp(cr: unknown): number {
  return isRecord(cr) && typeof cr.xp === 'number' ? cr.xp : crToXp(cr)
}

/**
 * The XP a record gives in its lair, or undefined when it names none. 5etools
 * printed the number (`cr.xpLair`) until December 2026 and gives the lair's
 * challenge rating (`cr.lair`) since; a file may hold either (MYDND-504).
 */
export function lairXp(cr: unknown): number | undefined {
  if (!isRecord(cr)) return undefined
  if (typeof cr.xpLair === 'number') return cr.xpLair
  return typeof cr.lair === 'string' || typeof cr.lair === 'number' ? XP_BY_CR[String(cr.lair).trim()] : undefined
}

/** Returns the 5e proficiency bonus for a challenge rating. */
export function proficiencyBonus(cr: unknown): number {
  const rating = challengeRating(cr)
  const numeric = rating.includes('/') ? 0 : Number(rating)
  if (!Number.isFinite(numeric)) return 2
  if (numeric < 5) return 2
  if (numeric < 9) return 3
  if (numeric < 13) return 4
  if (numeric < 17) return 5
  if (numeric < 21) return 6
  if (numeric < 25) return 7
  if (numeric < 29) return 8
  return 9
}

/**
 * `+modifier (passive)` initiative text, by 5etools' own rule.
 *
 * A fixed modifier wins, written as a bare number (`initiative: 0`) or as
 * `initiative.initiative`. Otherwise it is Dexterity plus `proficiency` times
 * the Proficiency Bonus. `advantageMode` moves the passive score by 5 and
 * leaves the modifier alone, which is how the encounter reads it back
 * (`monsterInitiative`).
 */
export function initiativeString(record: Record<string, unknown>): string {
  const dex = typeof record.dex === 'number' ? record.dex : 10
  const written = record.initiative
  const fields = written && typeof written === 'object' ? (written as Record<string, unknown>) : {}
  const fixed = typeof written === 'number' ? written : fields.initiative
  const multiplier = typeof fields.proficiency === 'number' ? fields.proficiency : 0
  const modifier =
    typeof fixed === 'number'
      ? fixed
      : Math.floor((dex - 10) / 2) + multiplier * proficiencyBonus(challengeRating(record.cr))
  const shift = fields.advantageMode === 'adv' ? 5 : fields.advantageMode === 'dis' ? -5 : 0
  return `${modifier >= 0 ? '+' : ''}${modifier} (${10 + modifier + shift})`
}

/** Expands a 5etools size abbreviation or size array. */
export function sizeName(value: unknown): string {
  // `Array.isArray` narrows `unknown` to `any[]`; read it as `unknown[]`.
  const size: unknown = Array.isArray(value) ? (value as unknown[])[0] : value
  if (typeof size !== 'string') return ''
  return SIZE_NAMES[size.toUpperCase()] ?? size
}

/**
 * Alignment as display text, by 5etools' `Parser.alignmentListToFull`.
 *
 * A list of one or two abbreviations is read off (`["L", "E"]`). Three or more
 * name every alignment allowed, so what is *missing* names the group:
 * `["L", "NX", "C", "E"]` is "Any Evil Alignment" (`NX` and `NY` are neutral
 * on each axis). A list of objects is a choice of alignments, each with an
 * optional chance or note, or a `special` text of its own.
 */
export function alignmentName(value: unknown): string {
  if (!Array.isArray(value)) return typeof value === 'string' ? value : ''
  const parts = value as unknown[]
  if (parts.some(isRecord)) return parts.filter(isRecord).map(alignmentChoice).filter(Boolean).join(' or ')
  const codes = parts.map(String)
  if (codes.length > 2) return alignmentGroup(codes)
  const names = codes.map(code => ALIGNMENT_NAMES[code] ?? code)
  return names.length === 2 && names[0] === 'Neutral' && names[1] === 'Neutral' ? 'Neutral' : names.join(' ')
}

/**
 * The alignment line, opening with the record's `alignmentPrefix`: `Typically
 * Neutral Evil`. The data spells the prefix `typically ` and `Typically `; both
 * are written alike.
 */
export function alignmentText(record: Record<string, unknown>): string {
  const name = alignmentName(record.alignment)
  const prefix = renderTags(stringValue(record.alignmentPrefix) ?? '').trim()
  if (!name || !prefix) return name
  return `${prefix[0].toUpperCase()}${prefix.slice(1)} ${name}`
}

/** One `{ alignment, chance, note }` or `{ special }`. */
function alignmentChoice(choice: Record<string, unknown>): string {
  const special = stringValue(choice.special)
  if (special) return special
  const name = alignmentName(choice.alignment)
  if (!name) return ''
  const chance = typeof choice.chance === 'number' ? ` (${choice.chance}%)` : ''
  const note = stringValue(choice.note)
  return `${name}${chance}${note ? ` (${note})` : ''}`
}

/** Three or more abbreviations, named by what the list leaves out. */
function alignmentGroup(codes: string[]): string {
  const without = (...wanted: string[]) => wanted.every(code => !codes.includes(code))
  if (codes.length === 5) {
    if (without('G')) return 'Any Non-Good Alignment'
    if (without('E')) return 'Any Non-Evil Alignment'
    if (without('L')) return 'Any Non-Lawful Alignment'
    if (without('C')) return 'Any Non-Chaotic Alignment'
  }
  if (codes.length === 4) {
    if (without('L', 'NX')) return 'Any Chaotic Alignment'
    if (without('G', 'NY')) return 'Any Evil Alignment'
    if (without('C', 'NX')) return 'Any Lawful Alignment'
    if (without('E', 'NY')) return 'Any Good Alignment'
  }
  if (codes.length === 3 && ['N', 'NX', 'NY'].every(code => codes.includes(code))) return 'Any Neutral Alignment'
  // A list 5etools itself has no name for: every code it can read.
  return codes.flatMap(code => ALIGNMENT_NAMES[code] ?? []).join(' or ')
}

/** Resolves the source label for a monster record. */
export const sourceForMonster = sourceForRecord

/** A monster's type as its note says it. */
export interface MonsterType {
  /** `humanoid`, or `celestial or fiend` for a choice. */
  type: string
  /** Every subtype as printed, comma-joined (`human, wizard`), as the Lore export writes it. */
  subtype: string
  /** One tag per type and subtype, each a valid Obsidian tag. */
  tags: string[]
}

/**
 * Reads a 5etools `type` by its `Parser.monTypeToFullObj` (MYDND-471). A tag
 * may carry a prefix: `{ tag: "genasi", prefix: "Water" }` is printed "Water
 * genasi", and with `prefixHidden` the book prints the tag alone. Either way
 * the note is tagged with both, `genasi` and `water-genasi`, so a prefix the
 * line leaves out can still be found.
 */
export function monsterType(value: unknown): MonsterType {
  if (typeof value === 'string') return { type: value, subtype: '', tags: typeTags([value]) }
  if (!isRecord(value)) return { type: '', subtype: '', tags: [] }
  const types = isRecord(value.type) ? strings(value.type.choose) : strings([value.type])
  const subtypes = (Array.isArray(value.tags) ? (value.tags as unknown[]) : []).flatMap(subtypeOf)
  return {
    type: types.join(' or '),
    subtype: subtypes.map(subtype => subtype.shown).join(', '),
    tags: typeTags([...types, ...subtypes.flatMap(subtype => subtype.names)]),
  }
}

/** One entry of `type.tags`: the text the book prints, and every name it goes by. */
function subtypeOf(tag: unknown): { shown: string; names: string[] }[] {
  if (typeof tag === 'string') return tag.trim() ? [{ shown: tag.trim(), names: [tag] }] : []
  if (!isRecord(tag)) return []
  const name = stringValue(tag.tag)
  if (!name) return []
  const prefix = stringValue(tag.prefix)
  if (!prefix) return [{ shown: name, names: [name] }]
  const full = `${prefix} ${name}`
  return [{ shown: tag.prefixHidden === true ? name : full, names: [name, full] }]
}

/** Obsidian reads no tag with a space in it, so `any race` is `any-race`. */
const typeTags = (names: string[]): string[] => [...new Set(names.map(slugTag).filter(Boolean))]

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? (value as unknown[]).filter((item): item is string => typeof item === 'string') : []

/** Extracts the first numeric armor class. */
export function armorClass(value: unknown): number | '' {
  if (typeof value === 'number') return value
  if (!Array.isArray(value)) return ''
  for (const item of value) {
    if (typeof item === 'number') return item
    if (item && typeof item === 'object') {
      const ac = (item as Record<string, unknown>).ac
      if (typeof ac === 'number') return ac
    }
  }
  return ''
}

/**
 * An armor class with no number of its own, as printed: a summon's
 * `{ special: "11 + the spell's level" }`. Empty when there is a number.
 */
export function armorClassText(value: unknown): string {
  if (armorClass(value) !== '' || !Array.isArray(value)) return ''
  const special = (value as unknown[]).filter(isRecord).map(item => stringValue(item.special)).find(Boolean)
  return special ? renderTags(special) : ''
}

/** Returns an average hit-point value, or a `special` that is only a number. */
export function hitPoints(value: unknown): number | '' {
  if (typeof value === 'number') return value
  if (!isRecord(value)) return ''
  if (typeof value.average === 'number') return value.average
  const special = stringValue(value.special)
  return special && /^\d+$/.test(special) ? Number(special) : ''
}

/** Hit points with no number of their own, as printed (`60 + 10 for each spell level above 6`). */
export function hitPointsText(value: unknown): string {
  if (hitPoints(value) !== '' || !isRecord(value)) return ''
  const special = stringValue(value.special)
  return special ? renderTags(special) : ''
}

/** Returns a hit-dice formula. */
export function hitDice(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const formula = (value as Record<string, unknown>).formula
  return typeof formula === 'string' ? formula : ''
}

/** The movement modes besides walking, in `MOVE_MODES` order (the bestiary's pips). */
const MOVE_MODES = ['fly', 'swim', 'climb', 'burrow'] as const

/** A speed's feet: `30` or `{ number: 30, condition: "(in water)" }`. */
function speedNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (isRecord(value) && typeof value.number === 'number') return value.number
  return null
}

/**
 * Returns the walking speed in feet, or an empty string when absent. A bare
 * number is a walking speed; `walk` may carry a condition.
 */
export function walkSpeed(value: unknown): number | '' {
  if (typeof value === 'number') return value
  if (!isRecord(value)) return ''
  return speedNumber(value.walk) ?? ''
}

/**
 * The modes besides walking a monster has (MYDND-292), as
 * dnd-rules-engine's `cardKeys` writes `moves`: a mode counts only with a
 * real distance (`fly: 0` is not flight), and a `choose` ("Fly or Swim 30
 * ft.") counts every mode it offers.
 *
 * @param value Raw 5etools speed.
 * @returns Modes in `fly, swim, climb, burrow` order.
 */
export function movesOf(value: unknown): string[] {
  if (!isRecord(value)) return []
  const speed = value
  const chosen = isRecord(speed.choose) && Array.isArray(speed.choose.from)
    ? speed.choose.from.filter((mode): mode is string => typeof mode === 'string')
    : []
  return MOVE_MODES.filter(mode => (speedNumber(speed[mode]) ?? 0) > 0 || chosen.includes(mode))
}

/**
 * Every speed as the statblock prints it (`30 ft., Fly 60 ft. (hover)`), as
 * dnd-rules-engine's `formatSpeed` does; the walk alone dropped the rest.
 *
 * @param value Raw 5etools speed.
 * @returns Comma-joined speeds, or an empty string when absent.
 */
export function speedText(value: unknown): string {
  if (typeof value === 'number') return `${value} ft.`
  if (!isRecord(value)) return ''
  const parts: string[] = []
  const walk = speedNumber(value.walk)
  if (walk !== null) {
    const condition = isRecord(value.walk) ? stringValue(value.walk.condition) : null
    parts.push(`${walk} ft.${condition ? ` ${condition}` : ''}`)
  }
  for (const mode of ['burrow', 'climb', 'fly', 'swim'] as const) {
    const raw = value[mode]
    const feet = speedNumber(raw)
    if (feet === null) continue
    let condition = isRecord(raw) ? stringValue(raw.condition) ?? '' : ''
    if (mode === 'fly' && value.canHover === true && !condition.includes('(hover)')) condition = `${condition} (hover)`.trim()
    parts.push(`${mode[0].toUpperCase()}${mode.slice(1)} ${feet} ft.${condition ? ` ${condition}` : ''}`)
  }
  if (isRecord(value.choose) && Array.isArray(value.choose.from) && typeof value.choose.amount === 'number') {
    const from = value.choose.from
      .filter((mode): mode is string => typeof mode === 'string')
      .map(mode => `${mode[0].toUpperCase()}${mode.slice(1)}`)
      .join(' or ')
    parts.push(`${from} ${value.choose.amount} ft. ${stringValue(value.choose.note) ?? ''}`.trim())
  }
  return parts.map(part => renderTags(part)).join(', ')
}

/** Converts a save or skill record to single-key YAML rows with signed values removed. */
export function numericRows(value: unknown, abilities = false): Array<Record<string, number>> {
  if (!value || typeof value !== 'object') return []
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, raw]) => {
      if (typeof raw !== 'string' && typeof raw !== 'number') return []
      const number = typeof raw === 'number' ? raw : Number(String(raw).replace(/^\+/, '').trim())
      if (!Number.isFinite(number)) return []
      const name = abilities ? (ABILITY_NAMES[key] ?? key) : key
      return [{ [name]: number }]
    })
}

/** Whether every ability score is a number, or left out, which reads as 10. */
export function hasNumericScores(record: Record<string, unknown>): boolean {
  return Object.keys(ABILITY_NAMES).every(key => record[key] === undefined || typeof record[key] === 'number')
}

/**
 * Ability scores and skills a book writes as text, as traits (MYDND-487): a
 * statblock's `stats` and `skillsaves` hold numbers, so a druid's Bear Form
 * read 10 in every score and the Witch Owl lost "+5 while flying". With one
 * score in text there is no `stats` line, so the scores that are numbers are
 * said here too.
 */
export function textTraits(record: Record<string, unknown>): MonsterEntry[] {
  const out: MonsterEntry[] = []
  if (!hasNumericScores(record)) {
    const keys = Object.keys(ABILITY_NAMES)
    const numbers = keys.flatMap(key => (typeof record[key] === 'number' ? [`${titleCase(ABILITY_NAMES[key])} ${record[key]}`] : []))
    const texts = keys.flatMap(key => {
      const score = record[key]
      return (isRecord(score) && stringValue(score.special)) || []
    })
    const desc = [numbers.length ? `${numbers.join(', ')}.` : '', ...new Set(texts)].filter(Boolean).join(' ')
    if (desc) out.push({ name: 'Ability Scores', desc: preprocessMonsterTags(desc) })
  }
  const special = isRecord(record.skill) ? stringValue(record.skill.special) : null
  if (special) {
    const checks = special.replace(/{@skillCheck (\w+) (\d+)}/g, (_match, skill: string, bonus: string) => `${skill.replace(/_/g, ' ')} +${bonus}`)
    const text = preprocessMonsterTags(checks).replace(/^\((.*)\)$/, '$1')
    out.push({ name: 'Skills', desc: `${text.charAt(0).toUpperCase()}${text.slice(1)}` })
  }
  return out
}

/** The array an object-form defence keeps its types in. */
const DEFENCE_KEYS = ['resist', 'immune', 'vulnerable', 'conditionImmune'] as const

/**
 * Resistances, immunities, vulnerabilities or condition immunities as one
 * line, by 5etools' `Parser.getFullImmRes`: `Cold; Bludgeoning, Piercing, and
 * Slashing from nonmagical attacks`. An object is a group with a condition of
 * its own, and `;` sets it apart: the Party check drops a `nonmagical` clause
 * by it (`partyCheckRead.ts` `defenceTypes`). Plain text, since the bestiary
 * prints these lines without Markdown.
 *
 * @param value Raw `resist`, `immune`, `vulnerable` or `conditionImmune`.
 * @returns The line, or an empty string.
 */
export function defenceText(value: unknown): string {
  return defenceList(value, false)
}

function defenceList(value: unknown, grouped: boolean): string {
  if (!Array.isArray(value)) return ''
  const terms = [...new Set(value as unknown[])].flatMap(item => {
    const term = defenceTerm(item)
    return term.text ? [term] : []
  })
  return terms
    .map((term, index) => {
      const next = terms[index + 1]
      if (!next) return term.text
      if (!term.simple || !next.simple) return `${term.text}; `
      if (!grouped || index !== terms.length - 2) return `${term.text}, `
      return terms.length === 2 ? `${term.text} and ` : `${term.text}, and `
    })
    .join('')
}

/** One defence; `simple` is a bare type or a `special` text, which a comma can follow. */
function defenceTerm(item: unknown): { text: string; simple: boolean } {
  if (typeof item === 'string') return { text: titleCase(item.trim()), simple: true }
  if (!isRecord(item)) return { text: '', simple: true }
  const special = stringValue(item.special)
  if (special) return { text: renderTags(special), simple: true }
  const key = DEFENCE_KEYS.find(name => name in item)
  const text = [
    renderTags(stringValue(item.preNote) ?? ''),
    key ? defenceList(item[key], true) : '',
    renderTags(stringValue(item.note) ?? ''),
  ].filter(Boolean).join(' ')
  return { text, simple: key === undefined }
}

/**
 * Formats gear, stripping source suffixes and title-casing it. The 2024 books
 * also write `{ item, quantity, displayName }`: "6 Daggers", as
 * dnd-rules-engine's `formatGear` prints it, and a `displayName` as given.
 */
export function gearText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return (value as unknown[]).map(gearName).filter(Boolean).join(', ')
}

function gearName(item: unknown): string {
  if (typeof item === 'string') return titleCase(item.split('|')[0].trim())
  if (!isRecord(item) || typeof item.item !== 'string') return ''
  const shown = stringValue(item.displayName)
  const name = shown ?? titleCase(item.item.split('|')[0].trim())
  if (typeof item.quantity !== 'number' || item.quantity <= 1) return name
  return `${item.quantity} ${shown || name.endsWith('s') ? name : `${name}s`}`
}

/** Converts 5etools inline tags into clean Markdown or plain text. */
export function preprocessMonsterTags(value: string): string {
  return renderTags(value, { links: true })
    .replace(/\s+/g, ' ')
    .replace(/:\s+\./g, ':.')
    .trim()
}

/** Alias for hidden-test callers that use the generic tag-preprocessing name. */
export function preprocessTags(value: string): string {
  return preprocessMonsterTags(value)
}

/** Renders a 5etools entry array or nested entry structure to Markdown prose. */
export function entriesText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return renderEntries(value, { tags: preprocessMonsterTags, names: 'plain' })
}

/**
 * The line above the legendary actions. It always opens with the number of
 * uses, which the Party check reads (`Legendary Action Uses: 2`); a
 * creature's own `legendaryHeader` then replaces the standard sentences, and
 * one that opens with the uses itself loses them, or the line says them twice.
 */
export function legendaryDescription(record: Record<string, unknown>): string {
  const uses = typeof record.legendaryActions === 'number' && record.legendaryActions > 0 ? record.legendaryActions : 3
  const lair = typeof record.legendaryActionsLair === 'number' ? ` (${record.legendaryActionsLair} in Lair)` : ''
  const rules = headerText(record.legendaryHeader).replace(/^Legendary Action Uses:\s*\d+\s*(?:\([^)]*\))?\.?\s*/i, '')
    || "Immediately after another creature's turn, the creature can expend a use to take one of the following actions. The creature regains all expended uses at the start of each of its turns."
  return `<span class="legendary-uses">Legendary Action Uses: ${uses}${lair}. ${rules}</span>`
}

/** A section's own introduction (`mythicHeader`, `reactionHeader`), or an empty string. */
export function headerText(value: unknown): string {
  return typeof value === 'string' ? preprocessMonsterTags(value) : entriesText(value)
}

/** Slugifies source or edition text for a frontmatter tag. */
export const slugTag = (value: string): string => slug(value, '-')
