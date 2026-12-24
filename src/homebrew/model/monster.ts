// The homebrew monster builder's model (MYDND-341): form state, vocabularies,
// CR benchmarks, attack snippet, emit (frontmatter + Atlas-ready statblock
// fence), Edit round-trip parse, and validation.

import { abilityMod, fmtMod } from '@vault/derive/dnd5e.js'

import {
  CR_DPR_RANGES,
  CR_HP_RANGES,
  CR_STEPS,
  crToIdealAc,
  crToIdealAtk,
  crToIdealDc,
  crToPb,
  crToString,
  crToXp,
  isScalableCr,
  MOVE_MODES,
  parseCr,
  SKILL_TO_ABILITY,
  type MoveMode,
} from '../../compendium'
import { statblockImage } from '../../compendium'
import { exporterSlug, serialiseNote, setFence } from '../../platform'
import type { BuiltNote } from './emit'

export interface MonsterEntryForm {
  name: string
  desc: string
}

export interface MonsterBonusForm {
  /** Lowercase ability (`dexterity`) or skill (`perception`, `sleight of hand`). */
  key: string
  /** Whole number bonus, e.g. `5` or `-1` (a leading `+` is accepted on input). */
  bonus: string
}

export interface MonsterForm {
  kind: 'monster'
  name: string
  source: string
  /** Optional GM notes / lore placed below the `statblock` fence. */
  description: string
  size: string
  creatureType: string
  alignment: string
  /** One of `MONSTER_CRS`: `'—'` or `'0'`, `'1/8'`, `'1/4'`, `'1/2'`, `'1'`..`'30'`. */
  cr: string
  xp: string
  ac: string
  /** Optional armor note without parentheses, e.g. `natural armor`. */
  acNote: string
  hp: string
  hitDice: string
  walkSpeed: string
  flySpeed: string
  hover: boolean
  swimSpeed: string
  climbSpeed: string
  burrowSpeed: string
  initiative: string
  /** Six ability scores: `[str, dex, con, int, wis, cha]`. */
  stats: [string, string, string, string, string, string]
  saves: MonsterBonusForm[]
  skillsaves: MonsterBonusForm[]
  vulnerabilities: string
  resistances: string
  immunities: string
  conditionImmunities: string
  senses: string
  passive: string
  languages: string
  spellcasting: boolean
  /** Vault-relative path to token art, preserved across Edit: `image:` in the frontmatter, and in the fence for Atlas (MYDND-442). */
  image: string
  traits: MonsterEntryForm[]
  actions: MonsterEntryForm[]
  bonusActions: MonsterEntryForm[]
  reactions: MonsterEntryForm[]
  legendaryDescription: string
  legendaryActions: MonsterEntryForm[]
}

export const MONSTER_SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'] as const

export const MONSTER_TYPES = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const

export const MONSTER_ALIGNMENTS = [
  'Unaligned',
  'Lawful Good',
  'Neutral Good',
  'Chaotic Good',
  'Lawful Neutral',
  'Neutral',
  'Chaotic Neutral',
  'Lawful Evil',
  'Neutral Evil',
  'Chaotic Evil',
  'Any Alignment',
] as const

export const MONSTER_CRS: readonly string[] = ['—', ...CR_STEPS.map(crToString)]

export const MONSTER_SAVE_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const

export const MONSTER_SKILL_KEYS: readonly string[] = Object.keys(SKILL_TO_ABILITY).sort()

export const MONSTER_ABILITY_SHORT = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const

export interface CrBenchmark {
  cr: number
  xp: number | null
  pb: number
  ac: number
  hp: readonly [number, number]
  atk: number
  dc: number
  dpr: readonly [number, number]
}

const trim = (s: string) => s.trim()
const has = (s: string) => s.trim() !== ''
const whole = (s: string): number | null => (/^-?\d+$/.test(s.trim()) ? Number(s.trim()) : null)
const signedWhole = (s: string): number | null => (/^[+-]?\d+$/.test(s.trim()) ? Number(s.trim()) : null)
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const numStr = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v : '')

function compact(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined))
}

export function emptyMonsterForm(source: string): MonsterForm {
  return {
    kind: 'monster',
    name: '',
    source,
    description: '',
    size: 'Medium',
    creatureType: 'humanoid',
    alignment: '',
    cr: '1',
    xp: '200',
    ac: '12',
    acNote: '',
    hp: '11',
    hitDice: '',
    walkSpeed: '30',
    flySpeed: '',
    hover: false,
    swimSpeed: '',
    climbSpeed: '',
    burrowSpeed: '',
    initiative: '',
    stats: ['10', '10', '10', '10', '10', '10'],
    saves: [],
    skillsaves: [],
    vulnerabilities: '',
    resistances: '',
    immunities: '',
    conditionImmunities: '',
    senses: '',
    passive: '',
    languages: '',
    spellcasting: false,
    image: '',
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryDescription: '',
    legendaryActions: [],
  }
}

