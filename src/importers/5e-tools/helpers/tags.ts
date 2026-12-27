/**
 * The one 5etools inline-tag converter (MYDND-291).
 *
 * 5etools prose carries `{@tag body}` markup: references (`{@spell fireball|XPHB}`),
 * dice (`{@damage 2d6}`), attack and save labels (`{@atkr m}`, `{@actSave dex}`),
 * formatting (`{@b text}`) and navigation (`{@filter …}`, `{@book …}`). Every
 * mapper used to carry its own partial copy of this; each now calls
 * {@link renderTags} with its link policy and keeps only its own whitespace rule.
 *
 * Tags nest (`{@b {@spell fireball}}`), so the converter rewrites the innermost
 * tag first and repeats until none is left. A tag it does not know keeps its
 * first segment, which is the readable text for every unlisted 5etools tag.
 *
 * Pure: no Obsidian, no vault.
 */
import { abilityName, fiveEToolsTagLink, LINK_TAG_FOLDERS } from './mapperHelpers'

/** How {@link renderTags} treats reference tags. */
export interface TagOptions {
  /**
   * Turn `{@spell}`, `{@condition}`, `{@creature}`, `{@feat}`, `{@variantrule}`
   * and `{@item}` into wiki links (`[[spells/fireball|fireball]]`) instead of
   * plain text. Feats and monsters link; spells and items do not. A list
   * links only those tags: class and subclass prose links `condition`, as
   * the exporter writes it (MYDND-333).
   */
  links?: boolean | readonly string[]
}

/** The innermost tag: no `{` or `}` inside its body. */
const INNERMOST_TAG = /\{@(\w+)(?:\s+([^{}]*))?\}/g

/**
 * Reference tags and the `|`-segment that carries their display text.
 * `{@spell fireball|XPHB|the spell}` shows "the spell"; without a display
 * segment the first one (the name) is shown.
 */
const REFERENCE_DISPLAY_SEGMENT: Readonly<Record<string, number>> = {
  action: 2,
  background: 2,
  boon: 2,
  card: 3,
  charoption: 2,
  class: 2,
  classfeature: 5,
  condition: 2,
  creature: 2,
  cult: 2,
  deck: 2,
  deity: 3,
  disease: 2,
  facility: 2,
  feat: 2,
  hazard: 2,
  item: 2,
  itemmastery: 2,
  itemproperty: 2,
  language: 2,
  legroup: 2,
  object: 2,
  optfeature: 2,
  psionic: 2,
  race: 2,
  recipe: 2,
  reward: 2,
  sense: 2,
  skill: 2,
  species: 2,
  spell: 2,
  status: 2,
  subclass: 4,
  subclassfeature: 7,
  table: 2,
  trap: 2,
  variantrule: 2,
  vehicle: 2,
  vehupgrade: 2,
}

/** Attack-roll labels, keyed by the `{@atk}` / `{@atkr}` body. */
const ATTACK_LABELS: Readonly<Record<string, string>> = {
  m: 'Melee Attack Roll:',
  r: 'Ranged Attack Roll:',
  'm,r': 'Melee or Ranged Attack Roll:',
  mw: 'Melee Attack Roll:',
  ms: 'Melee Attack Roll:',
  rw: 'Ranged Attack Roll:',
  rs: 'Ranged Attack Roll:',
  'mw,rw': 'Melee or Ranged Attack Roll:',
  'ms,rs': 'Melee or Ranged Attack Roll:',
}

/**
 * Converts every 5etools inline tag in a string to Markdown or plain text.
 *
 * @param value Raw 5etools prose.
 * @param options Link policy.
 * @returns The prose with no `{@…}` markup left.
 */
export function renderTags(value: string, options: TagOptions = {}): string {
  let result = value
  for (let pass = 0; pass < 20 && result.includes('{@'); pass += 1) {
    const next = result.replace(INNERMOST_TAG, (_match, tag: string, body: string | undefined) =>
      convertTag(tag, (body ?? '').trim(), options))
    if (next === result) break
    result = next
  }
  return result
}

