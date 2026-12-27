/**
 * Coordinates conversion of a raw 5etools monster record into a mapped note.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildMonsterMarkdown, type MonsterMarkdownData } from '../mdBuilders/monsterMarkdownBuilder'
import {
  alignmentText,
  armorClass,
  armorClassText,
  challengeRating,
  entriesText,
  defenceText,
  gearText,
  headerText,
  hitDice,
  hitPoints,
  hitPointsText,
  hasNumericScores,
  initiativeString,
  legendaryDescription,
  monsterType,
  monsterXp,
  numericRows,
  preprocessMonsterTags as normalizeMonsterTags,
  sizeName,
  slugTag,
  sourceForMonster,
  walkSpeed,
  movesOf,
  speedText,
  textTraits,
  type MonsterEntry,
} from '../helpers/monsterHelpers'
import { mergeSpellcasting } from '../helpers/monsterSpellcasting'

/**
 * Maps one raw 5etools monster record to a complete vault note.
 *
 * @param record Raw named monster data from a 5etools JSON file.
 * @returns The monster name, entity kind, and generated Markdown.
 */
export async function mapMonster(record: FiveEToolsRecord): Promise<MappedNote> {
  const name = record.name
  const source = sourceForMonster(record)
  const cr = challengeRating(record.cr)
  const xpLair = xpLairFromRecord(record.cr)
  const typeData = monsterType(record.type)
  const traits: MonsterEntry[] = [...textTraits(record), ...entriesToMonsterEntries(record.trait)]
  const actions: MonsterEntry[] = entriesToMonsterEntries(record.action)
  const bonusActions: MonsterEntry[] = entriesToMonsterEntries(record.bonus)
  const reactions: MonsterEntry[] = entriesToMonsterEntries(record.reaction)
  const legendaryActions: MonsterEntry[] = entriesToMonsterEntries(record.legendary)
  const spellcasting = Array.isArray(record.spellcasting) && record.spellcasting.length > 0
  mergeSpellcasting(record.spellcasting, { traits, actions, bonusActions, reactions, legendaryActions })
  const legendary = legendaryActions.length > 0
  const mythic = entriesToMonsterEntries(record.mythic)
  const mythicActions = mythic.filter(entry => entry.name !== '')
  // An entry with no name introduces the section, where a record has no `mythicHeader`.
  const mythicIntro = [headerText(record.mythicHeader), ...mythic.filter(entry => entry.name === '').map(entry => entry.desc)]
  const senses = normalizeMonsterTags(Array.isArray(record.senses)
    ? record.senses.filter((sense): sense is string => typeof sense === 'string').join(', ')
    : typeof record.senses === 'string' ? record.senses : '')
  const languages = normalizeMonsterTags(Array.isArray(record.languages)
    ? record.languages.filter((language): language is string => typeof language === 'string').join(', ')
    : typeof record.languages === 'string' ? record.languages : '')
  const crTag = `cr${cr.replaceAll('/', '-')}`
  const tags = [
    'monster',
    ...typeData.tags,
    crTag,
    ...[slugTag(source)].filter(Boolean),
  ]
  const data: MonsterMarkdownData = {
    name,
    source,
    edition: editionOf(record),
    cr,
    xp: monsterXp(record.cr),
    xpLair,
    type: typeData.type,
    subtype: typeData.subtype,
    size: sizeName(record.size),
    ac: armorClass(record.ac),
    acText: armorClassText(record.ac),
    hp: hitPoints(record.hp),
    hpText: hitPointsText(record.hp),
    speed: walkSpeed(record.speed),
    speedText: speedText(record.speed),
    moves: movesOf(record.speed),
    hitDice: hitDice(record.hp),
    // A Dexterity in text gives no modifier to print.
    initiative: record.dex === undefined || typeof record.dex === 'number' ? initiativeString(record) : '',
    alignment: alignmentText(record),
    stats: hasNumericScores(record)
      ? ['str', 'dex', 'con', 'int', 'wis', 'cha'].map(key => (typeof record[key] === 'number' ? record[key] : 10))
      : [],
    saves: numericRows(record.save, true),
    skills: numericRows(record.skill),
    gear: gearText(record.gear),
    vulnerabilities: defenceText(record.vulnerable),
    resistances: defenceText(record.resist),
    immunities: defenceText(record.immune),
    conditionImmunities: defenceText(record.conditionImmune),
    senses,
    passive: typeof record.passive === 'number' ? record.passive : '',
    languages,
    traits,
    actions,
    bonusActions,
    reactionDescription: reactions.length ? headerText(record.reactionHeader) : undefined,
    reactions,
    legendaryDescription: legendary ? legendaryDescription(record) : undefined,
    legendaryActions,
    mythicDescription: mythicActions.length ? mythicIntro.filter(Boolean).join('\n\n') : undefined,
    mythicActions,
    legendary,
    spellcasting,
    tags,
  }
  return { kind: 'monster', name, markdown: await buildMonsterMarkdown(data) }
}

/**
 * Converts an array of named 5etools entries into statblock entries.
 *
 * @param value Raw trait, action, reaction, or legendary array.
 * @returns Name and description pairs.
 */
function entriesToMonsterEntries(value: unknown): MonsterEntry[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .flatMap(entry => {
      if (typeof entry.name !== 'string') return []
      const desc = Array.isArray(entry.entries)
        ? entriesText(entry.entries)
        : typeof entry.desc === 'string'
          ? preprocessMonsterTags(entry.desc)
          : ''
      return [{ name: normalizeMonsterTags(entry.name), desc }]
    })
}

/**
 * Extracts lair XP from an object-form challenge-rating field.
 *
 * @param cr Raw 5etools CR value.
 * @returns Lair XP or undefined.
 */
function xpLairFromRecord(cr: unknown): number | undefined {
  if (!cr || typeof cr !== 'object') return undefined
  const xp = (cr as Record<string, unknown>).xpLair
  return typeof xp === 'number' ? xp : undefined
}

/**
 * Exposes monster tag preprocessing for callers that need normalized prose.
 *
 * @param value Raw 5etools text.
 * @returns Markdown-safe prose.
 */
export function preprocessMonsterTags(value: string): string {
  return normalizeMonsterTags(value)
}
