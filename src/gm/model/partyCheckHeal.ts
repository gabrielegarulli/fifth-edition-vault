// The Party check's healing half: what each character can heal, shield or
// shrug off, read from their sheet, and the "with healing" verdict it gives.

import type { Sheet } from '../../characterModel'
import type { CheckPc } from './partyCheckRead'
import { clamp, verdictFor, type Verdict } from './partyCheckVerdict'

/**
 * The verdict in `partyCheck.ts` counts no healing, and its thresholds were
 * calibrated that way. This one reads each sheet for healing, temporary HP and
 * damage reduction, spends them the way a table would, and rates the damage
 * taken against party HP + healing spent + temporary HP, on the same
 * thresholds. The method is ported from the Character Studio Monster Builder,
 * with its author's agreement (PR #343).
 *
 * ## SRD 5.2.1 only
 *
 * Every source here is in the SRD: the healing spells' dice are its numbers,
 * the class features are its classes' (Second Wind, Lay on Hands, the Life
 * Domain's Preserve Life, the Rogue's Uncanny Dodge), the species traits its
 * species' (the Orc's Relentless Endurance, the Goliath's Stone's Endurance).
 *
 * ## What it cannot see
 *
 * - **Potions.** A character's inventory is not on the sheet.
 * - **Upcasting.** A healing spell is counted at its lowest level, so a party
 *   with high slots heals more than this says.
 * - **Concentration and set-up spells** (Aura of Vitality, Prayer of Healing's
 *   ten minutes) are left out: neither is a heal in the middle of a fight.
 * - **One healing spell at a time.** A caster's healing slots go on one spell,
 *   the bonus-action one if they know one (Healing Word), else the biggest,
 *   and only the slots it cannot use go on to the next. A cleric with Healing
 *   Word and Cure Wounds is counted casting Healing Word only, which heals less
 *   per slot and costs no attack.
 */

/** Something that puts hit points back. */
export interface HealSource {
  name: string
  /** Average HP per use, before multiplying by targets. */
  avg: number
  uses: number
  /** Uses come from spell slots. */
  slot: boolean
  /** The spell's level, on a `slot` source: a slot below it cannot cast it. */
  level?: number
  /** A bonus action, so it costs no attack. */
  bonus: boolean
  /** Only on themselves (Second Wind). */
  self: boolean
  targets: number
  /** A reaction (Stone's Endurance), so it costs nothing at all. */
  reaction?: boolean
}

/** Temporary hit points: before the fight (`pre`) or every round (`round`). */
export interface TempSource {
  name: string
  kind: 'pre' | 'round'
  avg: number
  targets: number
  slot: boolean
  /** Hit points the maximum rises by (Aid), not temporary ones: it adds to everything else. */
  raisesMax?: boolean
}

export interface HealKit {
  sources: HealSource[]
  temp: TempSource[]
  /** Rogue 5+: halves one attack's damage a round. */
  uncannyDodge: boolean
  /** Spell slots per level, `{ 1: 4, 2: 3 }`. */
  slots: Readonly<Record<number, number>>
  /** Times they get back up on their own (Relentless Endurance). */
  selfPickups: number
}

/** SRD 5.2.1 healing spells a party casts mid-fight, at their lowest level. */
const SRD_HEALING: Record<
  string,
  { level: number; dice: [number, number] | null; flat: number; mod: boolean; bonus: boolean; targets: number }
> = {
  'cure wounds': { level: 1, dice: [2, 8], flat: 0, mod: true, bonus: false, targets: 1 },
  'healing word': { level: 1, dice: [2, 4], flat: 0, mod: true, bonus: true, targets: 1 },
  'mass healing word': { level: 3, dice: [2, 4], flat: 0, mod: true, bonus: true, targets: 6 },
  'mass cure wounds': { level: 5, dice: [5, 8], flat: 0, mod: true, bonus: false, targets: 6 },
  heal: { level: 6, dice: null, flat: 70, mod: false, bonus: false, targets: 1 },
}

/** The slots a spell of `level` can be cast from: its own level's and every higher one's. */
const slotsFrom = (slots: Readonly<Record<number, number>>, level: number): number =>
  Object.entries(slots).reduce((s, [l, n]) => (Number(l) >= level ? s + n : s), 0)

const avgDice = (n: number, d: number): number => (n * (d + 1)) / 2

/** `1d10+5` → 10.5. Only the shapes a resource's roll is written in. */
function rollAverage(formula: string | null | undefined): number | null {
  const m = /^\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(String(formula ?? ''))
  if (!m) return null
  return avgDice(Number(m[1]), Number(m[2])) + (m[4] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0)
}