/**
 * Converts one innermost tag.
 *
 * @param tag Tag name without `@`, as written.
 * @param body Everything after the tag name, trimmed.
 * @param options Link policy.
 * @returns Replacement text.
 */
function convertTag(tag: string, body: string, options: TagOptions): string {
  const key = tag.toLowerCase()
  const segments = body.split('|').map(segment => segment.trim())
  const first = segments[0] ?? ''

  switch (key) {
    case 'b':
    case 'bold':
      return body ? `**${body}**` : ''
    case 'i':
    case 'italic':
      return body ? `*${body}*` : ''
    case 's':
    case 'strike':
      return body ? `~~${body}~~` : ''
    case 'code':
      return body ? `\`${body}\`` : ''
    case 'u':
    case 'underline':
    case 'sup':
    case 'sub':
    case 'kbd':
    case 'highlight':
    case 'comic':
    case 'note':
      return body
    case 'h':
      return '*Hit:* '
    case 'm':
      return '*Miss:* '
    case 'hom':
      return '*Hit or Miss:* '
    case 'atk':
    case 'atkr': {
      const label = ATTACK_LABELS[normaliseAttack(body)]
      return label ? `*${label}*` : ''
    }
    case 'actsave':
      return `*${abilityName(first)} Saving Throw:*`
    case 'actsavefail':
      return '*Failure:*'
    case 'actsavesuccess':
      return '*Success:*'
    case 'actsavesuccessorfail':
      return '*Failure or Success:*'
    case 'acttrigger':
      return '*Trigger:*'
    case 'actresponse':
      return '*Response:*'
    case 'recharge':
      return recharge(first)
    case 'dc':
      return first ? `DC ${segments[1] || first}` : ''
    case 'hit':
    case 'd20':
      return segments[1] || signed(first)
    case 'skillcheck':
    case 'savingthrow':
      return segments[1] || signed(first.split(/\s+/).pop() ?? '')
    case 'damage':
    case 'dice':
    case 'autodice':
    case 'hityourspellattack':
      return segments[1] || first
    case 'scaledamage':
    case 'scaledice':
      return segments[3] || segments[2] || first
    case 'chance':
      return segments[1] || (first ? `${first}%` : '')
    case 'coinflip':
      return segments[0] || 'flip a coin'
    case 'link':
      return /^https?:\/\//i.test(segments[1] ?? '') ? `[${first}](${segments[1]})` : first
  }

  const displayAt = REFERENCE_DISPLAY_SEGMENT[key]
  if (displayAt === undefined) return first
  const links = Array.isArray(options.links) ? options.links.includes(key) : options.links === true
  if (links && (key === 'item' || key in LINK_TAG_FOLDERS)) return fiveEToolsTagLink(key, body)
  return segments[displayAt] || first
}

/**
 * Normalises an attack body (`mw,rw`, `m, r`, `rw,mw`) to the label table's key.
 */
function normaliseAttack(body: string): string {
  const parts = body.toLowerCase().split(',').map(part => part.trim()).filter(Boolean)
  return parts.sort((left, right) => (left.startsWith('m') ? -1 : 1) - (right.startsWith('m') ? -1 : 1)).join(',')
}

/**
 * `{@recharge}` is "Recharge 6"; `{@recharge 5}` is "Recharge 5–6".
 */
function recharge(value: string): string {
  const number = Number.parseInt(value, 10)
  if (!Number.isFinite(number) || number >= 6) return '(Recharge 6)'
  return `(Recharge ${number}–6)`
}

/**
 * Prefixes a bare number with `+`; leaves signed numbers and text alone.
 */
function signed(value: string): string {
  return /^\d/.test(value) ? `+${value}` : value
}

/**
 * A copy of `value` with the tags in every string rendered to plain text,
 * however deep, and no wiki links: for 5etools' own arrays kept in a fence
 * (MYDND-472, MYDND-489). A string with no tag is returned as it is.
 */
export function renderNestedTags(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.includes('{@') ? renderTags(value, { links: false }).replace(/[ \t]+/g, ' ').trim() : value
  }
  if (Array.isArray(value)) return value.map(renderNestedTags)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, renderNestedTags(nested)]))
}