/** Non-blocking DMG target band for a standard CR, or `null` for `—` / non-standard. */
export function crBenchmark(cr: string): CrBenchmark | null {
  const n = parseCr(cr)
  if (!isScalableCr(n)) return null
  return {
    cr: n,
    xp: crToXp(n),
    pb: crToPb(n),
    ac: crToIdealAc(n),
    hp: CR_HP_RANGES[String(n)],
    atk: crToIdealAtk(n),
    dc: crToIdealDc(n),
    dpr: CR_DPR_RANGES[String(n)],
  }
}

/** Default initiative string from DEX score (`"+3 (13)"`), or `''` if DEX is invalid. */
export function suggestedInitiative(dexScore: string): string {
  const n = whole(dexScore)
  if (n === null || n < 1 || n > 30) return ''
  const mod = abilityMod(n)
  return `${fmtMod(mod)} (${10 + mod})`
}

/** Default Passive Perception from Perception skill bonus if set, else WIS modifier. */
export function suggestedPassive(wisScore: string, skillsaves: readonly MonsterBonusForm[]): string {
  const perc = skillsaves.find(s => s.key.trim().toLowerCase() === 'perception')
  const percBonus = perc ? signedWhole(perc.bonus) : null
  if (percBonus !== null) return String(10 + percBonus)
  const n = whole(wisScore)
  if (n === null || n < 1 || n > 30) return ''
  return String(10 + abilityMod(n))
}

/**
 * Starter attack prose for an action card so `statblockRolls.ts` immediately
 * renders live attack and damage roll chips in the Bestiary preview.
 */
export function attackSnippet(form: MonsterForm): string {
  const crNum = parseCr(form.cr)
  const pb = isScalableCr(crNum) ? crToPb(crNum) : 2
  const strScore = whole(form.stats[0])
  const dexScore = whole(form.stats[1])
  const bestMod = Math.max(
    strScore !== null && strScore >= 1 && strScore <= 30 ? abilityMod(strScore) : 0,
    dexScore !== null && dexScore >= 1 && dexScore <= 30 ? abilityMod(dexScore) : 0,
  )
  const hitBonus = pb + bestMod
  const avg = Math.max(1, Math.floor(3.5 + bestMod))
  const dice = bestMod === 0 ? '1d6' : bestMod > 0 ? `1d6 + ${bestMod}` : `1d6 - ${Math.abs(bestMod)}`
  return `*Melee Attack Roll:* ${fmtMod(hitBonus)}, reach 5 ft. *Hit:* ${avg} (${dice}) Slashing damage.`
}

/** Format fence `ac`: plain integer when note is blank, `"15 (natural armor)"` when filled. */
export function formatMonsterAc(ac: string, acNote: string): number | string | undefined {
  const n = whole(ac)
  if (n === null) return undefined
  return has(acNote) ? `${n} (${trim(acNote)})` : n
}

/** Parse fence `ac` back into numeric AC and optional parenthetical note. */
export function parseMonsterAc(raw: unknown): { ac: string; acNote: string } {
  if (typeof raw === 'number' && Number.isFinite(raw)) return { ac: String(raw), acNote: '' }
  if (typeof raw === 'string') {
    const noted = /^\s*(\d+)\s*\(([^()]+)\)\s*$/.exec(raw)
    if (noted) return { ac: noted[1], acNote: noted[2].trim() }
    const plain = /^\s*(\d+)\s*$/.exec(raw)
    if (plain) return { ac: plain[1], acNote: '' }
  }
  return { ac: '', acNote: '' }
}

/** Non-walking movement modes in `MOVE_MODES` order for frontmatter `moves`. */
export function monsterMoves(f: Pick<MonsterForm, 'flySpeed' | 'swimSpeed' | 'climbSpeed' | 'burrowSpeed'>): MoveMode[] {
  const map: Record<MoveMode, string> = {
    fly: f.flySpeed,
    swim: f.swimSpeed,
    climb: f.climbSpeed,
    burrow: f.burrowSpeed,
  }
  return MOVE_MODES.filter(mode => {
    const n = whole(map[mode])
    return n !== null && n > 0
  })
}

