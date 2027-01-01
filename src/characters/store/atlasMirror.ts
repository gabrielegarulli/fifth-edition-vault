// The Atlas mirror: the frontmatter fields Atlas's character card reads,
// written beside a character's own.

import {
  readSheetFromNote,
  extractInventoryFromNote,
  type CharacterInventory,
  catalogEntryOf,
  grantCasting,
  type WeighedCatalogs,
  extractVitalsFromNote,
  rowName,
  type Vitals,
} from '../../characterModel'
import type { Sheet } from '../../characterModel'
import { atlasIsAtLeast, fromYaml, parseNote, serialiseNote } from '../../platform'
import type { StateVault } from '../../platform'
import { type CardUses, cardUsesOf } from '../model/atlasCardUses'
import {
  type AtlasCounter,
  atlasCounters,
  type AtlasUse,
  COUNTERS_STAMP_KEY,
  foldAtlasCounters,
  freeCastUses,
  rowsOf,
  stampOf,
  USES_FIELD,
} from './atlasCounters'
import {
  type AtlasLists,
  atlasListReader,
  handWrittenLists,
  type ListCatalogs,
  listInputs,
  shortenedLists,
  withOwnLists,
  withoutOwnLists,
} from './atlasLists'
import { placeUses, readEntryStamp } from './atlasUses'

/**
 * A character note drawn by an Atlas VTT statblock template (MYDND-190).
 *
 * Atlas draws a note with its own template when the frontmatter carries
 * `statblock: true` **and** `atlas-template: <id>`, and it reads each of the
 * template's fields from the frontmatter key of the same name
 * (`atlas-vtt/src/app/statblocks/notes/statblockSource.ts`). The fields here
 * are the community "5e (2024) Character Sheet" template's.
 *
 * **A mirror, with one way back.** The sheet, the `vault-vitals` overlay and
 * the inventory stay the only truth (ADR 0006), and every key below is
 * recomputed from them on every write to the note. A counter pressed in Atlas is
 * counted into `vault-vitals` first (`atlasCounters.ts`, ADR 0016); anything else
 * changed on the card lasts until the next write.
 *
 * **Nested frontmatter, on purpose.** The content layer's rule is "nothing
 * nested in frontmatter", because Obsidian's Properties panel rewrites it. That
 * rule is about notes the plugin *reads* from frontmatter. Atlas's format is
 * nested (`stats`, `actions`, the counters), and of these keys only a counter's
 * `used` is read back, against the flat `vc_atlas_counters`.
 *
 * **What the plugin owns is marked.** `vc_atlas_mirror: true` says the keys in
 * `MIRRORED_KEYS` are ours to rewrite and to delete. A note somebody pointed at
 * a template by hand, in Atlas, has no mark, and nothing here touches it. The
 * template's player-written fields (appearance, personality, backstory, notes)
 * are never in the list, so they survive every rewrite. The spell and feature
 * lists are not in it either: people type in those, so each is ours only while
 * it holds what the mirror last wrote (`atlasLists.ts`, MYDND-475).
 */

export const ATLAS_TEMPLATE_KEY = 'atlas-template'
export const MIRROR_MARK_KEY = 'vc_atlas_mirror'

/**
 * This plugin's own template (MYDND-191, `characters/obsidian/atlasTemplate.ts`). Its body
 * is the ` ```vault-sheet ` fence, which reads the note itself, so the mirror
 * writes only what the template's header reads that nothing else owns: the
 * class line. `name` and `hp` are already managed, and the art is the player's.
 */
export const VAULT_SHEET_TEMPLATE_ID = 'my-dnd-vault-character-mdv191'

/**
 * Atlas's grammar for a vault template's id (`model/templateIds.ts`, 0.14.0):
 * a slug, a hyphen, then exactly six base36 characters, as its own
 * `newTemplateId` makes them. Atlas refuses any other id and the card says
 * "Template not found"; `my-dnd-vault-character` was refused that way.
 */
export const ATLAS_TEMPLATE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{6}$/