/** A class's level off the sheet's `classes` line (`Fighter 5 / Cleric 3`). */
export function classLevel(classes: string | null | undefined, name: string): number {
  for (const m of String(classes ?? '').matchAll(/([A-Za-z]+)(?:\s*\([^)]*\))?\s+(\d+)/g)) {
    if (m[1].toLowerCase() === name.toLowerCase()) return Number(m[2])
  }
  return 0
}

/** What a character brings to keep the party up, from their sheet. */
export function healKit(sheet: Sheet): HealKit {
  const slots: Record<number, number> = {}
  for (const [level, n] of Object.entries(sheet.spell_slots ?? {})) {
    if (Number(level) > 0 && Number(n) > 0) slots[Number(level)] = Number(n)
  }
  const kit: HealKit = { sources: [], temp: [], uncannyDodge: false, slots, selfPickups: 0 }
  const mod = sheet.spellcasting?.mod ?? 0
  const abilityMod = (label: string): number => sheet.abilities?.find(a => a.label.slice(0, 3).toUpperCase() === label)?.mod ?? 0

  const spells = new Set(
    [...(sheet.spells ?? []).flatMap(l => l.spells), ...(sheet.granted_spells ?? []).map(g => g.name)].map(s => s.toLowerCase()),
  )

  const castable = (name: string, level: number): boolean => spells.has(name) && slotsFrom(slots, level) > 0
  for (const [name, s] of Object.entries(SRD_HEALING)) {
    if (!castable(name, s.level)) continue
    kit.sources.push({
      name: name.replace(/\b\w/g, c => c.toUpperCase()),
      avg: (s.dice ? avgDice(s.dice[0], s.dice[1]) : 0) + s.flat + (s.mod ? mod : 0),
      uses: 0,
      slot: true,
      level: s.level,
      bonus: s.bonus,
      self: false,
      targets: s.targets,
    })
  }
  if (castable('aid', 2)) kit.temp.push({ name: 'Aid', kind: 'pre', avg: 5, targets: 3, slot: true, raisesMax: true })
  if (castable('false life', 1)) kit.temp.push({ name: 'False Life', kind: 'pre', avg: avgDice(2, 4) + 4, targets: 1, slot: true })
  if (castable('heroism', 1)) kit.temp.push({ name: 'Heroism', kind: 'round', avg: mod, targets: 1, slot: true })

  const resource = (name: string) => (sheet.class_resources ?? []).find(r => r.name.toLowerCase() === name.toLowerCase())
  const secondWind = resource('Second Wind')
  if (secondWind) {
    kit.sources.push({
      name: 'Second Wind',
      avg: rollAverage(secondWind.roll) ?? 5.5 + classLevel(sheet.classes, 'Fighter'),
      uses: secondWind.uses || 1,
      slot: false,
      bonus: true,
      self: true,
      targets: 1,
    })
  }
  const layOnHands = resource('Lay on Hands')
  if (layOnHands) {
    // A pool of points: one "use" is the whole pool, spent as needed.
    kit.sources.push({ name: 'Lay on Hands', avg: layOnHands.uses, uses: 1, slot: false, bonus: true, self: false, targets: 1 })
  }
  const cleric = classLevel(sheet.classes, 'Cleric')
  const channel = resource('Channel Divinity')
  if (cleric >= 3 && channel && (sheet.subclasses ?? []).some(s => /\blife\b/i.test(s))) {
    kit.sources.push({ name: 'Preserve Life', avg: 5 * cleric, uses: channel.uses || 1, slot: false, bonus: false, self: false, targets: 1 })
  }

  kit.uncannyDodge = classLevel(sheet.classes, 'Rogue') >= 5
  const race = String(sheet.race ?? '')
  if (/\borc\b/i.test(race)) kit.selfPickups = 1
  if (/Stone's Endurance/i.test(JSON.stringify(sheet.feature_picks ?? []) + ' ' + race)) {
    kit.sources.push({
      name: "Stone's Endurance",
      avg: 6.5 + abilityMod('CON'),
      uses: sheet.proficiency_bonus || 2,
      slot: false,
      bonus: true,
      self: true,
      targets: 1,
      reaction: true,
    })
  }
  return kit
}

// ---------------------------------------------------------------- the model

/** The share of the spell slots left that a party spends on healing in one fight; the rest goes to other spells. */
export const SLOTS_SPENT_ON_HEALING = 0.5

export interface HealingInput {
  party: readonly CheckPc[]
  /** Rounds and damage taken from the no-healing fight. */
  rounds: number
  damageTaken: number
  partyHp: number
  /** The party's damage per round against its first target, regeneration taken off. */
  partyDpr: number
  /** Each character's damage per round from their action, and from their bonus action. */
  actionDpr: readonly number[]
  bonusDpr: readonly number[]
  /** Attack rolls in the hardest-hitting monster's ordinary turn, for Uncanny Dodge. */
  attacksPerTurn: number
  /** 1 = a fresh party, 0 = nothing left; scales slots and uses. */
  resources: number
}

