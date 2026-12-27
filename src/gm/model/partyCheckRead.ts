// The Party check's reading half: a character off their sheet, a monster off
// its statblock fence, and the numbers in a stat block's prose.

import { cantripTier, flattenSaves, statblockAc, statblockHp, type StatblockFence } from '../../compendium'
import type { Sheet } from '../../characterModel'
import { healKit, type HealKit } from './partyCheckHeal'

/**
 * The Party check's reading half: a character off their sheet, a monster off
 * its `statblock` fence, and the numbers in a stat block's prose. The maths is
 * `partyCheck.ts`'s. No `obsidian` import and no React.
 */

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'
export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']
const ABILITY_WORDS: Record<string, Ability> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
}
const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
  'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
] as const
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

const abilityMod = (score: number): number => Math.floor((score - 10) / 2)

// ---------------------------------------------------------------- dice

/** `2d6 + 5` → its average (12) and the average of its dice alone (7), which is what a crit adds. */
export function diceAverage(formula: string | null | undefined): { avg: number; dice: number } | null {
  const s = String(formula ?? '').replace(/\s+/g, '')
  if (!/^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/i.test(s)) return null
  let avg = 0
  let dice = 0
  for (const m of s.matchAll(/([+-]?)(\d+)(?:d(\d+))?/gi)) {
    const sign = m[1] === '-' ? -1 : 1
    if (m[3]) {
      const v = (Number(m[2]) * (Number(m[3]) + 1)) / 2
      avg += sign * v
      dice += sign * v
    } else {
      avg += sign * Number(m[2])
    }
  }
  return { avg, dice }
}

// ---------------------------------------------------------------- a monster's actions

/** One stat block entry, read for the numbers the rating needs. */
export interface ParsedAction {
  name: string
  /** Attack bonus, or `null` for an action without an attack roll. */
  attack: number | null
  /** Save DC and ability, or `null`. */
  dc: number | null
  ability: Ability | null
  /** A successful save halves the damage. */
  half: boolean
  /** Average damage on a hit or failed save. */
  damage: number
  /** Average of the dice alone: what a critical hit adds. */
  dice: number
  types: string[]
  /** A save effect that catches several creatures (`each creature in a 60-foot Cone`). */
  area: boolean
  /** The chance per round it has recharged (`Recharge 5–6` → 1/3), or `null`. */
  recharge: number | null
  /** Uses per day (`3/Day`), or `null`. */
  perDay: number | null
  multiattack: boolean
  /** Legendary action cost (`Costs 2 Actions`), 1 otherwise. */
  cost: number
  desc: string
}

const RE_ATTACK = [/Attack(?: Roll)?:\*?\s*([+-]\s*\d+)/i, /([+-]\s*\d+)\s+to hit/i]
const RE_SAVE_2024 = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\*?\s*DC\s*(\d+)/i
const RE_SAVE_2014 = /DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)/i
/** `13 (1d10 + 8) Slashing`: the average, the dice, and the word after them. */
const RE_DAMAGE = /(\d+)\s*\(\s*(\d+)\s*d\s*(\d+)(?:\s*([+-])\s*(\d+))?\s*\)\s*([A-Za-z]+)?/g
const RE_AREA =
  /\beach (?:creature|target)\b|\bcreatures? (?:with)?in\b|\b\d+-foot(?:-radius)?[- ](?:cone|line|cube|sphere|radius|emanation|cylinder)\b/i