/** The keys our own template's header reads, from the sheet. */
export function vaultSheetFields(sheet: Sheet): Record<string, unknown> {
  // The whole line, subclass and level included: the header hides `level`, so
  // nothing repeats it (MYDND-190's trouble was the community template's).
  const line = String(sheet.classes ?? '').trim()
  return line && line !== '—' ? { class: line } : {}
}

/** The template's skills, by its key, with the sheet's name for each. */
const SKILLS = [
  ['acrobatics', 'Acrobatics', 'DEX'],
  ['animal_handling', 'Animal Handling', 'WIS'],
  ['arcana', 'Arcana', 'INT'],
  ['athletics', 'Athletics', 'STR'],
  ['deception', 'Deception', 'CHA'],
  ['history', 'History', 'INT'],
  ['insight', 'Insight', 'WIS'],
  ['intimidation', 'Intimidation', 'CHA'],
  ['investigation', 'Investigation', 'INT'],
  ['medicine', 'Medicine', 'WIS'],
  ['nature', 'Nature', 'INT'],
  ['perception', 'Perception', 'WIS'],
  ['performance', 'Performance', 'CHA'],
  ['persuasion', 'Persuasion', 'CHA'],
  ['religion', 'Religion', 'INT'],
  ['sleight_of_hand', 'Sleight of Hand', 'DEX'],
  ['stealth', 'Stealth', 'DEX'],
  ['survival', 'Survival', 'WIS'],
] as const

const ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const
const ABILITY_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const

/**
 * The item catalogs, for the rows of a bag that store only an id (MYDND-388).
 * An item picked from the catalog keeps `content_item_id` or `magic_item_id`
 * and `name: null`, so without these the card has no name to show for it.
 * The compendium's `items` and `magicItems` fit as they are.
 *
 * `lists` is where the spell and feature lists are read from (MYDND-475). A
 * host without it leaves those lists as they are. `atlas` is the Atlas they are
 * written for.
 */
export type MirrorCatalogs = WeighedCatalogs & { lists?: ListCatalogs; atlas?: AtlasHost }

/** What the mirror asks of the Atlas in this vault. */
export interface AtlasHost {
  template: ReadTemplate
  /** The version running now, null with none. Asked at each write: Atlas updates without a reload of ours. */
  version: () => string | null
}

/**
 * The parsed file of the Atlas template with this id, null where the host has
 * none to read (MYDND-514). Two versions of a template share their id, and only
 * the file says whether its entries can show uses.
 */
export type ReadTemplate = (id: string) => Promise<unknown>

/** What a write needs from other notes and files, read before it. */
export interface MirrorReads {
  lists: AtlasLists | null
  /** Where the note's template shows uses, by the template it was read for. */
  uses: { template: string; card: CardUses } | null
  /** How long the properties may be. A function, so that a note without a mirror is not parsed for it. */
  limit: () => number
}

/** The template's proficiency marks: none, half, proficient, expertise. */
export const PROFICIENCY_MARKS = ['◇', '⬖', '◆', '❖'] as const

/**
 * Every key the mirror may write, and so every key it deletes when it is turned
 * off. `name`, `ac` and `hp` are not here: `managedFrontmatter` and the loadout
 * already own them, with or without a template.
 */
export const MIRRORED_KEYS: readonly string[] = [
  'species', 'class', 'subclass', 'level', 'xp', 'heroic_inspiration',
  'initiative', 'speed', 'pb',
  'hit_dice', 'hit_dice_spent', 'hit_dice_pool', 'death_save_success', 'death_save_failure',
  'stats', 'saves',
  ...ABILITIES.flatMap(a => [`${a.toLowerCase()}_save_prof`, `${a.toLowerCase()}_save_override`]),
  ...SKILLS.flatMap(([key]) => [`${key}_prof`, `${key}_override`]),
  'passive_perception', 'passive_investigation', 'passive_insight',
  'senses', 'languages',
  'damage_vulnerabilities', 'damage_resistances', 'damage_immunities', 'condition_immunities',
  'armor_training', 'weapon_proficiencies', 'tool_proficiencies',
  'class_resources', 'actions', 'bonus_actions', 'reactions',
  'spellcasting_ability', 'spell_save_dc', 'spell_attack_bonus', 'slots', 'spells',
  'equipment', 'currency',
  COUNTERS_STAMP_KEY,
]

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n))
const modOf = (score: number): number => Math.floor((score - 10) / 2)
const nonNegative = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)
const joined = (xs: readonly (string | null | undefined)[] | undefined): string | undefined => {
  const kept = (xs ?? []).map(x => String(x ?? '').trim()).filter(Boolean)
  return kept.length > 0 ? kept.join(', ') : undefined
}

