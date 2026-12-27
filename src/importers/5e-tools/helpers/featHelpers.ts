/**
 * Pure parsing and normalization helpers for 5etools feat records.
 *
 * No helper in this module performs I/O. The returned structures are consumed
 * by the Markdown builder and are intentionally straightforward to test.
 */
import type { Edition } from './edition'
import {
  ABILITY_NAMES,
  exportHash,
  isRecord,
  slug as genericSlug,
  sourceForRecord,
  stringValue,
} from './mapperHelpers'
import { renderEntries } from './entries'
import { proseEffects, type FeatGrant } from './featGrants'
import { renderTags } from './tags'

export { exportHash, sourceForRecord }

/** A structured benefit rendered in a feat's body and `vault-feat` fence. */
export interface FeatBenefit {
  /** Stable key used by the feat effects and catalog readers. */
  key: string
  /** Optional human-readable benefit heading. */
  name?: string
  /** Plain or multiline benefit text. */
  text: string
  /** Optional structured effects associated with the benefit. */
  effects?: Record<string, unknown>[]
}

/** Ability-score increase information derived from a feat's `ability` field. */
export interface AbilityIncrease {
  /** Ability abbreviations exposed in the frontmatter `abilities` list. */
  options: string[]
  /** Synthetic benefit describing the increase. */
  benefit: FeatBenefit
}

/** Input accepted by the Markdown builder after helper normalization. */
export interface FeatMarkdownData {
  /** Feat display name. */
  name: string
  /** Full source or edition label. */
  source: string
  edition: Edition
  /** Normalized feat kind. */
  kind: string
  /** Formatted prerequisite text, or an empty string. */
  prerequisite: string
  /** Benefits to render in the body and fence. */
  benefits: FeatBenefit[]
  /** Optional ability increase metadata. */
  abilityIncrease: AbilityIncrease | null
  /** The class a replacement fighting style belongs to, for the builder's style picks. */
  prerequisiteClass: string | null
}

/**
 * The class a replacement fighting style is offered to (MYDND-292), as
 * dnd-rules-engine's `replacementStyleClass` reads it from the prerequisite's
 * summary: `When Gaining the Level 2 Paladin "Fighting Style" Feature`. Only a
 * replacement style (`FS:P`, `FS:R`) has one; `fightingStyleFeats` is the only
 * reader, and it reads it as "this class's style".
 *
 * @param record Raw 5etools feat record.
 * @returns The class name, or null.
 */
export function prerequisiteClassOf(record: Record<string, unknown>): string | null {
  if (record.category !== 'FS:P' && record.category !== 'FS:R') return null
  const prerequisites: unknown[] = Array.isArray(record.prerequisite) ? record.prerequisite : []
  for (const entry of prerequisites) {
    const summary = isRecord(entry) ? entry.otherSummary : null
    const text = isRecord(summary) ? summary.entry : null
    const match = typeof text === 'string' ? /\bLevel \d+ (.+?) "Fighting Style" Feature\b/.exec(text) : null
    if (match) return match[1].trim()
  }
  return null
}

/**
 * Puts each grant on a benefit (MYDND-292): the first named benefit whose text
 * mentions it, else the first named one that is not the ability increase,
 * else the first benefit. A feat with no named benefit is one benefit.
 *
 * @param benefits The feat's benefits, ability increase first when it has one.
 * @param grants The record's fixed grants (`featGrants`).
 * @returns The benefits with the grants added to their `effects`.
 */
export function withGrants(benefits: FeatBenefit[], grants: readonly FeatGrant[]): FeatBenefit[] {
  if (grants.length === 0) return benefits
  const out = benefits.map(benefit => ({ ...benefit, ...(benefit.effects ? { effects: [...benefit.effects] } : {}) }))
  const named = out.filter(benefit => benefit.name)
  const listed = named.length > 0 ? named : out
  const fallback = listed.find(benefit => benefit.key !== 'ability_score_increase') ?? listed[0]
  for (const grant of grants) {
    const home = listed.find(benefit => grant.mentions.some(word => benefit.text.toLowerCase().includes(word))) ?? fallback
    home.effects = [...(home.effects ?? []), grant.effect]
  }
  return out
}

