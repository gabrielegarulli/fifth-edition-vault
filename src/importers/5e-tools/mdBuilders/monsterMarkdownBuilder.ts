/**
 * Builds the exact frontmatter and statblock fence used by monster import notes.
 */
import type { Edition } from '../helpers/edition'
import { buildFrontmatter, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import type { MonsterEntry } from '../helpers/monsterHelpers'

/** Normalized fields consumed while assembling a monster Markdown note. */
export interface MonsterMarkdownData {
  name: string
  source: string
  edition: Edition
  cr: string
  xp: number
  xpLair?: number
  type: string
  /** Every subtype, comma-joined: `human, wizard`. */
  subtype: string
  size: string
  ac: number | ''
  /** An AC with no number (`11 + the spell's level`), for the statblock alone. */
  acText: string
  hp: number | ''
  /** Hit points with no number, for the statblock alone. */
  hpText: string
  speed: number | ''
  /** Every speed as the statblock prints it, `30 ft., Fly 60 ft.`. */
  speedText: string
  /** Modes besides walking, for the bestiary's movement filter (MYDND-292). */
  moves: string[]
  hitDice: string
  initiative: string
  alignment: string
  /** The six scores, or none when the book writes one as text (`textTraits`). */
  stats: number[]
  saves: Array<Record<string, number>>
  skills: Array<Record<string, number>>
  gear: string
  vulnerabilities: string
  resistances: string
  immunities: string
  conditionImmunities: string
  senses: string
  passive: number | ''
  languages: string
  traits: MonsterEntry[]
  actions: MonsterEntry[]
  bonusActions: MonsterEntry[]
  reactionDescription?: string
  reactions: MonsterEntry[]
  legendaryDescription?: string
  legendaryActions: MonsterEntry[]
  mythicDescription?: string
  mythicActions: MonsterEntry[]
  legendary: boolean
  spellcasting: boolean
  tags: string[]
}

/**
 * Assembles monster YAML frontmatter and the Fantasy Statblocks YAML fence.
 *
 * @param data Fully normalized monster fields.
 * @returns Complete Markdown ending in a newline.
 */
export async function buildMonsterMarkdown(data: MonsterMarkdownData): Promise<string> {
  const body = buildStatblock(data)
  const cr = /^\d+$/.test(data.cr) ? Number(data.cr) : data.cr
  const frontmatter = buildFrontmatter({
    title: data.name,
    source: data.source,
    edition: data.edition,
    extra: {
      statblock: 'inline',
      cr,
      xp: data.xp,
      ...(typeof data.xpLair === 'number' ? { xp_lair: data.xpLair } : {}),
      ...(data.type ? { type: data.type } : {}),
      ...(data.subtype ? { subtype: data.subtype } : {}),
      ...(data.size ? { size: data.size } : {}),
      ...(typeof data.ac === 'number' ? { ac: data.ac } : {}),
      ...(typeof data.hp === 'number' ? { hp: data.hp } : {}),
      ...(typeof data.speed === 'number' ? { speed: data.speed } : {}),
      ...(data.moves.length ? { moves: data.moves } : {}),
      legendary: data.legendary,
      spellcasting: data.spellcasting,
    },
    tags: data.tags,
    aliases: [data.name],
  })
  return renderEntityNote(frontmatter, body)
}

/**
 * Builds the `statblock` YAML fence.
 *
 * @param data Normalized monster fields.
 * @returns Fenced YAML body.
 */
function buildStatblock(data: MonsterMarkdownData): string {
  return ['```statblock', toYaml(statblockOf(data)).trimEnd(), '```'].join('\n')
}

/**
 * The statblock as one object, in the order Fantasy Statblocks prints it,
 * written by the `yaml` package (MYDND-293). The hand-built lines this
 * replaces left `resistances`, `senses`, `languages` and the immunities
 * unquoted, so a value holding `: ` or opening with `[` broke the fence.
 *
 * @param data Normalized monster fields.
 * @returns The fence's fields; an empty value is left out.
 */
function statblockOf(data: MonsterMarkdownData): Record<string, unknown> {
  const text = (key: string, value: string | undefined) => (value ? { [key]: value } : {})
  const num = (key: string, value: number | '') => (typeof value === 'number' ? { [key]: value } : {})
  const list = <T>(key: string, value: T[]) => (value.length ? { [key]: value } : {})
  return {
    columns: 2,
    forceColumns: true,
    name: data.name,
    source: data.source,
    ...text('size', data.size),
    ...text('type', data.type),
    ...text('subtype', data.subtype),
    ...text('alignment', data.alignment),
    ...num('ac', data.ac),
    ...text('ac', data.acText),
    ...num('hp', data.hp),
    ...text('hp', data.hpText),
    ...text('hit_dice', data.hitDice),
    ...text('speed', data.speedText),
    ...text('initiative', data.initiative),
    ...list('stats', data.stats),
    ...list('saves', data.saves),
    ...list('skillsaves', data.skills),
    ...text('gear', data.gear),
    ...text('vulnerabilities', data.vulnerabilities),
    ...text('resistances', data.resistances),
    ...text('immunities', data.immunities),
    ...text('condition_immunities', data.conditionImmunities),
    ...text('senses', data.senses),
    ...num('passive', data.passive),
    ...text('languages', data.languages),
    cr: data.cr,
    ...list('traits', entriesOf(data.traits)),
    ...list('actions', entriesOf(data.actions)),
    ...list('bonus_actions', entriesOf(data.bonusActions)),
    ...text('reaction_description', data.reactionDescription),
    ...list('reactions', entriesOf(data.reactions)),
    ...text('legendary_description', data.legendaryDescription),
    ...list('legendary_actions', entriesOf(data.legendaryActions)),
    ...text('mythic_description', data.mythicDescription),
    ...list('mythic_actions', entriesOf(data.mythicActions)),
  }
}

/**
 * A named list of statblock entries, `name` then `desc`.
 *
 * @param entries Named entries.
 * @returns Plain objects for the writer.
 */
function entriesOf(entries: MonsterEntry[]): Array<{ name: string; desc: string }> {
  return entries.map(entry => ({ name: entry.name, desc: entry.desc }))
}