function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** `INT` → `Int`, the template's choice spelling. */
function abilityChoice(ability: string | null | undefined): string | undefined {
  const a = String(ability ?? '').trim().slice(0, 3)
  return a ? a[0].toUpperCase() + a.slice(1).toLowerCase() : undefined
}

/**
 * The proficiency bonus the template's skill formulas assume:
 * `floor((level - 1) / 4) + 2`. A skill is written as an override only where
 * the sheet's total differs from what the template would work out itself.
 */
const templatePb = (level: number): number => Math.floor((Math.max(1, level) - 1) / 4) + 2

/** What one attack line looks like as a template entry. */
function attackEntry(a: Sheet['attacks'][number]): Record<string, unknown> {
  const entry: Record<string, unknown> = { name: a.name }
  const desc = joined(a.properties)
  if (desc) entry.desc = desc
  if (a.range) entry.range = a.range
  if (typeof a.attack === 'number' && Number.isFinite(a.attack)) entry.attack = `1d20${signed(a.attack)}`
  if (a.damage) entry.damage = a.damage
  if (a.damageType) entry.type = a.damageType
  return entry
}

/**
 * The class as the template's header wants it. The sheet's line names the
 * subclass and the level (`Warlock (Fiend Patron) 20`), and the header is
 * `Level {level} {species} {class}[ ({subclass})]`, so written whole it read
 * "Level 20 Human Warlock (Fiend Patron) 20 (Fiend Patron)". The subclass is
 * its own field; a single class drops its level, which `level` already says,
 * and a multiclass keeps each class's (`Fighter 5 / Wizard 3`).
 */
export function classLine(classes: string | null | undefined): string | undefined {
  const parts = String(classes ?? '')
    .split('/')
    .map(part => part.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim())
    .filter(part => part !== '' && part !== '—')
  if (parts.length === 0) return undefined
  return parts.length === 1 ? parts[0].replace(/\s+\d+$/, '') : parts.join(' / ')
}

/**
 * The template's fields for one character. Pure: the sheet as its fence holds
 * it, the vitals overlay and the inventory, all read from the same note.
 *
 * A key with nothing to say is left out rather than written empty, so the card
 * shows the template's own fallback (the computed proficiency bonus, `◇`).
 */