export function parseAction(entry: { name?: unknown; desc?: unknown }): ParsedAction {
  const name = String(entry.name ?? '')
  // The bestiary writes `5–6` with an en dash; a PDF copy can carry other junk there.
  const desc = String(entry.desc ?? '').replace(/\s+/g, ' ')

  let attack: number | null = null
  for (const re of RE_ATTACK) {
    const m = re.exec(desc)
    if (m) {
      attack = Number(m[1].replace(/\s+/g, ''))
      break
    }
  }

  let dc: number | null = null
  let ability: Ability | null = null
  const s24 = RE_SAVE_2024.exec(desc)
  const s14 = RE_SAVE_2014.exec(desc)
  if (s24) {
    dc = Number(s24[2])
    ability = ABILITY_WORDS[s24[1].toLowerCase()] ?? null
  } else if (s14) {
    dc = Number(s14[1])
    ability = ABILITY_WORDS[s14[2].toLowerCase()] ?? null
  }

  // Damage groups: "plus" adds one, "or" offers the larger of two, and damage
  // that only happens "if" something else did is not counted.
  const groups: Array<{ avg: number; dice: number; type: string }> = []
  let lastEnd = -1
  for (const m of desc.matchAll(RE_DAMAGE)) {
    const end = (m.index ?? 0) + m[0].length
    const between = lastEnd >= 0 ? desc.slice(lastEnd, m.index) : ''
    const alternative = groups.length > 0 && /\bor\b/i.test(between) && !/\bplus\b/i.test(between)
    // An extra "plus … damage if the attack roll had Advantage" is conditional;
    // an alternative "or … damage if used with two hands" is a choice, and kept.
    if (!alternative && groups.length > 0 && /^\s*damage\s+if\b/i.test(desc.slice(end, end + 30))) {
      lastEnd = end
      continue
    }
    const n = Number(m[2])
    const d = Number(m[3])
    const flat = m[5] ? (m[4] === '-' ? -1 : 1) * Number(m[5]) : 0
    const g = { avg: (n * (d + 1)) / 2 + flat, dice: (n * (d + 1)) / 2, type: (m[6] ?? '').toLowerCase() }
    if (alternative) {
      if (g.avg > groups[groups.length - 1].avg) groups[groups.length - 1] = g
    } else {
      groups.push(g)
    }
    lastEnd = end
  }

  const recharge = /Recharge (\d)/i.exec(name)
  const perDay = /\((\d)\/Day/i.exec(name)
  const cost = /Costs (\d) Actions/i.exec(name + ' ' + desc)

  return {
    name,
    attack: Number.isFinite(attack) ? attack : null,
    dc,
    ability,
    half: /Success:\*?\s*Half damage|half as much/i.test(desc),
    damage: groups.reduce((s, g) => s + g.avg, 0),
    dice: groups.reduce((s, g) => s + g.dice, 0),
    types: groups.map(g => g.type).filter(t => (DAMAGE_TYPES as readonly string[]).includes(t)),
    area: attack === null && dc !== null && RE_AREA.test(desc),
    recharge: recharge ? (7 - Number(recharge[1])) / 6 : null,
    perDay: perDay ? Number(perDay[1]) : /Recharges after a (?:Short|Long)/i.test(name) ? 1 : null,
    multiattack: /^multiattack/i.test(name.trim()),
    cost: cost ? Number(cost[1]) : 1,
    desc,
  }
}

const baseName = (n: string): string => n.replace(/\s*\(.*?\)\s*/g, ' ').trim().toLowerCase()
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The attack routines a Multiattack (or a legendary action) describes, against
 * the creature's own actions: `makes three Rend attacks` → `[[Rend × 3]]`.
 * An "or" in the prose gives alternatives, each its own routine.
 */
export function multiattackRoutines(
  desc: string,
  actions: readonly ParsedAction[],
): Array<Array<{ action: ParsedAction; count: number }>> {
  const alternatives = desc.split(/\.\s+Or\b|\bor\s+(?=(?:one|two|three|four|five|\d+)\b)/i)
  const out: Array<Array<{ action: ParsedAction; count: number }>> = []
  for (const alt of alternatives) {
    const low = alt.toLowerCase()
    const routine: Array<{ action: ParsedAction; count: number }> = []
    for (const a of actions) {
      const nm = baseName(a.name)
      if (!nm || a.multiattack) continue
      const forms = [...new Set([nm, nm.replace(/s$/, ''), nm + 's'])].map(escapeRe).join('|')
      const counted = new RegExp(`\\b(one|two|three|four|five|six|\\d+)\\s+(?:[a-z']+\\s+){0,3}?(?:${forms})\\b`).exec(low)
      if (counted) routine.push({ action: a, count: NUMBER_WORDS[counted[1]] ?? (Number(counted[1]) || 1) })
      else if (new RegExp(`\\b(?:${forms})\\b`).test(low)) routine.push({ action: a, count: 1 })
    }
    if (routine.length === 0) {
      // "makes two attacks", naming none: the best attack, that many times.
      const generic = /makes (one|two|three|four|five|six|\d+)\s+(?:\w+\s+)?attacks?/.exec(low)
      const best = actions
        .filter(a => !a.multiattack && a.attack !== null)
        .reduce<ParsedAction | null>((b, a) => (b === null || a.damage > b.damage ? a : b), null)
      if (generic && best) routine.push({ action: best, count: NUMBER_WORDS[generic[1]] ?? Number(generic[1]) })
    }
    if (routine.length > 0) out.push(routine)
  }
  return out
}

// ---------------------------------------------------------------- the two sides

/** A character, as the rating needs it. */
export interface CheckPc {
  name: string
  ac: number
  hp: number
  saves: Record<Ability, number>
  options: PcOption[]
  /** Attacks per Attack action (Extra Attack). */
  attacksPerAction: number
  /** What they can heal, shield or shrug off, for the "with healing" verdict. Absent: none. */
  heal?: HealKit
}

export interface PcOption {
  name: string
  kind: 'attack' | 'save'
  /** Attack bonus, for `kind: 'attack'`. */
  bonus: number
  /** Save DC and ability, for `kind: 'save'`. */
  dc: number
  ability: Ability | null
  half: boolean
  damage: number
  dice: number
  types: string[]
  /** Made with the Attack action, so Extra Attack repeats it. */
  weapon: boolean
  bonusAction: boolean
  /** How many times one use rolls it (Eldritch Blast's beams). */
  count: number
}

/** A monster, as the rating needs it. */
export interface CheckMonster {
  name: string
  ac: number
  hp: number
  /** The CR the stat block states, if it states one. */
  listedCr: number | null
  saves: Record<Ability, number>
  resistances: string[]
  immunities: string[]
  vulnerabilities: string[]
  actions: ParsedAction[]
  legendary: ParsedAction[]
  legendaryUses: number
  regeneration: number
}

/**
 * Attacks per Attack action, off a sheet's `classes` line
 * (`Fighter 11`, `Rogue (Soulknife) 13`, `Fighter 5 / Wizard 3`).
 *
 * SRD 5.2.1's class tables: Barbarian, Monk, Paladin and Ranger get a second
 * attack at 5; the Fighter gets two at 5, three at 11 and four at 20. Extra
 * Attack from several classes does not stack, so it is the largest.
 */
export function attacksPerAction(classes: string | null | undefined): number {
  let n = 1
  for (const m of String(classes ?? '').matchAll(/([A-Za-z]+)(?:\s*\([^)]*\))?\s+(\d+)/g)) {
    const cls = m[1].toLowerCase()
    const lvl = Number(m[2])
    if (cls === 'fighter') n = Math.max(n, lvl >= 20 ? 4 : lvl >= 11 ? 3 : lvl >= 5 ? 2 : 1)
    else if (['barbarian', 'monk', 'paladin', 'ranger'].includes(cls) && lvl >= 5) n = Math.max(n, 2)
  }
  return n
}