export interface HealUse {
  name: string
  who: string
  used: number
  hp: number
}

export interface HealingResult {
  verdict: Verdict
  fraction: number
  rounds: number
  /** HP put back, temporary HP spent, damage reduced. */
  healed: number
  temp: number
  reduced: number
  /** Rounds the turns spent healing add to the fight. */
  extraRounds: number
  used: HealUse[]
  /** A heal that is not worth its turn here, and why. */
  notes: string[]
  /**
   * Per character: what can pick them back up from 0 HP. `shared` counts the
   * other characters' heals, one pool the whole party draws on, so it is not
   * theirs alone; `own` is Relentless Endurance. `by` names the shared heals.
   */
  pickups: Array<{ name: string; shared: number; own: number; by: string }>
}

interface Row {
  pc: CheckPc
  sources: Array<HealSource & { who: string; row: Row; cost: number; usedNow: number; skip: boolean }>
  /** What Aid adds to the maximum: it stacks with the temporary HP below. */
  raised: number
  /** The largest temporary HP cast before the fight, and the largest given every round. */
  temp: number
  tempRound: number
  drMult: number
  selfPick: number
  selfHealed: number
}

const f1 = (x: number): string => x.toFixed(1)

/**
 * How many times each healing spell is cast, in the order given, from `budget`
 * slots. A spell uses only slots of its level or higher, the lowest first, so a
 * Healing Word does not spend the slot a Heal needs; what a spell cannot use
 * goes on to the next (MYDND-404). Before, a Cleric 11's *Heal* was cast from
 * first-level slots.
 */
export function castsFromSlots(
  slots: Readonly<Record<number, number>>,
  budget: number,
  levels: readonly number[],
): number[] {
  const left = Object.entries(slots)
    .map(([level, n]) => ({ level: Number(level), n }))
    .sort((a, b) => a.level - b.level)
  let toSpend = budget
  return levels.map(level => {
    let casts = 0
    for (const slot of left) {
      if (slot.level < level) continue
      const k = Math.min(slot.n, toSpend)
      slot.n -= k
      toSpend -= k
      casts += k
    }
    return casts
  })
}

/**
 * The fight again, with the party's healing in it.
 *
 * 1. **Healing is extra party HP.** The answer is damage taken over party HP +
 *    healing spent + temporary HP, so the thresholds keep their meaning.
 * 2. **A turn spent healing costs that turn's damage.** The fight runs longer,
 *    and a heal is only used when it saves more than the monsters deal in the
 *    time it adds. Bonus-action and reaction heals cost little or nothing, so
 *    they go first; then the cheapest per HP.
 * 3. **Pick-ups:** a character at 0 HP can be healed by someone else, not by
 *    their own Second Wind.
 * 4. **Resources left** scales slots and uses: the second fight of the day is
 *    not the first. Half of the slots left are assumed to go on healing, each
 *    on a spell of its level or lower (`castsFromSlots`).
 * 5. **Temporary HP and damage reduction** come off the damage before healing.
 *    Temporary HP do not stack, so a character with False Life and Heroism has
 *    the larger; Aid raises the maximum instead, and adds to either.
 */