export function atlasMirrorFields(
  sheet: Sheet,
  vitals: Vitals,
  inventory: CharacterInventory,
  catalogs?: MirrorCatalogs,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const set = (key: string, value: unknown): void => {
    if (value === undefined || value === null || value === '') return
    if (Array.isArray(value) && value.length === 0) return
    out[key] = value
  }

  set('species', sheet.race)
  set('class', classLine(sheet.classes))
  set('subclass', joined(sheet.subclasses))
  set('level', sheet.level)
  if (typeof vitals.xp === 'number') set('xp', vitals.xp)
  const counters = atlasCounters(sheet, vitals)
  const setCounters = (field: string): void => set(field, rowsOf(counters, field))
  setCounters('heroic_inspiration')
  set('initiative', sheet.initiative)
  set('speed', sheet.speed)
  set('pb', sheet.proficiency_bonus)

  // Hit dice: the totals as one roll, what is spent, and a counter per line.
  const dice = (sheet.hit_dice ?? []).map(line => {
    const m = /^\s*(\d+)\s*d\s*(\d+)\s*$/i.exec(String(line.formula ?? ''))
    const total = m ? parseInt(m[1], 10) : 0
    return { formula: line.formula, spent: Math.min(total, nonNegative(vitals.hitDiceSpent[line.label])) }
  })
  set('hit_dice', dice.map(d => d.formula).filter(Boolean).join(' + '))
  set('hit_dice_spent', dice.reduce((n, d) => n + d.spent, 0))
  setCounters('hit_dice_pool')
  setCounters('death_save_success')
  setCounters('death_save_failure')

  // Abilities, in the template's slot order, and the saves by its slot keys.
  const score = new Map((sheet.abilities ?? []).map(a => [String(a.label).toUpperCase().slice(0, 3), a.score]))
  if (ABILITIES.every(a => typeof score.get(a) === 'number')) set('stats', ABILITIES.map(a => score.get(a)))
  const saves: Record<string, number> = {}
  for (const s of sheet.saves ?? []) {
    const at = ABILITIES.indexOf(String(s.label).toUpperCase().slice(0, 3) as (typeof ABILITIES)[number])
    if (at >= 0 && typeof s.total === 'number') saves[ABILITY_KEYS[at]] = s.total
  }
  if (Object.keys(saves).length > 0) set('saves', saves)

  // The same saves as version 6 of the template reads them, which no longer
  // draws `saves`: a mark, and an override only where it would be wrong.
  const pb = templatePb(sheet.level)
  for (const s of sheet.saves ?? []) {
    const ability = ABILITIES.find(a => a === String(s.label).toUpperCase().slice(0, 3))
    if (!ability || typeof s.total !== 'number') continue
    const abilityScore = score.get(ability)
    const key = `${ability.toLowerCase()}_save`
    set(`${key}_prof`, PROFICIENCY_MARKS[s.proficient ? 2 : 0])
    if (typeof abilityScore !== 'number' || s.total !== modOf(abilityScore) + (s.proficient ? pb : 0)) set(`${key}_override`, s.total)
  }

  // Skills: the mark, and an override only where the template would be wrong.
  const skills = new Map((sheet.skills ?? []).map(s => [s.name.toLowerCase(), s]))
  for (const [key, name, ability] of SKILLS) {
    const skill = skills.get(name.toLowerCase())
    if (!skill) continue
    const abilityScore = score.get(ability)
    const mod = typeof abilityScore === 'number' ? modOf(abilityScore) : 0
    let mark: number = skill.expertise ? 3 : skill.proficient ? 2 : 0
    // Jack of All Trades and the like: half the bonus without proficiency.
    if (mark === 0 && skill.total === mod + Math.floor(pb / 2) && Math.floor(pb / 2) > 0) mark = 1
    const templateTotal = mod + [0, Math.floor(pb / 2), pb, 2 * pb][mark]
    set(`${key}_prof`, PROFICIENCY_MARKS[mark])
    if (typeof abilityScore !== 'number' || skill.total !== templateTotal) set(`${key}_override`, skill.total)
  }

  set('passive_perception', sheet.passives?.perception)
  set('passive_investigation', sheet.passives?.investigation)
  set('passive_insight', sheet.passives?.insight)
  set('senses', joined((sheet.senses ?? []).map(s => (s.range > 0 ? `${s.name} ${s.range} ft.` : s.name))))
  set('languages', joined(sheet.proficiencies?.languages))

  const defenses = (type: string): string | undefined =>
    joined((sheet.defenses ?? []).filter(d => d.type === type).map(d => d.value))
  set('damage_vulnerabilities', defenses('vulnerability'))
  set('damage_resistances', defenses('resistance'))
  set('damage_immunities', defenses('immunity'))
  set('condition_immunities', defenses('condition_immunity'))
  set('armor_training', joined(sheet.proficiencies?.armor))
  set('weapon_proficiencies', joined(sheet.proficiencies?.weapons))
  set('tool_proficiencies', joined(sheet.proficiencies?.tools))

  setCounters('class_resources')

  // Attacks and rolled features, filed by what they cost.
  const byCost: Record<'actions' | 'bonus_actions' | 'reactions', Record<string, unknown>[]> = {
    actions: [],
    bonus_actions: [],
    reactions: [],
  }
  const costOf = (activation: string | null | undefined): keyof typeof byCost => {
    const a = String(activation ?? '').toLowerCase()
    return a.startsWith('bonus') ? 'bonus_actions' : a.startsWith('reaction') ? 'reactions' : 'actions'
  }
  for (const a of sheet.attacks ?? []) byCost[costOf(a.activation)].push(attackEntry(a))
  for (const f of sheet.feature_dice ?? []) {
    // A row with nothing to roll is still worth its line when it says what it does (MYDND-406).
    if (!f.formula && !f.detail) continue
    byCost[costOf(f.activation)].push({
      name: f.name,
      ...(f.detail ? { desc: f.detail } : {}),
      ...(f.formula ? { damage: f.formula } : {}),
    })
  }
  for (const key of Object.keys(byCost) as (keyof typeof byCost)[]) set(key, byCost[key])

  // Spellcasting: the line, the slots, and the list in Fantasy Statblocks' shape.
  // The template hides its spell tabs without an ability, so a Fighter with
  // Magic Initiate casts off the line its feat chose.
  const casting =
    sheet.spellcasting ??
    (sheet.granted_spells ?? []).reduce<ReturnType<typeof grantCasting>>((line, g) => line ?? grantCasting(sheet, g.ability), null)
  if (casting) {
    set('spellcasting_ability', abilityChoice(casting.ability))
    set('spell_save_dc', casting.dc)
    set('spell_attack_bonus', casting.attack)
  }
  const slotMax = sheet.spell_slots ?? {}
  setCounters('slots')
  const levels = (sheet.spells ?? []).filter(l => (l.spells ?? []).length > 0).sort((a, b) => a.level - b.level)
  if (levels.length > 0) {
    const lines: unknown[] = []
    if (casting) lines.push(`Spellcasting (${abilityChoice(casting.ability) ?? ''}, DC ${casting.dc}, ${signed(casting.attack)} to hit):`)
    for (const l of levels) {
      const slots = nonNegative(slotMax[String(l.level)])
      const head = l.level === 0 ? 'Cantrips (at will)' : `${ordinal(l.level)} level${slots ? ` (${slots} slot${slots === 1 ? '' : 's'})` : ''}`
      lines.push({ [head]: l.spells.join(', ') })
    }
    set('spells', lines)
  }

  // Equipment: the inventory, then what D&D Beyond says it carries. A row is
  // named as the bag panel names it (`rowName`): a catalog pick stores only its
  // id, and was dropped here until MYDND-388. The count and the weight (each,
  // in pounds) go in the template's `qty` and `weight` extras; a template
  // without them ignores the keys.
  const equipment: Record<string, unknown>[] = []
  const entry = (name: string, qty: number, weight: number | null, equipped?: boolean, attuned?: boolean) => {
    const desc = joined([equipped ? 'equipped' : null, attuned ? 'attuned' : null])
    return { name, ...(desc ? { desc } : {}), qty, ...(weight !== null ? { weight } : {}) }
  }
  for (const item of inventory.items ?? []) {
    const row = catalogEntryOf(item, catalogs)
    const name = String(rowName(item, row.name) ?? '').trim()
    if (!name) continue
    equipment.push(entry(name, nonNegative(item.quantity), row.weight, item.equipped, item.attuned))
  }
  for (const item of sheet.ddb_items ?? []) {
    equipment.push(entry(item.name, nonNegative(item.quantity), null, item.equipped, item.attuned))
  }
  set('equipment', equipment)

  // The purse in the template's slot order: CP, SP, EP, GP, PP. D&D Beyond's
  // coins are shown beside the pouch on the sheet and never added to it; a
  // card has one purse, so it shows the sum.
  const c = inventory.currency
  const d = sheet.ddb_currency
  const coins = [
    nonNegative(c?.cp) + nonNegative(d?.cp),
    nonNegative(c?.sp) + nonNegative(d?.sp),
    nonNegative(d?.ep),
    nonNegative(c?.gp) + nonNegative(d?.gp),
    nonNegative(c?.pp) + nonNegative(d?.pp),
  ]
  if (coins.some(n => n > 0)) set('currency', coins)

  set(COUNTERS_STAMP_KEY, stampOf(counters))
  return out
}