const FEAT_KINDS: Readonly<Record<string, string>> = {
  G: 'general',
  O: 'origin',
  D: 'dragonmark',
  EB: 'epic_boon',
  DG: 'dark_gift',
  FS: 'fighting_style',
  // A replacement fighting style (MYDND-292): a Paladin's or a Ranger's, read
  // as the kind `fs:p` until then, which no page lists.
  'FS:P': 'fighting_style',
  'FS:R': 'fighting_style',
}

/**
 * Maps a 5etools category abbreviation to the repository's feat kind.
 *
 * @param value Raw category value such as `G`, `O`, or `FS`.
 * @returns Canonical kind text, with a normalized fallback for unknown codes.
 */
export function featKind(value: unknown): string {
  const category = stringValue(value) ?? ''
  return (FEAT_KINDS[category] ?? category.toLowerCase()) || 'general'
}

/**
 * Generates the flat tags used to classify a feat note.
 *
 * @param kind Canonical feat kind.
 * @param source Canonical source or edition label.
 * @returns Ordered tags beginning with the general feat tag.
 */
export function featTags(kind: string, _source: string): string[] {
  return ['feat', `feat/${kind.replaceAll(' ', '-')}`]
}

/**
 * Converts feat prose's 5etools tags, linking references as wiki links.
 *
 * @param value Raw feat prose.
 * @returns Markdown text with every tag resolved.
 */
export function preprocessFeatTags(value: string): string {
  return renderTags(value, { links: true })
}

/**
 * Converts all 5etools inline tags into readable text, without links.
 *
 * @param value Raw 5etools prose.
 * @returns Markdown-safe human-readable prose.
 */
export function preprocessTags(value: string): string {
  return renderTags(value)
}

/**
 * One requirement inside a prerequisite entry: its rendered text and, for an
 * ability score, the scores, so alternatives can merge into one clause.
 */
interface PrerequisitePart {
  text: string
  abilities?: { name: string; score: string }[]
}

/** One prerequisite entry: its parts, and whether it holds a key not read. */
interface PrerequisiteAlternative {
  parts: PrerequisitePart[]
  /** A key `prerequisiteParts` does not read (`other`, `campaign`, …) was dropped. */
  partial: boolean
}

/**
 * The prerequisite keys `prerequisiteParts` reads. `campaign` is read and
 * says nothing (MYDND-354): the setting is not a character's requirement, and
 * the engine prints nothing for it either. `exclusiveFeatCategory` and
 * `featCategory` stay unread: they do ask something, and the engine prints
 * nothing for them.
 */
const READ_PREREQUISITE_KEYS = new Set([
  'level', 'ability', 'race', 'feature', 'proficiency', 'spellcasting', 'spellcastingFeature',
  'spellcasting2020', 'feat', 'background', 'other', 'otherSummary', 'special', 'campaign',
])

/**
 * "A", "A or B", "A, B, or C".
 *
 * @param items The alternatives.
 * @returns Them joined with "or".
 */