/**
 * SRD 5.2.1 damage cantrips: their base dice, type, and attack or save. The
 * numbers only; the sheet lists a cantrip by name and nothing else. Acid
 * Splash's second creature is not counted: a character is rated against one
 * monster at a time.
 */
const SRD_CANTRIPS: Record<string, { dice: [number, number]; type: string; save?: Ability; beams?: boolean }> = {
  'acid splash': { dice: [1, 6], type: 'acid', save: 'dex' },
  'chill touch': { dice: [1, 10], type: 'necrotic' },
  'eldritch blast': { dice: [1, 10], type: 'force', beams: true },
  'fire bolt': { dice: [1, 10], type: 'fire' },
  'poison spray': { dice: [1, 12], type: 'poison' },
  'produce flame': { dice: [1, 8], type: 'fire' },
  'ray of frost': { dice: [1, 8], type: 'cold' },
  'sacred flame': { dice: [1, 8], type: 'radiant', save: 'dex' },
  'shocking grasp': { dice: [1, 8], type: 'lightning' },
  'vicious mockery': { dice: [1, 6], type: 'psychic', save: 'wis' },
}

/** A character from their sheet. `hp` overrides the sheet's, for the encounter's own count. */
export function pcFromSheet(sheet: Sheet, hp?: number | null, ac?: number | null): CheckPc {
  const saves = Object.fromEntries(ABILITIES.map(a => [a, 0])) as Record<Ability, number>
  for (const ab of sheet.abilities ?? []) {
    const k = ab.label.slice(0, 3).toLowerCase() as Ability
    if (ABILITIES.includes(k)) saves[k] = ab.mod
  }
  for (const s of sheet.saves ?? []) {
    const k = s.label.slice(0, 3).toLowerCase() as Ability
    if (ABILITIES.includes(k)) saves[k] = s.total
  }

  const options: PcOption[] = []
  for (const a of sheet.attacks ?? []) {
    if (a.source === 'item' && a.equipped === false) continue
    if (a.activation === 'reaction') continue
    // A row that rolls no attack (a save, or damage that simply happens; MYDND-345) does not say which,
    // so neither its odds nor its DC can be read: left out, like the riders the panel's footnote names.
    if (a.attack === null) continue
    const base = diceAverage(a.damage)
    if (!base) continue
    let damage = base.avg
    let dice = base.dice
    const types = a.damageType ? [a.damageType.toLowerCase()] : []
    for (const extra of a.extraDamage ?? []) {
      const e = diceAverage(extra.formula)
      if (e) {
        damage += e.avg
        dice += e.dice
      }
    }
    options.push({
      name: a.name,
      kind: 'attack',
      bonus: a.attack,
      dc: 0,
      ability: null,
      half: false,
      damage,
      dice,
      types,
      weapon: a.source === 'item' || /unarmed strike/i.test(a.name),
      bonusAction: a.activation === 'bonus action',
      count: 1,
    })
  }

  const casting = sheet.spellcasting
  if (casting) {
    const known = new Set(options.map(o => o.name.toLowerCase()))
    const cantrips = (sheet.spells ?? []).filter(l => l.level === 0).flatMap(l => l.spells)
    const tier = cantripTier(sheet.level ?? 1)
    for (const spell of cantrips) {
      const key = spell.toLowerCase()
      const c = SRD_CANTRIPS[key]
      if (!c || known.has(key)) continue
      // A cantrip's dice grow at 5, 11 and 17; Eldritch Blast's beams do instead.
      const n = c.beams ? c.dice[0] : c.dice[0] * (tier + 1)
      const avg = (n * (c.dice[1] + 1)) / 2
      options.push({
        name: spell,
        kind: c.save ? 'save' : 'attack',
        bonus: casting.attack,
        dc: casting.dc,
        ability: c.save ?? null,
        half: false,
        damage: avg,
        dice: avg,
        types: [c.type],
        weapon: false,
        bonusAction: false,
        count: c.beams ? tier + 1 : 1,
      })
    }
  }

  return {
    name: sheet.name,
    ac: ac ?? sheet.ac ?? 10,
    hp: Math.max(1, hp ?? sheet.hp?.max ?? 1),
    saves,
    options,
    attacksPerAction: attacksPerAction(sheet.classes),
    heal: healKit(sheet),
  }
}