/** Drop every key the mirror owns, its mark and the template it named. */
function withoutMirror(frontmatter: Record<string, unknown>): Record<string, unknown> {
  const fm = { ...frontmatter }
  for (const key of MIRRORED_KEYS) delete fm[key]
  delete fm[ATLAS_TEMPLATE_KEY]
  delete fm[MIRROR_MARK_KEY]
  return fm
}

/**
 * The note with its mirror brought up to date. Pure, so it can sit inside a
 * `StateVault.write` transform.
 *
 * - `templateId` a non-empty string: point the note at that template, mark it,
 *   and write the fields.
 * - `templateId` `''` or `null`: turn it off. A marked note loses every key
 *   the mirror owns; an unmarked one is left exactly as it is.
 * - `templateId` omitted: refresh a marked note, leave any other alone. This
 *   is what every vitals, inventory and sheet write runs.
 *
 * A note with no charsheet fence is left alone: there is nothing to mirror.
 *
 * `reads` is the spell and feature lists, and where the template shows uses,
 * read beforehand because a transform cannot wait for a file. Without the
 * lists, or with ones worked out from a character that has changed since, they
 * stay as they are; without the template, so does where the uses are shown.
 */
export function withAtlasMirror(
  markdown: string,
  templateId?: string | null,
  catalogs?: MirrorCatalogs,
  reads?: MirrorReads,
): string {
  // Cheap first: most writes in a vault are to notes that are not characters.
  if (templateId === undefined && !markdown.includes(MIRROR_MARK_KEY)) return markdown
  const { frontmatter, body } = parseNote(markdown)
  const marked = frontmatter[MIRROR_MARK_KEY] === true

  const id = typeof templateId === 'string' ? templateId.trim() : templateId
  if (id === undefined && !marked) return markdown
  // Atlas draws only a note marked as a statblock, so without the flag the
  // mirror is off too: "Expose characters to Atlas" turned off takes it along.
  const off = id === '' || id === null || frontmatter.statblock === undefined
  if (off) return marked ? serialiseNote({ frontmatter: withoutOwnLists(withoutMirror(frontmatter)), body }) : markdown

  const sheet = readSheetFromNote(markdown, fromYaml)
  if (!sheet) return markdown
  const template = id ?? frontmatter[ATLAS_TEMPLATE_KEY]
  if (typeof template !== 'string' || template.trim() === '') return markdown
  // Our own template draws the note itself; a copy of the sheet in frontmatter
  // would be read by nothing. `withoutMirror` below still clears the full set,
  // so a note switched from the community template is cleaned up.
  const ours = template.trim() === VAULT_SHEET_TEMPLATE_ID
  const vitals = extractVitalsFromNote(markdown)
  const fields = ours ? vaultSheetFields(sheet) : atlasMirrorFields(sheet, vitals, extractInventoryFromNote(markdown), catalogs)

  const bare = withoutMirror(frontmatter)
  const whole = (rest: Record<string, unknown>) => {
    const fm = { ...rest, [ATLAS_TEMPLATE_KEY]: template.trim(), [MIRROR_MARK_KEY]: true, ...fields }
    return ours ? fm : withUses(fm, sheet, vitals, reads?.uses?.template === template.trim() ? reads.uses.card : null, frontmatter)
  }
  let next: Record<string, unknown>
  if (ours) next = whole(withoutOwnLists(bare))
  else if (reads?.lists && reads.lists.inputs === listInputs(markdown)) {
    next = firstThatFits(withLists(bare, reads.lists.fields, whole), reads.limit())
  }
  else next = whole(bare)
  if (JSON.stringify(next) === JSON.stringify(frontmatter)) return markdown
  return serialiseNote({ frontmatter: next, body })
}