function joinOr(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} or ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, or ${items[items.length - 1]}`
}

/**
 * "Strength or Dexterity 13+", or "Strength 13+ or Dexterity 15+" when the
 * scores differ.
 *
 * @param abilities The alternative scores.
 * @returns One ability clause.
 */
function abilityText(abilities: readonly { name: string; score: string }[]): string {
  const scores = new Set(abilities.map(ability => ability.score))
  if (scores.size === 1) return `${joinOr(abilities.map(ability => ability.name))} ${abilities[0].score}+`
  return joinOr(abilities.map(ability => `${ability.name} ${ability.score}+`))
}

/**
 * One entry of a feat's prerequisite array, as the parts it requires together.
 *
 * @param entry One prerequisite entry.
 * @returns Its parts, each already rendered, and whether a key was left unread.
 */
function prerequisiteAlternative(entry: Record<string, unknown>): PrerequisiteAlternative {
  return {
    parts: prerequisiteParts(entry),
    partial: Object.keys(entry).some(key => !READ_PREREQUISITE_KEYS.has(key)),
  }
}

/**
 * "Elf", with its first letter capitalised, as the engine writes a race.
 *
 * @param value Text.
 * @returns It with a capital first letter.
 */
function capitalised(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`
}

/**
 * One proficiency a prerequisite asks, as dnd-rules-engine's
 * `proficiencyText` writes it: `{armor: "medium"}` is "Proficiency with
 * medium armor" (MYDND-354).
 *
 * @param kind The proficiency's key: `armor`, `weapon`, `skill`, …
 * @param value Its name, or names (alternatives).
 * @returns The rendered requirement.
 */
function proficiencyText(kind: string, value: unknown): string {
  const names = (Array.isArray(value) ? value : [value]).map(name => String(name).split('|')[0])
  switch (kind) {
    case 'armor':
      return `Proficiency with ${joinOr(names.map(name => (name === 'shield' ? 'shields' : `${name} armor`)))}`
    case 'weapon':
    case 'weaponGroup':
      return `Proficiency with ${joinOr(names.map(name => `${name} weapons`))}`
    case 'skill':
      return `Proficiency in ${joinOr(names.map(name => name.replace(/\b\w/g, letter => letter.toUpperCase())))}`
    case 'tool':
      return `Proficiency with ${joinOr(names)}`
    default:
      return `Proficiency with ${joinOr(names)} ${kind}`
  }
}

/**
 * A feat's `proficiency` prerequisite array, mirroring dnd-rules-engine's
 * `proficienciesText` (MYDND-363): separate objects in the array are
 * alternatives (OR), while multiple keys inside one object are required
 * together (AND). When every object asks for a single key of the same kind
 * (Inscription Adept's three tools), collapse them into one `proficiencyText`.
 *
 * @param list Raw `proficiency` array from one prerequisite entry.
 * @returns The rendered proficiency requirement, or an empty string.
 */
function proficienciesText(list: readonly unknown[]): string {
  const entries = list
    .filter(isRecord)
    .map(proficiency => Object.entries(proficiency))
    .filter(pairs => pairs.length > 0)
  if (entries.length === 0) return ''
  if (entries.every(pairs => pairs.length === 1) && new Set(entries.map(pairs => pairs[0][0])).size === 1) {
    const kind = entries[0][0][0]
    const values: unknown[] = entries.flatMap(pairs => {
      const value = pairs[0][1]
      return Array.isArray(value) ? (value as unknown[]) : [value]
    })
    return proficiencyText(kind, values)
  }
  return joinOr(entries.map(pairs => pairs.map(([kind, value]) => proficiencyText(kind, value)).join(' and ')))
}

/**
 * The parts one prerequisite entry requires together, in the order and the
 * words of dnd-rules-engine's `featPrerequisiteParts` (MYDND-354, MYDND-363):
 * change one, change the other.
 *
 * @param entry One prerequisite entry.
 * @returns Its parts, each already rendered.
 */
