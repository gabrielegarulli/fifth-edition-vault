// The Party check's maths: damage each way, a CR from a stat block's own
// numbers, and the fight played out in expected values. Read below the imports.

import {
  CR_DPR_RANGES,
  CR_HP_RANGES,
  CR_STEPS,
  crToIdealAc,
  crToIdealAtk,
  crToIdealDc,
} from '../../compendium'
import { multiattackRoutines, type Ability, type CheckMonster, type CheckPc, type ParsedAction, type PcOption } from './partyCheckRead'

export {
  attacksPerAction,
  diceAverage,
  monsterFromFence,
  multiattackRoutines,
  parseAction,
  pcFromSheet,
  type Ability,
  type CheckMonster,
  type CheckPc,
  type ParsedAction,
  type PcOption,
} from './partyCheckRead'
import { healingCheck, type HealingResult } from './partyCheckHeal'
import { clamp, verdictFor, type Verdict } from './partyCheckVerdict'

export { classLevel, healKit, type HealingResult, type HealKit } from './partyCheckHeal'
export { verdictFor, type Verdict } from './partyCheckVerdict'

/**
 * The Party check: how an encounter's monsters fare against *this* party.
 *
 * The XP budget on the Encounter page prices a fight by level alone. This reads
 * the sheets and the stat blocks: every character's attacks against each
 * monster's AC and defences, every monster's attacks against each character's
 * AC and saves. Then it plays the fight out in expected values: how many rounds
 * it lasts, how much of the party's HP it costs, and who can drop.
 *
 * **No `obsidian` import and no React**, like `catalogs/model/statblockRolls.ts`,
 * so every number here is exercised in plain Node.
 *
 * ## Expected values, not a simulation
 *
 * Nothing here rolls. A hit chance is `(21 − (AC − bonus)) / 20`, clamped to
 * 5 %–95 %; a failed save is the same sum against the DC. A monster's turn is
 * its best option, averaged over three rounds so a breath weapon's recharge
 * counts for what it is worth. The method is ported from the Character Studio
 * Monster Builder, with its author's agreement (PR #343).
 *
 * ## What it cannot see (v1)
 *
 * - **Leveled spells, Sneak Attack, Smite and other riders** are not on the
 *   sheet as attacks, so they are not counted. Cantrips are: an SRD damage
 *   cantrip on the sheet's spell list is turned into an attack below.
 * - **Extra Attack** is not a sheet field either. It is read off the class
 *   levels (`attacksPerAction`), from the SRD 5.2.1 class tables.
 * - **Conditional damage** ("plus 2 (1d4) Slashing damage if the attack roll had
 *   Advantage") is left out, as is damage the prose does not put in brackets.
 * - **Resistance to nonmagical weapons** (a 2014 clause) is not applied: whether
 *   a character's weapon is magic is not on the sheet. Nor is a vulnerability to
 *   one kind of weapon. A line's other types are.
 * - **Counts and conditions in a Multiattack's prose.** "Makes as many Bite
 *   attacks as it has heads" (Hydra) is read as one Bite, so the fight is
 *   underrated; "if it has a Shortsword drawn" (Veteran) is counted as always
 *   true.
 */

/** How many targets an area effect is assumed to catch. */
export const AREA_TARGETS = 2

/** The chance an attack with `bonus` hits `ac`: a natural 1 misses, a natural 20 hits. */
export const hitChance = (bonus: number, ac: number): number => clamp((21 - (ac - bonus)) / 20, 0.05, 0.95)

/** The chance a creature with `bonus` to the save succeeds against `dc`. */
export const saveChance = (bonus: number, dc: number): number => clamp((21 - (dc - bonus)) / 20, 0, 1)

// ---------------------------------------------------------------- damage, each way

/** What a monster's defences do to damage of `types`: the best multiplier among them. */
function defenceMultiplier(m: CheckMonster, types: readonly string[]): number {
  if (types.length === 0) return 1
  let best = 0
  for (const t of types) {
    const x = m.immunities.includes(t) ? 0 : m.resistances.includes(t) ? 0.5 : m.vulnerabilities.includes(t) ? 2 : 1
    best = Math.max(best, x)
  }
  return best
}