/** The types an attack clause (`from nonmagical attacks`) is about. */
const WEAPON_TYPES = ['bludgeoning', 'piercing', 'slashing']

/** A 2014 "from nonmagical attacks" clause. Silver and adamantine still count: most weapons are neither. */
const NONMAGICAL = /non-?magical/
/** A vulnerability to one kind of weapon: "from silvered attacks", "from weapons wielded by …". */
const FROM_A_WEAPON = /\bfrom\b/

/**
 * The damage types named in a defences line: `Fire; Bludgeoning, Piercing` → `['bludgeoning', …]`.
 *
 * A clause `depends` matches turns on the weapon, which the sheet does not say,
 * so its weapon types are left out. **Only those**: the Lore exporter joins every
 * defence with a comma, so `Cold, Bludgeoning, Piercing, Slashing from nonmagical
 * attacks` is one part with a plain Cold in it (MYDND-469). The importer puts
 * a `;` between them, and both read the same.
 */
function defenceTypes(value: unknown, depends: RegExp): string[] {
  const parts = (Array.isArray(value) ? value.join(', ') : String(value ?? '')).toLowerCase().split(';')
  return DAMAGE_TYPES.filter(t =>
    parts.some(part => new RegExp(`\\b${t}\\b`).test(part) && !(WEAPON_TYPES.includes(t) && depends.test(part))),
  )
}

