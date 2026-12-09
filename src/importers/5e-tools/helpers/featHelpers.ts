/**
 * Pure parsing and normalization helpers for 5etools feat records.
 *
 * No helper in this module performs I/O. The returned structures are consumed
 * by the Markdown builder and are intentionally straightforward to test.
 */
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
 * Converts all prerequisite alternatives into display text.
 *
 * @param value Raw 5etools prerequisite array.
 * @returns Human-readable prerequisite text joined across prerequisite groups.
 */
export function prerequisiteText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .map(item => {
      if (!item || typeof item !== 'object') return ''
      const entry = item as Record<string, unknown>
      const parts: string[] = []
      if (typeof entry.level === 'number') parts.push(`Level ${entry.level}+`)
      if (Array.isArray(entry.ability)) {
        parts.push(
          entry.ability
            .map(requirement => {
              if (!requirement || typeof requirement !== 'object') return ''
              return Object.entries(requirement as Record<string, unknown>)
                .map(([ability, score]) => `${ABILITY_NAMES[ability] ?? ability} ${score}+`)
                .join(' or ')
            })
            .filter(Boolean)
            .join(', '),
        )
      }
      if (entry.spellcasting === true) parts.push('Spellcasting feature')
      for (const key of ['feature', 'race', 'background', 'proficiency', 'special']) {
        const text = prerequisiteValue(entry[key], key === 'feature')
        if (text) parts.push(text)
      }
      return preprocessFeatTags(parts.join(', '))
    })
    .filter(Boolean)
    .join('; ')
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
  const text = value
    .map(item => {
      if (typeof item === 'string') return item
      if (!item || typeof item !== 'object') return ''
      const entry = item as Record<string, unknown>
      return stringValue(entry.name) ?? stringValue(entry.displayName) ?? ''
    })
    .filter(Boolean)
    .join(' or ')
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