function pcOptionValue(pc: CheckPc, o: PcOption, m: CheckMonster, defended = true): number {
  const mult = defended ? defenceMultiplier(m, o.types) : 1
  if (o.kind === 'attack') {
    // Extra Attack repeats the Attack action, never a bonus-action strike (Martial Arts, an off-hand weapon).
    const perAction = o.weapon && !o.bonusAction ? pc.attacksPerAction : 1
    return (hitChance(o.bonus, m.ac) * o.damage + 0.05 * o.dice) * mult * o.count * perAction
  }
  const ps = o.ability ? saveChance(m.saves[o.ability], o.dc) : 0
  return ((1 - ps) * o.damage + (o.half ? (ps * o.damage) / 2 : 0)) * mult * o.count
}

export interface PcVsMonster {
  /** Expected damage per round: the best action plus the best bonus action. */
  dpr: number
  /** The bonus action's part of it: what a bonus-action heal costs. */
  bonus: number
  best: string | null
  /** How much of the best undefended damage the monster's resistances take away, 0–1. */
  blocked: number
}

/** One character's expected damage per round against one monster. */
export function pcDamage(pc: CheckPc, m: CheckMonster): PcVsMonster {
  let action = 0
  let actionName: string | null = null
  let bonus = 0
  let raw = 0
  for (const o of pc.options) {
    const v = pcOptionValue(pc, o, m)
    if (o.bonusAction) bonus = Math.max(bonus, v)
    else {
      if (v > action) {
        action = v
        actionName = o.name
      }
      raw = Math.max(raw, pcOptionValue(pc, o, m, false))
    }
  }
  return { dpr: action + bonus, bonus, best: actionName, blocked: raw > 0 ? clamp(1 - action / raw, 0, 1) : 0 }
}

/** A target for a monster's attacks: a character, or the CR table's generic one. */
interface Target {
  ac: number
  saves: Record<Ability, number>
  /** Every attack hits and every save fails: the DMG's assumption when it prices damage. */
  sure?: boolean
}

function actionValue(a: ParsedAction, t: Target): number {
  if (!a.damage) return 0
  if (t.sure) return a.damage
  if (a.attack !== null) return hitChance(a.attack, t.ac) * a.damage + 0.05 * a.dice
  if (a.dc !== null && a.ability) {
    const ps = saveChance(t.saves[a.ability], a.dc)
    return (1 - ps) * a.damage + (a.half ? (ps * a.damage) / 2 : 0)
  }
  return a.damage
}

interface TurnOption {
  label: string
  value: (t: Target) => number
  /** The most it can do to one target: every attack hits, one crits. */
  max: number
  area: boolean
  recharge: number | null
  perDay: number | null
  /** Attack rolls it makes, for Uncanny Dodge. */
  hits: number
}

function turnOptions(m: CheckMonster): TurnOption[] {
  const out: TurnOption[] = []
  for (const a of m.actions) {
    if (a.multiattack) {
      for (const routine of multiattackRoutines(a.desc, m.actions)) {
        out.push({
          label: `${a.name}: ${routine.map(r => (r.count > 1 ? `${r.count} × ` : '') + r.action.name).join(' + ')}`,
          value: t => routine.reduce((s, r) => s + r.count * actionValue(r.action, t), 0),
          max:
            routine.reduce((s, r) => s + r.count * r.action.damage, 0) +
            Math.max(0, ...routine.map(r => (r.action.attack !== null ? r.action.dice : 0))),
          area: false,
          recharge: null,
          perDay: null,
          hits: routine.reduce((s, r) => s + (r.action.attack !== null ? r.count : 0), 0),
        })
      }
    } else if (a.damage > 0) {
      out.push({
        label: a.name,
        value: t => actionValue(a, t),
        max: a.damage + (a.attack !== null ? a.dice : 0),
        area: a.area,
        recharge: a.recharge,
        perDay: a.perDay,
        hits: a.attack !== null ? 1 : 0,
      })
    }
  }
  return out
}

export interface MonsterTurn {
  /** Expected damage per round against the targets, legendary actions included. */
  dpr: number
  /** The option it uses on an ordinary round. */
  best: string | null
  /** The most one turn can do to one target. */
  maxHit: number
  /** Attack rolls in its ordinary turn. */
  hits: number
}

/**
 * A monster's expected damage per round against `targets`, averaged over the
 * targets (an area effect catches `AREA_TARGETS` of them).
 *
 * Three rounds are averaged: round one takes the strongest option, recharge
 * and per-day ones included; rounds two and three take a recharge option with
 * its recharge chance and the ordinary one otherwise. That is how a dragon's
 * breath counts for more than a claw and less than a breath every round.
 */