/**
 * The card with each feature's uses on the feature or spell itself where its
 * template draws them there, and the rest in the counters block (MYDND-514).
 *
 * The uses of a spell cast without a slot had no row before, and get one only
 * on a card that shows uses on entries: any other looks as it did. A host that
 * cannot read the template (`card` null) goes by the note's last stamp.
 */
function withUses(
  fm: Record<string, unknown>,
  sheet: Sheet,
  vitals: Vitals,
  card: CardUses | null,
  before: Record<string, unknown>,
): Record<string, unknown> {
  const last = before[COUNTERS_STAMP_KEY]
  const lines: unknown[] = Array.isArray(last) ? last : []
  const counters = atlasCounters(sheet, vitals)
  const casts = freeCastUses(sheet, vitals)
  const isUse = (c: AtlasCounter): c is AtlasUse => c.use !== undefined
  const shown = card
    ? card.size > 0
    : lines.some(line => readEntryStamp(line) || casts.some(c => String(line).replace(/ \d+ /, ' ') === `${c.field} ${c.row.name}`))
  if (!shown) return fm

  const placed = placeUses(fm, [...counters.filter(isUse), ...casts], card, lines)
  const inBlocks = [...counters.filter(c => !isUse(c)), ...placed.left]
  const next: Record<string, unknown> = { ...placed.frontmatter, [USES_FIELD]: rowsOf(placed.left, USES_FIELD) }
  if (placed.left.length === 0) delete next[USES_FIELD]
  return { ...next, [COUNTERS_STAMP_KEY]: [...stampOf(inBlocks), ...placed.stamps] }
}