/** Format fence `speed` line compatible with `BestiaryDetail.tsx` and Atlas `statblockSpeeds.ts`. */
export function formatMonsterSpeed(
  f: Pick<MonsterForm, 'walkSpeed' | 'flySpeed' | 'hover' | 'swimSpeed' | 'climbSpeed' | 'burrowSpeed'>,
): string {
  const parts: string[] = []
  const walk = whole(f.walkSpeed)
  if (walk !== null && walk >= 0) parts.push(`${walk} ft.`)
  const fly = whole(f.flySpeed)
  if (fly !== null && fly > 0) parts.push(`Fly ${fly} ft.${f.hover ? ' (hover)' : ''}`)
  const swim = whole(f.swimSpeed)
  if (swim !== null && swim > 0) parts.push(`Swim ${swim} ft.`)
  const climb = whole(f.climbSpeed)
  if (climb !== null && climb > 0) parts.push(`Climb ${climb} ft.`)
  const burrow = whole(f.burrowSpeed)
  if (burrow !== null && burrow > 0) parts.push(`Burrow ${burrow} ft.`)
  return parts.join(', ')
}

/** Parse a fence `speed` line back into the form's speed inputs. */
export function parseMonsterSpeed(raw: string): Pick<MonsterForm, 'walkSpeed' | 'flySpeed' | 'hover' | 'swimSpeed' | 'climbSpeed' | 'burrowSpeed'> {
  const out = { walkSpeed: '', flySpeed: '', hover: false, swimSpeed: '', climbSpeed: '', burrowSpeed: '' }
  for (const part of raw.split(',').map(s => s.trim()).filter(Boolean)) {
    const walk = /^(\d+)\s*ft\.?$/i.exec(part)
    if (walk) {
      out.walkSpeed = walk[1]
      continue
    }
    const fly = /^fly\s+(\d+)\s*ft\.?(?:\s*\(hover\))?$/i.exec(part)
    if (fly) {
      out.flySpeed = fly[1]
      out.hover = /\(hover\)/i.test(part)
      continue
    }
    const swim = /^swim\s+(\d+)\s*ft\.?$/i.exec(part)
    if (swim) {
      out.swimSpeed = swim[1]
      continue
    }
    const climb = /^climb\s+(\d+)\s*ft\.?$/i.exec(part)
    if (climb) {
      out.climbSpeed = climb[1]
      continue
    }
    const burrow = /^burrow\s+(\d+)\s*ft\.?$/i.exec(part)
    if (burrow) {
      out.burrowSpeed = burrow[1]
    }
  }
  return out
}

const filledEntry = (e: MonsterEntryForm) => has(e.name) || has(e.desc)

function emitEntries(list: readonly MonsterEntryForm[]): Array<Record<string, unknown>> | undefined {
  const items = list
    .filter(filledEntry)
    .map(e => compact({ name: trim(e.name), desc: has(e.desc) ? trim(e.desc) : undefined }))
  return items.length > 0 ? items : undefined
}

function emitBonuses(list: readonly MonsterBonusForm[]): Array<Record<string, number>> | undefined {
  const items: Array<Record<string, number>> = []
  for (const row of list) {
    const k = trim(row.key).toLowerCase()
    const n = signedWhole(row.bonus)
    if (k !== '' && n !== null) items.push({ [k]: n })
  }
  return items.length > 0 ? items : undefined
}

/**
 * Build a homebrew monster note: frontmatter matching `monsters.ts` card keys,
 * `statblock: "inline"` for Atlas VTT 1-click token import, an Atlas-ordered
 * `statblock` fence (no `layout`/`columns`/`forceColumns`), and optional GM
 * notes below the fence (no `# Title` / `*facts*` preamble).
 */
