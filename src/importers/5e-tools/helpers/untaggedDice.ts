
import { isRecord } from './mapperHelpers'
import { CANTRIP_TIERS, TYPES, normaliseDice, typesIn } from './spellDice'

/** Spells whose own text names dice, and the cast does not deal them. */
const NOT_THE_CASTS = new Set([
  'Boneless', // the target's own, for ending in too small a space
  'Phantasmal Charger', // the mount's Hooves
  'Summon Legion', // a raised Undead's explosion
])

const TAGGED = /\{@(?:damage|dice|scaledamage|scaledice) /
/** Where the spell's own text stops: at a stat block, "AC 11 + the spell's level". */
const NOT_ITS_TEXT = /\bAC\}? \d+ \+ the spell's level\b/
const HIGHER = /\b(?:Using a Higher-Level Spell Slot|At Higher Levels|Cantrip Upgrade)\./
const DICE = '\\d+d\\d+(?: ?\\+ ?\\d+(?!d))?'

/** Every paragraph of nested entries, in order. */
function paragraphs(entry: unknown): string[] {
  if (typeof entry === 'string') return [entry]
  if (Array.isArray(entry)) return entry.flatMap(paragraphs)
  return isRecord(entry) ? [...paragraphs(entry.entries), ...paragraphs(entry.items)] : []
}

/** The spell's own text, one paragraph a line, with its broken words mended. */
function ownText(entries: unknown): string {
  const text = paragraphs(entries)
    .map(p => p.replace(/\s+/g, ' ').replace(/([a-z])- ([a-z])/g, '$1$2'))
    .join('\n')
  return text.slice(0, NOT_ITS_TEXT.exec(text)?.index)
}

/** Tags the dice that are damage. What the caster pays (Sanguine Shield) is none. */
function tagDamage(text: string): string {
  return text
    // "4d6 Cold damage and 3d6 Piercing on a failed save" (Magnetite Shard).
    .replace(new RegExp(`(\\d+d\\d+ ${TYPES})(?= on a (?:failed|successful)\\b)`, 'gi'), '$1 damage')
    .replace(new RegExp(`\\b\\d+ \\((${DICE})\\)(?= ${TYPES} damage\\b)`, 'gi'), '$1')
    .replace(new RegExp(`\\b${DICE}(?= (?:${TYPES} )?damage\\b)`, 'gi'), (dice, at: number, whole: string) =>
      /(?:^|[.\n] ?)You [^.\n]*\btaking $/.test(whole.slice(0, at)) ? dice : `{@damage ${dice}}`,
    )
    .replace(new RegExp(`\\b(damage equal to |base damage is )(${DICE})`, 'gi'), '$1{@damage $2}')
    // "7d6 Necrotic damage, 7d6 Thunder damage" lands together (Lungburst).
    .replace(/ damage, (?=\{@damage )/gi, ' damage and ')
}

/** "5th level (2d6), 11th level (3d6)", "levels 5 (2d8 and 10 feet), 11 (…": the tiers, or none. */
function cantripScaling(text: string, base: string): Record<string, string> | undefined {
  const tiers = CANTRIP_TIERS.slice(1).map(level => new RegExp(`\\b${level}(?:th level)? \\((\\d+d\\d+)`).exec(text)?.[1])
  if (!tiers.every(Boolean)) return undefined
  return Object.fromEntries(CANTRIP_TIERS.map((level, i) => [String(level), i === 0 ? base : tiers[i - 1]!]))
}

/** The types beside the tagged dice; where none is, the one type of damage the text names. */
function typesOf(text: string): string[] {
  const beside = new RegExp(`\\{@damage [^}]+\\} (${TYPES}) damage|\\b(${TYPES}) damage equal to \\{@damage`, 'gi')
  const found = [...text.matchAll(beside)].flatMap(m => typesIn(m[1] ?? m[2]))
  if (found.length > 0) return [...new Set(found)].sort()
  const named = [...new Set([...text.matchAll(new RegExp(`\\b(${TYPES}) damage\\b`, 'gi'))].flatMap(m => typesIn(m[1])))]
  return named.length === 1 ? named : []
}

/** The record as `spellDice` and `inDiceOrder` read it: itself, unless its book tags no dice. */
export function withPlainDice(raw: Record<string, unknown>): Record<string, unknown> {
  if (TAGGED.test(JSON.stringify([raw.entries, raw.entriesHigherLevel]))) return raw
  if (NOT_THE_CASTS.has(String(raw.name))) return raw

  const text = ownText(raw.entries)
  const inline = HIGHER.exec(text)?.index ?? text.length
  const main = tagDamage(text.slice(0, inline))
  const higher = `${text.slice(inline)}\n${ownText(raw.entriesHigherLevel)}`
  const base = /\{@damage ([^}]+)\}/.exec(main)?.[1]
  const scaling = raw.scalingLevelDice ? undefined : cantripScaling(`${main}\n${higher}`, base ? normaliseDice(base) : '')
  if (!base && !scaling) return raw

  const types = typesOf(base ? main : higher)
  return {
    ...raw,
    entries: main.split('\n'),
    entriesHigherLevel: higher.replace(/\b(increases? by )(\d+d\d+)/gi, '$1{@dice $2}').split('\n'),
    ...(scaling && { scalingLevelDice: { scaling } }),
    ...(!(Array.isArray(raw.damageInflict) && raw.damageInflict.length > 0) && types.length > 0 && { damageInflict: types }),
  }
}