/**
 * How long a note's properties may be. Atlas before 0.25.0 (`NOTE_YAML_LIMITS`)
 * refuses to read more than 32,768 characters of them, and the whole card goes
 * blank; the rest is room for what Atlas writes there itself.
 */
export const PROPERTIES_LIMIT = 30_000
/** The same from Atlas 0.25.0, which reads 131,072 (MYDND-538). */
export const LONG_PROPERTIES_LIMIT = 120_000
const READS_LONG_PROPERTIES = '0.25.0'

const propertiesLength = (frontmatter: Record<string, unknown>): number => serialiseNote({ frontmatter, body: '' }).length

/**
 * The limit for a note, by the Atlas that is running.
 *
 * With none to ask (the web build, Atlas turned off), the note as it is on disk
 * answers: where the mirror's own part of it is past the short limit, it was
 * written for an Atlas that reads it, and may stay long. Cutting it would lose
 * the text on the card at each write from the web. Any other note is kept to
 * what every Atlas reads, however much somebody typed in it.
 */
export function propertiesLimit(version: string | null, onDisk: string): number {
  const long = version === null ? mirroredLength(onDisk) > PROPERTIES_LIMIT : atlasIsAtLeast(version, READS_LONG_PROPERTIES)
  return long ? LONG_PROPERTIES_LIMIT : PROPERTIES_LIMIT
}

/** How long the properties the mirror wrote in this note are, without anybody else's. */
function mirroredLength(markdown: string): number {
  const { frontmatter } = parseNote(markdown)
  const theirs = withoutOwnLists(withoutMirror(frontmatter))
  return propertiesLength(Object.fromEntries(Object.entries(frontmatter).filter(([key]) => !(key in theirs))))
}

/** The lengths the descriptions are cut to, one after the other, until the note fits. */
const CUTS = [4000, 2000, 1000, 500, 250, 100]

/** The note with its lists whole, then with ever shorter texts, then with none of the mirror's. */
function* withLists(
  bare: Record<string, unknown>,
  fields: AtlasLists['fields'],
  whole: (rest: Record<string, unknown>) => Record<string, unknown>,
): Generator<Record<string, unknown>> {
  yield whole(withOwnLists(bare, fields))
  for (const cap of CUTS) yield whole(withOwnLists(bare, shortenedLists(fields, cap)))
  yield whole(withoutOwnLists(bare))
}

/** The first of these frontmatters no longer than `limit`, the last if none: each is worked out only when asked for. */
function firstThatFits(candidates: Iterable<Record<string, unknown>>, limit: number): Record<string, unknown> {
  let last: Record<string, unknown> = {}
  for (const frontmatter of candidates) {
    last = frontmatter
    if (propertiesLength(frontmatter) <= limit) break
  }
  return last
}

/** Whether a note is marked and on a template that reads the lists: any but our own. */
function hasListTemplate(markdown: string): boolean {
  if (!markdown.includes(MIRROR_MARK_KEY)) return false
  const { frontmatter } = parseNote(markdown)
  const template = frontmatter[ATLAS_TEMPLATE_KEY]
  return frontmatter[MIRROR_MARK_KEY] === true && typeof template === 'string' && template.trim() !== VAULT_SHEET_TEMPLATE_ID
}

/** The lists of a mirrored note that hold somebody's own text, which the mirror leaves alone. */
export function keptLists(markdown: string): string[] {
  return hasListTemplate(markdown) ? handWrittenLists(parseNote(markdown).frontmatter) : []
}