function prerequisiteParts(entry: Record<string, unknown>): PrerequisitePart[] {
  const parts: PrerequisitePart[] = []
  if (typeof entry.level === 'number' && entry.level) parts.push({ text: `Level ${entry.level}+` })
  else if (isRecord(entry.level)) {
    // Dragonlance's `{level: 1, class: {name: "Sorcerer"}}`: that class's level, not any.
    const className = isRecord(entry.level.class) ? stringValue(entry.level.class.name) : undefined
    parts.push({ text: className ? `Level ${String(entry.level.level)} ${className}` : `Level ${String(entry.level.level)}+` })
  }
  if (Array.isArray(entry.ability)) {
    // Each object, and each key in one, is an alternative (MYDND-351):
    // `[{str:13},{dex:13}]` is "Strength or Dexterity 13+", not both.
    const abilities: { name: string; score: string }[] = []
    for (const requirement of entry.ability) {
      if (!isRecord(requirement)) continue
      for (const [ability, score] of Object.entries(requirement)) {
        abilities.push({ name: ABILITY_NAMES[ability] ?? ability, score: String(score) })
      }
    }
    if (abilities.length > 0) parts.push({ text: abilityText(abilities), abilities })
  }
  if (Array.isArray(entry.race)) {
    // A string is this importer's own shorthand; 5etools writes `{name, displayEntry, subrace}`.
    const races = entry.race
      .map(race => {
        if (typeof race === 'string') return race ? capitalised(race) : ''
        if (!isRecord(race)) return ''
        // Keep `displayEntry` verbatim ("a Small race"); only capitalise bare `name` (MYDND-363).
        const display = stringValue(race.displayEntry)
        const name = stringValue(race.name)
        const base = display ?? (name ? capitalised(name) : '')
        if (!base) return ''
        const subrace = stringValue(race.subrace)
        return subrace ? `${base} (${subrace})` : base
      })
      .filter(Boolean)
    if (races.length > 0) parts.push({ text: preprocessFeatTags(joinOr(races)) })
  }
  const feature = prerequisiteValue(entry.feature, true)
  if (feature) parts.push({ text: preprocessFeatTags(feature) })
  if (Array.isArray(entry.proficiency)) {
    const text = proficienciesText(entry.proficiency)
    if (text) parts.push({ text: preprocessFeatTags(text) })
  }
  if (entry.spellcastingFeature || entry.spellcasting2020) {
    parts.push({ text: 'Spellcasting or Pact Magic feature' })
  } else if (entry.spellcasting) {
    // 2014 `spellcasting: true` is "The ability to cast at least one spell" (PHB),
    // distinct from the 2024 class-feature gate (MYDND-363).
    parts.push({ text: 'The ability to cast at least one spell' })
  }
  if (Array.isArray(entry.feat)) {
    // `spellfire spark|frhof`: the name is the first segment, as the engine writes it.
    const feats = entry.feat
      .filter((feat): feat is string => typeof feat === 'string')
      .map(feat => feat.split('|')[0])
      .filter(Boolean)
      .map(name => `${name.charAt(0).toUpperCase()}${name.slice(1)} feat`)
    if (feats.length > 0) parts.push({ text: preprocessFeatTags(joinOr(feats)) })
  }
  if (Array.isArray(entry.background)) {
    const backgrounds = entry.background
      .map(background => (typeof background === 'string' ? background : isRecord(background) ? stringValue(background.name) ?? stringValue(background.displayEntry) ?? '' : ''))
      .filter(Boolean)
      .map(name => `${name} background`)
    if (backgrounds.length > 0) parts.push({ text: preprocessFeatTags(joinOr(backgrounds)) })
  }
  // Aberrant Dragonmark's "No other dragonmark".
  if (typeof entry.other === 'string' && entry.other) parts.push({ text: preprocessFeatTags(entry.other) })
  // A replacement fighting style's `{entry: 'When Gaining the Level 2 Paladin …', entrySummary}`.
  const summary = isRecord(entry.otherSummary)
    ? stringValue(entry.otherSummary.entry) ?? stringValue(entry.otherSummary.entrySummary)
    : stringValue(entry.otherSummary)
  if (summary) parts.push({ text: preprocessFeatTags(summary) })
  // Not the engine's: no 5etools feat has one, but a homebrew file may.
  const special = prerequisiteValue(entry.special, false)
  if (special) parts.push({ text: preprocessFeatTags(special) })
  return parts
}