export function monsterDamage(m: CheckMonster, targets: readonly Target[]): MonsterTurn {
  const n = targets.length
  if (n === 0) return { dpr: 0, best: null, maxHit: 0, hits: 0 }
  const areaTargets = Math.min(AREA_TARGETS, n)
  const opts = turnOptions(m)
  const vs = (o: TurnOption): number => (targets.reduce((s, t) => s + o.value(t), 0) / n) * (o.area ? areaTargets : 1)

  const ordinary = opts.filter(o => o.recharge === null && o.perDay === null)
  let best: TurnOption | null = null
  for (const o of ordinary) if (best === null || vs(o) > vs(best)) best = o
  const base = best ? vs(best) : 0
  let first = base
  let later = base
  for (const o of opts) {
    if (o.recharge === null && o.perDay === null) continue
    const v = vs(o)
    first = Math.max(first, v)
    if (o.recharge !== null) later = Math.max(later, o.recharge * v + (1 - o.recharge) * base)
  }
  const turn = (first + 2 * later) / 3

  let legendary = 0
  for (const a of m.legendary) {
    let v = 0
    if (a.damage > 0) {
      v = (targets.reduce((s, t) => s + actionValue(a, t), 0) / n) * (a.area ? areaTargets : 1)
    } else {
      for (const routine of multiattackRoutines(a.desc, m.actions)) {
        v = Math.max(v, routine.reduce((s, r) => s + r.count * (targets.reduce((x, t) => x + actionValue(r.action, t), 0) / n), 0))
      }
    }
    legendary = Math.max(legendary, v / Math.max(1, a.cost))
  }

  return {
    dpr: turn + legendary * m.legendaryUses,
    best: best?.label ?? opts[0]?.label ?? null,
    maxHit: opts.reduce((x, o) => Math.max(x, o.max), 0),
    hits: best?.hits ?? 0,
  }
}

// ---------------------------------------------------------------- CR from the stat block

const bandIndex = (table: Readonly<Record<string, readonly [number, number]>>, value: number): number => {
  const i = CR_STEPS.findIndex(c => value <= (table[String(c)]?.[1] ?? Infinity))
  return i < 0 ? CR_STEPS.length - 1 : i
}

export interface CrEstimate {
  defensive: number
  offensive: number
  cr: number
  /** Expected damage per round, every attack hitting, as the CR table prices it. */
  dpr: number
  /** Hit points after resistances and regeneration. */
  effectiveHp: number
}

/**
 * A CR worked out from the monster's own numbers, independent of the party:
 * hit points and AC give a defensive CR, damage and attack bonus (or save DC)
 * an offensive one, against the CR table the scaler already uses
 * (`compendium/model/scaleMonsterTables.ts`). The answer is their average.
 *
 * Useful next to the listed CR when a homebrew or rescaled monster has drifted.
 */
export function estimateCr(m: CheckMonster): CrEstimate {
  const hpBand = CR_STEPS[bandIndex(CR_HP_RANGES, m.hp)]
  const defences = m.resistances.length + m.immunities.length
  const resistMult =
    defences < 3 ? 1 : hpBand <= 4 ? 2 : hpBand <= 10 ? (m.immunities.length >= 3 ? 2 : 1.5) : hpBand <= 16 ? (m.immunities.length >= 3 ? 1.5 : 1.25) : m.immunities.length >= 3 ? 1.25 : 1
  const effectiveHp = m.hp * resistMult + m.regeneration * 3

  let defensive = bandIndex(CR_HP_RANGES, effectiveHp)
  defensive += Math.trunc((m.ac - crToIdealAc(CR_STEPS[defensive])) / 2)
  defensive = clamp(defensive, 0, CR_STEPS.length - 1)

  const generic: Target = { ac: 0, saves: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, sure: true }
  const dpr = monsterDamage(m, [generic, generic]).dpr
  let offensive = bandIndex(CR_DPR_RANGES, dpr)
  const attack = m.actions.filter(a => a.damage > 0 && a.attack !== null).reduce<number | null>((b, a) => Math.max(b ?? -99, a.attack ?? -99), null)
  const dc = m.actions.filter(a => a.damage > 0 && a.attack === null && a.dc !== null).reduce<number | null>((b, a) => Math.max(b ?? 0, a.dc ?? 0), null)
  if (attack !== null) offensive += Math.trunc((attack - crToIdealAtk(CR_STEPS[offensive])) / 2)
  else if (dc !== null) offensive += Math.trunc((dc - crToIdealDc(CR_STEPS[offensive])) / 2)
  offensive = clamp(offensive, 0, CR_STEPS.length - 1)

  return {
    defensive: CR_STEPS[defensive],
    offensive: CR_STEPS[offensive],
    cr: CR_STEPS[Math.round((defensive + offensive) / 2)],
    dpr: Math.round(dpr),
    effectiveHp: Math.round(effectiveHp),
  }
}