export function healingCheck(input: HealingInput): HealingResult {
  const { party, rounds, damageTaken, partyHp, attacksPerTurn } = input
  const n = party.length
  const R = clamp(input.resources, 0, 1)
  const empty: HealingResult = {
    verdict: verdictFor(partyHp ? damageTaken / partyHp : 0),
    fraction: partyHp ? damageTaken / partyHp : 0,
    rounds,
    healed: 0,
    temp: 0,
    reduced: 0,
    extraRounds: 0,
    used: [],
    notes: [],
    pickups: party.map(pc => ({ name: pc.name, shared: 0, own: 0, by: '' })),
  }
  if (n === 0 || !(rounds > 0)) return empty

  const monsterDpr = damageTaken / rounds
  const partyDpr = Math.max(0.1, input.partyDpr)

  const rows: Row[] = party.map((pc, i) => {
    const kit: HealKit = pc.heal ?? { sources: [], temp: [], uncannyDodge: false, slots: {}, selfPickups: 0 }
    const row: Row = { pc, sources: [], raised: 0, temp: 0, tempRound: 0, drMult: 1, selfPick: R > 0 ? kit.selfPickups : 0, selfHealed: 0 }
    if (kit.uncannyDodge && attacksPerTurn > 0) row.drMult *= 1 - 0.5 / Math.max(1, attacksPerTurn)

    const add = (s: HealSource): void => {
      const cost = s.reaction ? 0 : s.bonus ? (input.bonusDpr[i] ?? 0) : (input.actionDpr[i] ?? 0)
      row.sources.push({ ...s, who: pc.name, row, cost, usedNow: 0, skip: false })
    }
    const slots = slotsFrom(kit.slots, 1)
    // Slots go on the bonus-action spell when they have one, then the biggest.
    const spells = kit.sources
      .filter(s => s.slot)
      .map(s => ({ ...s, avg: s.avg * Math.min(s.targets, n) }))
      .sort((a, b) => Number(b.bonus) - Number(a.bonus) || b.avg - a.avg)
    const casts = castsFromSlots(
      Object.fromEntries(Object.entries(kit.slots).map(([level, count]) => [level, Math.round(count * R)])),
      Math.floor(slots * R * SLOTS_SPENT_ON_HEALING),
      spells.map(s => s.level ?? 1),
    )
    spells.forEach((s, at) => {
      if (casts[at] > 0) add({ ...s, uses: casts[at] })
    })
    for (const s of kit.sources.filter(x => !x.slot)) {
      const pool = s.name === 'Lay on Hands'
      const uses = pool ? (R > 0 ? 1 : 0) : Math.round(s.uses * R)
      const avg = pool ? s.avg * R : s.avg * Math.min(s.targets, n)
      if (uses > 0 && avg > 0) add({ ...s, avg, uses })
    }
    if (R > 0) {
      for (const t of kit.temp) {
        if (t.slot && slots === 0) continue
        const amount = t.kind === 'round' ? t.avg : t.avg * Math.min(t.targets, n)
        if (t.raisesMax) row.raised += amount
        else if (t.kind === 'round') row.tempRound = Math.max(row.tempRound, amount)
        else row.temp = Math.max(row.temp, amount)
      }
    }
    return row
  })

  const drm = rows.reduce((s, r) => s + r.drMult, 0) / n
  const all = rows.flatMap(r => r.sources)
  const worth = (s: Row['sources'][number]): boolean => s.cost <= 0 || s.avg > (s.cost * monsterDpr * drm) / partyDpr
  const order = [...all].sort((a, b) => a.cost / a.avg - b.cost / b.avg)

  let extra = 0
  let healed = 0
  let temp = 0
  let total = 0
  for (let it = 0; it < 6; it++) {
    const length = rounds + extra
    let need = (damageTaken + extra * monsterDpr) * drm
    const tempAll = rows.reduce(
      (s, r) => s + r.raised + Math.max(r.temp, Math.min(r.tempRound, (monsterDpr * drm) / n) * length),
      0,
    )
    temp = Math.min(tempAll, need)
    need -= temp
    healed = 0
    let lost = 0
    for (const s of order) {
      s.usedNow = 0
      s.skip = false
    }
    for (const r of rows) r.selfHealed = 0
    for (const s of order) {
      if (need - healed <= 0.5) break
      if (!worth(s)) {
        s.skip = true
        continue
      }
      const cap = s.self ? Math.max(0, need / n - s.row.selfHealed) : Infinity
      const amount = Math.min(s.avg * s.uses, need - healed, cap)
      if (amount <= 0) continue
      const k = Math.min(s.uses, Math.ceil(amount / s.avg))
      s.usedNow = k
      healed += amount
      lost += k * s.cost
      if (s.self) s.row.selfHealed += amount
    }
    const next = lost / partyDpr
    total = need + temp
    const settled = Math.abs(next - extra) < 0.01
    extra = next
    if (settled) break
  }

  const fraction = partyHp ? total / (partyHp + healed + temp) : 0
  const notes = all
    .filter(s => s.skip && s.uses > 0)
    .map(
      s =>
        `${s.name} (${s.who}) isn't worth its turn here: it heals about ${f1(s.avg)}, but the ${f1(s.cost)} damage that turn would have done lets the fight run long enough for the monsters to deal about ${f1((s.cost * monsterDpr * drm) / partyDpr)}.`,
    )
  const pickups = rows.map(r => {
    const by = all.filter(s => !s.self && s.row !== r && s.uses > 0)
    const names = [...new Set(by.map(s => s.name))]
    return { name: r.pc.name, shared: by.reduce((a, s) => a + s.uses, 0), own: r.selfPick, by: names.join(', ') }
  })

  return {
    verdict: verdictFor(fraction),
    fraction,
    rounds: rounds + extra,
    healed,
    temp,
    reduced: (damageTaken + extra * monsterDpr) * (1 - drm),
    extraRounds: extra,
    used: all.filter(s => s.usedNow > 0).map(s => ({ name: s.name, who: s.who, used: s.usedNow, hp: s.usedNow * s.avg })),
    notes,
    pickups,
  }
}