/**
 * The vault every character store writes through: each write's result has its
 * mirror refreshed in the same transform, so it is still one file write.
 *
 * One wrapper rather than a call in each writer, because the mirror reads three
 * fences that five modules write, and a writer that forgot the call would leave
 * the card a step behind with nothing to say so.
 *
 * `catalogs` names the bag's catalog picks (MYDND-388). Every write of a marked
 * note ends here, the store's own saves included, so this is the one place a
 * host has to hand them over.
 *
 * **The spell and feature lists are read before the write** (MYDND-475), off
 * the note as the transform would leave it, because a transform is synchronous
 * and the rules notes are not. It is still one file write. The reading makes a
 * write wait, so writes to one note queue: two clicks must land in the order
 * they were made. A rules note that cannot be read costs the lists their
 * refresh and never the write.
 *
 * **The template's file is read before it too** (MYDND-514), for whether its
 * entries show uses. One that cannot be read leaves the uses where they are.
 *
 * **How long the lists may be is the running Atlas's answer** (MYDND-538,
 * `propertiesLimit`), asked at each write.
 *
 * **A counter pressed in Atlas is folded in before the transform** (MYDND-436),
 * so a slot spent on the card and one spent here a moment later are two spent.
 */
export function mirroringVault(vault: StateVault, catalogs?: MirrorCatalogs): StateVault {
  const readLists = catalogs?.lists ? atlasListReader(catalogs.lists) : null
  const readTemplate = catalogs?.atlas?.template ?? null
  const queue = new Map<string, Promise<void>>()

  /** One read, or null and a line in the console: neither may cost the write. */
  const orNull = async <T>(what: string, path: string, read: () => Promise<T | null>): Promise<T | null> => {
    try {
      return await read()
    } catch (err) {
      // A transform that refuses does so again in the write, where the caller hears it.
      console.error(`[my-dnd-vault] The Atlas ${what} of ${path} were not refreshed`, err)
      return null
    }
  }

  const readsAfter = async (path: string, transform: (markdown: string) => string): Promise<Omit<MirrorReads, 'limit'>> => {
    const none = { lists: null, uses: null }
    if (!readLists && !readTemplate) return none
    const after = await orNull('spell and feature lists', path, async () => transform((await vault.read(path)) ?? ''))
    if (after === null || !hasListTemplate(after)) return none
    const template = String(parseNote(after).frontmatter[ATLAS_TEMPLATE_KEY]).trim()
    const [lists, file] = await Promise.all([
      readLists ? orNull('spell and feature lists', path, () => readLists(path, after)) : null,
      readTemplate ? orNull('uses on each ability', path, () => readTemplate(template)) : null,
    ])
    return { lists, uses: file === null || file === undefined ? null : { template, card: cardUsesOf(file) } }
  }

  const write = async (path: string, transform: (markdown: string) => string): Promise<void> => {
    // Once, outside the transform, which `Vault.process` may run again.
    const at = new Date().toISOString()
    const folded = (markdown: string): string => transform(foldAtlasCounters(markdown, md => readSheetFromNote(md, fromYaml), at, path))
    const reads = await readsAfter(path, folded)
    const version = catalogs?.atlas?.version() ?? null
    await vault.write(path, markdown =>
      withAtlasMirror(folded(markdown), undefined, catalogs, { ...reads, limit: () => propertiesLimit(version, markdown) }),
    )
  }

  const queued = (path: string, transform: (markdown: string) => string): Promise<void> => {
    if (!readLists && !readTemplate) return write(path, transform)
    const turn = (queue.get(path) ?? Promise.resolve()).catch(() => undefined).then(() => write(path, transform))
    queue.set(path, turn)
    const done = (): void => {
      if (queue.get(path) === turn) queue.delete(path)
    }
    turn.then(done, done)
    return turn
  }

  return {
    notesIn: folder => vault.notesIn(folder),
    notesUnder: folder => vault.notesUnder(folder),
    read: path => vault.read(path),
    write: queued,
    // A move changes no contents, so there is no mirror to refresh (MYDND-384).
    move: (from, to) => vault.move(from, to),
  }
}