/**
 * The alternatives as one line, as dnd-rules-engine's
 * `joinPrerequisiteAlternatives` writes them on `export:lore` (MYDND-346,
 * mirrored here by MYDND-351): change one, change the other.
 *
 * What every alternative shares comes first, and only what differs is joined
 * with "or". Athlete's `[{level:4, ability:[{str:13}]}, {level:4,
 * ability:[{dex:13}]}]` reads "Level 4+, Strength or Dexterity 13+", not
 * "Level 4+, Strength 13+; Level 4+, Dexterity 13+". An alternative of several
 * parts is joined with "; or", so its own commas stay inside it.
 *
 * @param alternatives Each entry's parts, and whether it held a key left unread.
 * @returns The prerequisite line, or an empty string.
 */
function joinPrerequisiteAlternatives(alternatives: readonly PrerequisiteAlternative[]): string {
  const read = alternatives
    .map(({ parts, partial }) => ({
      parts: parts.filter((part, i) => part.text && parts.findIndex(other => other.text === part.text) === i),
      partial,
    }))
    .filter(({ parts }) => parts.length > 0)
  const alts = read.map(({ parts }) => parts)
  if (alts.length === 0) return ''
  if (alts.length === 1) return alts[0].map(part => part.text).join(', ')

  const shared = alts[0].filter(part => alts.every(alt => alt.some(other => other.text === part.text)))
  const sharedText = new Set(shared.map(part => part.text))
  const head = shared.map(part => part.text)
  const remaining = read.map(({ parts, partial }) => ({ parts: parts.filter(part => !sharedText.has(part.text)), partial }))

  // One alternative asks for nothing past the shared parts: those are the
  // requirement. Not when it held a key left unread: Spellfire Adept's
  // `{level: 4, feat: [...]}` read without its feat would make the line
  // easier than the book's.
  if (remaining.some(({ parts, partial }) => parts.length === 0 && !partial)) return head.join(', ')
  const rest = remaining.map(({ parts }) => parts).filter(parts => parts.length > 0)
  if (rest.length === 0) return head.join(', ')

  let tail: string
  if (rest.every(parts => parts.length === 1 && parts[0].abilities)) {
    tail = abilityText(rest.flatMap(parts => parts[0].abilities ?? []))
  } else if (rest.every(parts => parts.length === 1)) {
    tail = joinOr([...new Set(rest.map(parts => parts[0].text))])
  } else {
    tail = rest.map(parts => parts.map(part => part.text).join(', ')).join('; or ')
  }
  return [...head, tail].join(', ')
}

/**
 * Converts all prerequisite alternatives into display text.
 *
 * @param value Raw 5etools prerequisite array: any one entry suffices, and
 *   every part of an entry is required.
 * @returns Human-readable prerequisite text.
 */
export function prerequisiteText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return joinPrerequisiteAlternatives(value.filter(isRecord).map(prerequisiteAlternative))
}

/**
 * Builds the benefit list, including a synthetic ability-score benefit.
 *
 * @param entries Raw feat entries containing strings, entry groups, or lists.
 * @param abilityIncrease Optional ability increase derived from the record.
 * @returns Ordered benefits suitable for body and fence rendering.
 */
export function benefitsFromEntries(
  entries: unknown,
  abilityIncrease: AbilityIncrease | null,
): FeatBenefit[] {
  const values = Array.isArray(entries) ? entries : []
  const overview: string[] = []
  const benefits: FeatBenefit[] = []
  for (const entry of values) {
    if (typeof entry === 'string') overview.push(preprocessFeatTags(entry))
    else if (isEntry(entry)) {
      const text = textFromEntries(entry.entries)
      if (entry.name) {
        const name = preprocessFeatTags(entry.name)
        benefits.push({ key: slug(name), name, text })
      }
      else overview.push(text)
    } else overview.push(textFromEntries(entry))
  }
  if (overview.length > 0) benefits.unshift({ key: 'overview', text: overview.join('\n\n') })
  if (benefits.length === 0) benefits.push({ key: 'overview', text: '' })

  // What a feat states only in prose (`proseEffects`): Tough, Alert, Speedy.
  for (const benefit of benefits) {
    const effects = proseEffects(benefit.text)
    if (effects.length > 0) benefit.effects = effects
  }

  if (abilityIncrease) benefits.unshift(abilityIncrease.benefit)
  return benefits
}