export function monsterNote(f: MonsterForm): BuiltNote {
  const name = trim(f.name)
  const slug = exporterSlug(name)
  const type = has(f.creatureType) ? trim(f.creatureType).toLowerCase() : undefined
  const typeSlug = type ? exporterSlug(type) : ''
  const size = has(f.size) ? trim(f.size) : undefined
  const acNum = whole(f.ac) ?? undefined
  const hpNum = whole(f.hp) ?? undefined
  const walk = whole(f.walkSpeed)
  const moves = monsterMoves(f)
  const legendaryActions = emitEntries(f.legendaryActions)
  const crStr = trim(f.cr)
  const crFm = crStr === '' ? undefined : crStr === '—' ? '—' : (whole(crStr) ?? crStr)
  const xpNum = whole(f.xp) ?? undefined
  const tags = [...new Set(['monster', ...(typeSlug ? [typeSlug] : []), 'homebrew'])]

  const frontmatter = compact({
    title: name,
    source: trim(f.source),
    statblock: 'inline',
    cr: crFm,
    xp: xpNum,
    type,
    size,
    ac: acNum,
    hp: hpNum,
    speed: walk !== null && walk >= 0 ? walk : undefined,
    moves: moves.length > 0 ? moves : undefined,
    legendary: legendaryActions ? true : undefined,
    spellcasting: f.spellcasting ? true : undefined,
    image: has(f.image) ? trim(f.image) : undefined,
    tags,
    aliases: [name],
  })

  const statsNums = f.stats.map(whole)
  const stats = statsNums.every((n): n is number => n !== null) ? statsNums : undefined
  const speedText = formatMonsterSpeed(f)
  const passiveNum = whole(f.passive)

  // Key order tuned for Atlas VTT's 2-column `autoTemplate` grid.
  const fence = compact({
    name,
    size,
    type,
    alignment: has(f.alignment) ? trim(f.alignment) : undefined,
    ac: formatMonsterAc(f.ac, f.acNote),
    hp: hpNum,
    hit_dice: has(f.hitDice) ? trim(f.hitDice) : undefined,
    speed: speedText || undefined,
    initiative: has(f.initiative) ? trim(f.initiative) : undefined,
    stats,
    saves: emitBonuses(f.saves),
    skillsaves: emitBonuses(f.skillsaves),
    vulnerabilities: has(f.vulnerabilities) ? trim(f.vulnerabilities) : undefined,
    resistances: has(f.resistances) ? trim(f.resistances) : undefined,
    immunities: has(f.immunities) ? trim(f.immunities) : undefined,
    condition_immunities: has(f.conditionImmunities) ? trim(f.conditionImmunities) : undefined,
    senses: has(f.senses) ? trim(f.senses) : undefined,
    passive: passiveNum !== null && passiveNum >= 0 ? passiveNum : undefined,
    languages: has(f.languages) ? trim(f.languages) : undefined,
    cr: crStr || undefined,
    image: has(f.image) ? statblockImage(f.image) : undefined,
    traits: emitEntries(f.traits),
    actions: emitEntries(f.actions),
    bonus_actions: emitEntries(f.bonusActions),
    reactions: emitEntries(f.reactions),
    legendary_description: has(f.legendaryDescription) ? trim(f.legendaryDescription) : undefined,
    legendary_actions: legendaryActions,
  })

  const notes = f.description.trim()
  const fenceBlock = setFence('', 'statblock', fence)
  const body = notes ? `\n${fenceBlock}\n${notes}\n` : `\n${fenceBlock}`

  return {
    kind: 'monster',
    slug,
    fileName: `${slug}.md`,
    text: serialiseNote({ frontmatter, body }),
    frontmatter,
    fence,
    fenceLang: 'statblock',
  }
}

const parseEntries = (raw: unknown): MonsterEntryForm[] =>
  Array.isArray(raw)
    ? raw
        .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
        .map(e => ({ name: str(e.name), desc: str(e.desc) }))
    : []

const parseBonuses = (raw: unknown): MonsterBonusForm[] => {
  if (!Array.isArray(raw)) return []
  const out: MonsterBonusForm[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out.push({ key: k.toLowerCase(), bonus: String(v) })
    }
  }
  return out
}

/** Inverse of `monsterNote`: fill a `MonsterForm` from frontmatter, fence, and body prose. */
export function monsterFormOf(fm: Record<string, unknown>, fence: unknown, prose: string): MonsterForm {
  const f = fence && typeof fence === 'object' ? (fence as Record<string, unknown>) : {}
  const { ac, acNote } = parseMonsterAc(f.ac !== undefined ? f.ac : fm.ac)
  const speeds = parseMonsterSpeed(str(f.speed))
  const rawStats = Array.isArray(f.stats) && f.stats.length === 6 ? f.stats.map(numStr) : ['', '', '', '', '', '']
  return {
    ...emptyMonsterForm(''),
    name: str(fm.title),
    source: str(fm.source),
    description: prose.trim(),
    size: str(f.size) || str(fm.size),
    creatureType: str(f.type) || str(fm.type),
    alignment: str(f.alignment),
    cr: f.cr !== undefined ? str(f.cr) : str(fm.cr),
    xp: numStr(fm.xp),
    ac,
    acNote,
    hp: numStr(f.hp !== undefined ? f.hp : fm.hp),
    hitDice: str(f.hit_dice),
    ...speeds,
    initiative: str(f.initiative),
    stats: [rawStats[0], rawStats[1], rawStats[2], rawStats[3], rawStats[4], rawStats[5]],
    saves: parseBonuses(f.saves),
    skillsaves: parseBonuses(f.skillsaves),
    vulnerabilities: str(f.vulnerabilities),
    resistances: str(f.resistances),
    immunities: str(f.immunities),
    conditionImmunities: str(f.condition_immunities),
    senses: str(f.senses),
    passive: numStr(f.passive),
    languages: str(f.languages),
    spellcasting: fm.spellcasting === true,
    image: str(fm.image),
    traits: parseEntries(f.traits),
    actions: parseEntries(f.actions),
    bonusActions: parseEntries(f.bonus_actions),
    reactions: parseEntries(f.reactions),
    legendaryDescription: str(f.legendary_description),
    legendaryActions: parseEntries(f.legendary_actions),
  }
}