const entries = (v: unknown): Array<{ name?: unknown; desc?: unknown }> =>
  Array.isArray(v) ? v.filter((e): e is { name?: unknown; desc?: unknown } => !!e && typeof e === 'object') : []

/**
 * A monster from its `statblock` fence. `hp` and `ac` override it, for the
 * encounter's own count. **Null when neither gives hit points** (`statblockHp`):
 * any number put there would rate a kaiju as if one blow felled it (MYDND-473).
 */
export function monsterFromFence(
  fence: StatblockFence,
  hp?: number | null,
  ac?: number | null,
): CheckMonster | null {
  const hitPoints = hp ?? statblockHp(fence.hp)
  if (hitPoints === null) return null
  const stats = Array.isArray(fence.stats) && fence.stats.length === 6 ? fence.stats.map(Number) : [10, 10, 10, 10, 10, 10]
  const saves = Object.fromEntries(ABILITIES.map((a, i) => [a, abilityMod(stats[i])])) as Record<Ability, number>
  for (const [k, v] of Object.entries(flattenSaves(fence.saves))) {
    const a = ABILITY_WORDS[k.toLowerCase()] ?? (ABILITIES.includes(k.slice(0, 3).toLowerCase() as Ability) ? (k.slice(0, 3).toLowerCase() as Ability) : null)
    if (a) saves[a] = v
  }

  const legendaryText = String(fence.legendary_description ?? '')
  const uses =
    /Legendary Action Uses:\s*(\d+)/i.exec(legendaryText) ?? /take (\d+|one|two|three|four|five) legendary/i.exec(legendaryText)
  const legendary = entries(fence.legendary_actions).map(parseAction)

  const traits = entries(fence.traits)
  let regeneration = 0
  for (const t of traits) {
    const m = /^Regeneration/i.test(String(t.name ?? '')) && /regains (\d+) hit points/i.exec(String(t.desc ?? ''))
    if (m) regeneration = Number(m[1])
  }

  const crRaw = fence.cr
  const listedCr =
    typeof crRaw === 'number'
      ? crRaw
      : typeof crRaw === 'string' && /^\d+\/\d+$/.test(crRaw.trim())
        ? Number(crRaw.split('/')[0]) / Number(crRaw.split('/')[1])
        : typeof crRaw === 'string' && crRaw.trim() !== '' && Number.isFinite(Number(crRaw))
          ? Number(crRaw)
          : null

  return {
    name: String(fence.name ?? 'Monster'),
    ac: ac ?? statblockAc(fence.ac) ?? 10,
    hp: Math.max(1, hitPoints),
    listedCr,
    saves,
    resistances: defenceTypes(fence.resistances, NONMAGICAL),
    immunities: defenceTypes(fence.immunities, NONMAGICAL),
    vulnerabilities: defenceTypes(fence.vulnerabilities, FROM_A_WEAPON),
    actions: [...entries(fence.actions), ...entries(fence.bonus_actions)].map(parseAction),
    legendary,
    legendaryUses: legendary.length === 0 ? 0 : uses ? (NUMBER_WORDS[uses[1].toLowerCase()] ?? Number(uses[1])) : 3,
    regeneration,
  }
}