// ---------------------------------------------------------------- the fight

export interface MonsterResult {
  name: string
  hp: number
  ac: number
  /** Its expected damage per round against the party. */
  dpr: number
  best: string | null
  /** The party's expected damage per round against it. */
  partyDpr: number
  /** Rounds the party spends bringing it down, when it is their target. */
  rounds: number
  listedCr: number | null
  estimate: CrEstimate
  /**
   * The listed CR and the estimate are far enough apart to show both: two
   * steps or more. The estimate is rough, and a stock SRD monster is often a
   * step off its listed CR (the Ogre estimates at 1 against a listed 2), so a
   * one-step gap would read as "this monster is wrong" when it is not.
   */
  crDrift: boolean
}

/** How many steps of the CR ladder at least to show a listed CR beside the estimate. */
export const CR_DRIFT_STEPS = 2

/** Steps apart on the CR ladder (0, 1/8, 1/4, 1/2, 1, 2 …), or `null` for a CR off the ladder. */
export function crStepsApart(a: number, b: number): number | null {
  const i = CR_STEPS.indexOf(a)
  const j = CR_STEPS.indexOf(b)
  return i < 0 || j < 0 ? null : Math.abs(i - j)
}

export interface PcResult {
  name: string
  hp: number
  /** Expected damage per round against the first monster they fight. */
  dpr: number
  best: string | null
  /** Damage per round if every monster turns on this character. */
  focused: number
  /** Rounds until they drop under that focus. */
  roundsToDrop: number
  /** The hardest single turn in the fight can drop them from full. */
  oneTurn: boolean
}

export interface PartyCheck {
  monsters: MonsterResult[]
  pcs: PcResult[]
  /** Expected length of the fight, in rounds. */
  rounds: number
  /** Expected damage the party takes. */
  damageTaken: number
  partyHp: number
  /** `damageTaken / partyHp`. */
  fraction: number
  verdict: Verdict
  warnings: string[]
  /** The same fight with the party's healing, temporary HP and damage reduction in it. */
  healing: HealingResult
}

export interface CheckOptions {
  /** Resources left, 1 (a fresh party) to 0 (nothing left). Scales healing; the no-healing verdict ignores it. */
  resources?: number
}

/**
 * What a one-turn warning says about getting a character back up. The party's
 * heals are one pool: "4 uses between everyone" is what two fragile characters
 * share, not 4 each.
 */
function pickupText(up: HealingResult['pickups'][number]): string {
  const own = up.own > 0 ? `; Relentless Endurance once on their own` : ''
  if (up.shared > 0) {
    return ` The party can bring them back up with ${up.by}: ${up.shared} use${up.shared > 1 ? 's' : ''} between everyone${own}.`
  }
  return up.own > 0 ? ` Nobody else can heal them back up${own}.` : ' Nobody in the party can heal them back up.'
}

/**
 * Play the fight out in expected values.
 *
 * The party takes the monsters down one at a time, weakest first (fewest HP),
 * since that removes damage from the fight soonest. While a monster stands it
 * deals its damage per round; the party's damage per round against each one is
 * its own (its AC, its resistances). The cost is the damage taken divided by
 * the party's HP, and the verdict reads that, on `verdictFor`'s bands
 * (`partyCheckVerdict.ts`): the Monster Builder's, calibrated against 2024
 * encounter budgets.
 */