/**
 * Converts a 5etools ability field into selectable ability metadata and text.
 *
 * @param value Raw `ability` array from a feat record.
 * @returns Ability options and a synthetic benefit, or null when absent.
 */
export function abilityIncreaseFromRecord(value: unknown): AbilityIncrease | null {
  if (!Array.isArray(value)) return null
  const options: string[] = []
  let amount = 1
  let count = 1
  let max = 20
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (typeof entry.max === 'number' && Number.isFinite(entry.max)) {
      max = entry.max
    }
    if (entry.choose && typeof entry.choose === 'object') {
      const choose = entry.choose as Record<string, unknown>
      if (Array.isArray(choose.from)) options.push(...choose.from.filter((option): option is string => typeof option === 'string'))
      if (typeof choose.amount === 'number') amount = choose.amount
      if (typeof choose.count === 'number') count = choose.count
      continue
    }
    for (const [ability, rawAmount] of Object.entries(entry)) {
      if (ability === 'max' || typeof rawAmount !== 'number') continue
      options.push(ability)
      amount = rawAmount
    }
  }
  const uniqueOptions = [...new Set(options)]
  if (uniqueOptions.length === 0) return null
  const names = uniqueOptions.map(option => ABILITY_NAMES[option] ?? option)
  const target = names.length > 1 ? names.join(' or ') : names[0]
  const subject = count > 1 ? `${count} ability scores of your choice` : `${target} score`
  return {
    options: uniqueOptions,
    benefit: {
      key: 'ability_score_increase',
      name: 'Ability Score Increase',
      text: `Increase ${subject} by ${amount}, to a maximum of ${max}.`,
      effects: [{ type: 'ability_score_choice', options: uniqueOptions, amount, max }],
    },
  }
}

/**
 * Converts nested entry arrays to paragraphs or Markdown list items.
 *
 * @param entries Raw nested 5etools entries.
 * @returns Ordered text preserving list structure.
 */
function textFromEntries(entries: unknown): string {
  return renderEntries(entries, { tags: preprocessFeatTags, names: 'bold' })
}

/**
 * Extracts a prerequisite value, optionally adding the feature suffix.
 *
 * @param value Raw prerequisite value.
 * @param feature Whether this value represents a named feature.
 * @returns Normalized prerequisite value.
 */
function prerequisiteValue(value: unknown, feature: boolean): string {
  if (typeof value === 'string') return feature ? `${value} feature` : value
  if (!Array.isArray(value)) return ''
  const text = joinOr(value
    .map(item => {
      if (typeof item === 'string') return item
      if (!item || typeof item !== 'object') return ''
      const entry = item as Record<string, unknown>
      return stringValue(entry.name) ?? stringValue(entry.displayName) ?? ''
    })
    .filter(Boolean))
  return feature && text ? `${text} feature` : text
}

/**
 * Serializes one value into a stable benefit key.
 *
 * @param value Benefit heading.
 * @returns Lowercase underscore-separated key.
 */
function slug(value: string): string {
  return genericSlug(value, '_') || 'benefit'
}

/**
 * Checks whether a value is a named or unnamed entries node.
 *
 * @param value Unknown raw entry.
 * @returns True when the value contains an entries array.
 */
function isEntry(value: unknown): value is { name?: string; entries: unknown } {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).entries))
}