function bonusProblems(list: readonly MonsterBonusForm[], noun: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  list.forEach((row, i) => {
    if (!has(row.key) && !has(row.bonus)) return
    const key = trim(row.key).toLowerCase()
    if (!key) out.push(`${noun} ${i + 1} needs a stat.`)
    else if (seen.has(key)) out.push(`${noun} "${key}" is listed more than once.`)
    else seen.add(key)
    if (signedWhole(row.bonus) === null) out.push(`${key ? `${noun} "${key}"` : `${noun} ${i + 1}`} needs a whole number bonus, e.g. 5 or -1.`)
  })
  return out
}

function entryListProblems(list: readonly MonsterEntryForm[], noun: string): string[] {
  const out: string[] = []
  list.filter(filledEntry).forEach((entry, i) => {
    if (!has(entry.name)) out.push(`${noun} ${i + 1} needs a name.`)
  })
  return out
}

/** Monster-specific form validation, called from `formProblems` in `check.ts`. */
export function monsterFormProblems(f: MonsterForm): string[] {
  const out: string[] = []
  if (!has(f.size)) out.push('Pick a size.')
  if (!has(f.creatureType)) out.push('Give it a creature type, e.g. beast or undead.')
  if (!MONSTER_CRS.includes(trim(f.cr))) out.push('Pick a valid Challenge Rating.')
  if (has(f.xp) && (whole(f.xp) === null || whole(f.xp)! < 0)) out.push('XP must be a whole number 0 or higher, or blank.')

  const ac = whole(f.ac)
  if (ac === null || ac <= 0) out.push('Armor Class must be a whole number above 0.')
  if (/[()]/.test(f.acNote)) out.push('The AC note cannot contain parentheses.')

  const hp = whole(f.hp)
  if (hp === null || hp <= 0) out.push('Hit Points must be a whole number above 0.')

  if (has(f.walkSpeed) && (whole(f.walkSpeed) === null || whole(f.walkSpeed)! < 0)) {
    out.push('Walking speed must be a whole number of feet (0 or higher), or blank.')
  }
  const extraSpeeds: ReadonlyArray<[string, string]> = [
    ['Fly', f.flySpeed],
    ['Swim', f.swimSpeed],
    ['Climb', f.climbSpeed],
    ['Burrow', f.burrowSpeed],
  ]
  for (const [label, value] of extraSpeeds) {
    if (has(value) && (whole(value) === null || whole(value)! <= 0)) {
      out.push(`${label} speed must be a whole number of feet above 0, or blank.`)
    }
  }
  if (f.hover && !has(f.flySpeed)) out.push('Hover needs a fly speed.')

  f.stats.forEach((value, i) => {
    const score = whole(value)
    if (score === null || score < 1 || score > 30) out.push(`${MONSTER_ABILITY_SHORT[i]} score must be a whole number from 1 to 30.`)
  })

  if (has(f.passive) && (whole(f.passive) === null || whole(f.passive)! < 0)) {
    out.push('Passive Perception must be a whole number 0 or higher, or blank.')
  }

  out.push(...bonusProblems(f.saves, 'Save'))
  out.push(...bonusProblems(f.skillsaves, 'Skill'))
  out.push(...entryListProblems(f.traits, 'Trait'))
  out.push(...entryListProblems(f.actions, 'Action'))
  out.push(...entryListProblems(f.bonusActions, 'Bonus action'))
  out.push(...entryListProblems(f.reactions, 'Reaction'))
  out.push(...entryListProblems(f.legendaryActions, 'Legendary action'))
  return out
}