export function checkParty(
  monsters: readonly CheckMonster[],
  party: readonly CheckPc[],
  options: CheckOptions = {},
): PartyCheck {
  const warnings: string[] = []
  const partyHp = party.reduce((s, p) => s + p.hp, 0)

  const rows = monsters.map(m => {
    const turn = monsterDamage(m, party)
    const partyVs = party.map(pc => pcDamage(pc, m))
    const partyDpr = Math.max(0.1, partyVs.reduce((s, v) => s + v.dpr, 0) - m.regeneration)
    return { m, turn, partyVs, partyDpr }
  })
  const order = [...rows].sort((a, b) => a.m.hp - b.m.hp)

  let rounds = 0
  let damageTaken = 0
  let standingDpr = rows.reduce((s, r) => s + r.turn.dpr, 0)
  const roundsFor = new Map<CheckMonster, number>()
  for (const r of order) {
    const t = r.m.hp / r.partyDpr
    roundsFor.set(r.m, t)
    rounds += t
    damageTaken += standingDpr * t
    standingDpr -= r.turn.dpr
  }
  const fraction = partyHp > 0 ? damageTaken / partyHp : 0
  const verdict = verdictFor(fraction)

  const first = order[0]
  const pcs: PcResult[] = party.map((pc, i) => {
    const focused = rows.reduce((s, r) => s + monsterDamage(r.m, [pc]).dpr, 0)
    const maxHit = rows.reduce((x, r) => Math.max(x, r.turn.maxHit), 0)
    const vs = first?.partyVs[i]
    return {
      name: pc.name,
      hp: pc.hp,
      dpr: vs?.dpr ?? 0,
      best: vs?.best ?? null,
      focused,
      roundsToDrop: focused > 0 ? pc.hp / focused : Infinity,
      oneTurn: maxHit >= pc.hp,
    }
  })

  const hardest = rows.reduce<(typeof rows)[number] | null>((b, r) => (b === null || r.turn.dpr > b.turn.dpr ? r : b), null)
  const healing = healingCheck({
    party,
    rounds,
    damageTaken,
    partyHp,
    partyDpr: first?.partyDpr ?? 0.1,
    actionDpr: party.map((_, i) => (first ? first.partyVs[i].dpr - first.partyVs[i].bonus : 0)),
    bonusDpr: party.map((_, i) => first?.partyVs[i].bonus ?? 0),
    attacksPerTurn: hardest?.turn.hits ?? 0,
    resources: options.resources ?? 1,
  })

  for (const r of rows) {
    if (turnOptions(r.m).length === 0 && r.m.legendary.every(a => a.damage === 0)) {
      warnings.push(`${r.m.name}: no damage could be read from its stat block, so it counts as dealing none.`)
    }
  }
  party.forEach((pc, i) => {
    if (pc.options.length === 0) warnings.push(`${pc.name}: no attacks or damage cantrips on the sheet, so they count as dealing none.`)
    const up = healing.pickups[i]
    const back = party.length < 2 ? '' : pickupText(up)
    if (pcs[i].oneTurn) {
      const maxHit = rows.reduce((x, r) => Math.max(x, r.turn.maxHit), 0)
      warnings.push(`${pc.name} (${pc.hp} HP) can drop in one monster turn if everything hits and one attack crits (${Math.round(maxHit)}).${back}`)
    } else if (party.length > 1 && pcs[i].roundsToDrop < 2 && up.shared + up.own === 0) {
      warnings.push(`${pc.name} drops in under 2 rounds if focused, and nobody in the party can heal them back up.`)
    }
    for (const r of rows) {
      const v = r.partyVs[i]
      if (v.blocked >= 0.5) warnings.push(`${pc.name}'s best damage is ${Math.round(v.blocked * 100)}% blocked by ${r.m.name}'s resistances.`)
    }
  })
  for (const r of rows) {
    if (r.m.regeneration > 0) warnings.push(`${r.m.name} regenerates ${r.m.regeneration} HP a round, taken off the party's damage.`)
  }

  return {
    monsters: rows.map(r => {
      const estimate = estimateCr(r.m)
      return {
        name: r.m.name,
        hp: r.m.hp,
        ac: r.m.ac,
        dpr: r.turn.dpr,
        best: r.turn.best,
        partyDpr: r.partyDpr,
        rounds: roundsFor.get(r.m) ?? 0,
        listedCr: r.m.listedCr,
        estimate,
        crDrift: r.m.listedCr !== null && (crStepsApart(r.m.listedCr, estimate.cr) ?? 0) >= CR_DRIFT_STEPS,
      }
    }),
    pcs,
    rounds,
    damageTaken,
    partyHp,
    fraction,
    verdict,
    warnings,
    healing,
  }
}
