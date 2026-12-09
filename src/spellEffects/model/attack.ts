// Rolling at a token: to hit against its AC, the damage, its defences, and
// what a volley adds up to. Pure; the rolls and the scene are injected.

import { cantripTier } from '../../compendium'
import { extractFence } from '../../platform'
import type { SaveAbility } from './area'
import { compact } from './beam'
import { formatConditionOutcomes, type ConditionOutcome, type OnHitCondition } from './condition'
import { pushLine, type Pushed } from './push'
import type { AttackKind } from './reaction'

/**
 * A spell that attacks, one roll per beam (MYDND-172).
 *
 * Pure, with the rolls injected, so a hit, a miss and a critical run in plain
 * Node on dice the test chooses.
 *
 * ## The table is a table on purpose
 *
 * Spell notes carry no key for "makes an attack" or "how many beams": both are
 * prose, and the prose differs per spell. Only spells with a bolt reach this at
 * all (`boltOf` in `beam.ts`, or an effect a player assigned, MYDND-319), so the
 * ones that attack are written out. Magic Missile
 * never rolls to hit; Chain Lightning and Disintegrate are saving throws.
 */

const ONE = (): number => 1

/** By compacted name: how many attacks a cast makes. */
const ATTACK_SPELLS: Record<string, (rank: number, characterLevel: number) => number> = {
  // Two beams at level 5, three at 11, four at 17: the cantrip tiers, plus one.
  eldritchblast: (_, characterLevel) => cantripTier(characterLevel) + 1,
  // Three rays, and one more for each slot level above 2nd.
  scorchingray: rank => 3 + Math.max(0, rank - 2),
  firebolt: ONE,
  rayoffrost: ONE,
  guidingbolt: ONE,
  witchbolt: ONE,
  // Since MYDND-319 any spell can be given an effect, so the single-attack
  // spells a player is likely to pick are here too. Still a table: the prose
  // says "make a ranged spell attack" in a dozen ways.
  chilltouch: ONE,
  inflictwounds: ONE,
  produceflame: ONE,
  shockinggrasp: ONE,
  sorcerousburst: ONE,
  starrywisp: ONE,
  thornwhip: ONE,
  primalsavagery: ONE,
  vampirictouch: ONE,
  rayofsickness: ONE,
  rayofenfeeblement: ONE,
  spiritualweapon: ONE,
  chromaticorb: ONE,
}

/** How many attacks this cast makes, or null for a spell that makes none. */
export function attackCount(spell: string, rank: number, characterLevel: number): number | null {
  return ATTACK_SPELLS[compact(spell)]?.(rank, characterLevel) ?? null
}

/**
 * A note's `ac`, or null when there is no number to beat.
 *
 * Measured on the bestiary: 2,642 are a plain number, and the rest are formulas
 * like `13 + the spell's level`, for summons. Reading a formula's leading 13
 * would judge attacks against the wrong number, so a formula is no AC at all.
 */
export function acFrom(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null
  return Number(value)
}

/**
 * The AC in a note's ` ```statblock ` fence, for a note whose frontmatter has
 * none (MYDND-328). Atlas' own SRD statblocks keep it only there, so every
 * token linked to one came out unjudged: no hit points taken, no push. A bare
 * number, or one with its armour after it (`15 (natural armor)`); an AC that
 * depends on something (`13 + the spell's level`) is no number to judge by.
 */
export function acFromStatblock(note: string): number | null {
  const fence = extractFence(note, 'statblock')
  const value = fence ? /^ac:[ \t]*["']?([^"'\r\n]*)/m.exec(fence)?.[1]?.trim() : null
  const armour = value ? /^(\d+)(?:\s*\(.*\))?$/.exec(value) : null
  return armour ? Number(armour[1]) : null
}

export type Verdict = 'critical' | 'hit' | 'miss' | 'unjudged'

/**
 * A natural 20 always hits and a natural 1 always misses, whatever the total;
 * only then is the total held against the AC. With no AC, nobody can say.
 */
export function verdict(face: number, total: number, ac: number | null, critFrom = 20): Verdict {
  // Improved Critical (MYDND-279) lowers the face that crits; it still hits.
  if (face >= Math.min(20, critFrom)) return 'critical'
  if (face === 1) return 'miss'
  if (ac === null) return 'unjudged'
  return total >= ac ? 'hit' : 'miss'
}

/** A critical hit rolls the dice twice over; a flat bonus is added once. */
export function criticalFormula(formula: string): string {
  return formula.replace(/(\d+)d(\d+)/gi, (_, count: string, sides: string) => `${Number(count) * 2}d${sides}`)
}

/** As much of a roll's outcome as this reads. */
export interface RolledAttack {
  total: number
  modifier: number
}

export interface Shot {
  id: string
  label: string
  /** Its AC, or null where none can be read; a promise where it is read from the note (MYDND-328). */
  ac: number | null | Promise<number | null>
}

/** A creature's damage defences, lower-cased. */
export interface Defences {
  immune: string[]
  resistant: string[]
  vulnerable: string[]
}

const NO_DEFENCES: Defences = { immune: [], resistant: [], vulnerable: [] }

const listOf = (text: string, key: string): string[] => {
  const line = new RegExp(`^${key}: *(.*)$`, 'im').exec(text)?.[1] ?? ''
  return line
    .replace(/^["']|["']$/g, '')
    .split(/[,;]/)
    .map(entry => entry.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * The defences in a statblock, which live in the note's fence and not its
 * frontmatter. Measured on the bestiary: `immunities`, `resistances` and
 * `vulnerabilities` on 563, 435 and 93 of 1,371 notes, as comma lists. A
 * conditional entry (`Thunder (Air Only)`) is left as text, so it never matches.
 */
export function defencesFrom(note: string): Defences {
  return {
    immune: listOf(note, 'immunities'),
    resistant: listOf(note, 'resistances'),
    vulnerable: listOf(note, 'vulnerabilities'),
  }
}

export type Defence = 'immune' | 'resistant' | 'vulnerable'

/** Immunity takes it all, resistance halves rounding down, vulnerability doubles. */
export function afterDefences(
  amount: number,
  damageType: string | null | undefined,
  defences: Defences = NO_DEFENCES,
): { dealt: number; defence: Defence | null } {
  const type = damageType?.trim().toLowerCase()
  if (!type) return { dealt: amount, defence: null }
  if (defences.immune.includes(type)) return { dealt: 0, defence: 'immune' }
  if (defences.resistant.includes(type)) return { dealt: Math.floor(amount / 2), defence: 'resistant' }
  if (defences.vulnerable.includes(type)) return { dealt: amount * 2, defence: 'vulnerable' }
  return { dealt: amount, defence: null }
}

/** What a hit did to a token's hit points. */
export interface Hurt {
  /** After defences, before stopping at 0. */
  dealt: number
  defence: Defence | null
  current: number
  max: number
}

/** One part of an attack's damage: a weapon's own, or a Flame Tongue's fire beside it. */
export interface DamagePart {
  formula: string
  type: string | null
}

/** What a reaction check returns when a target can react to a hit (MYDND-324). */
export interface ReactionOutcome {
  /** Whether the GM accepted the reaction (turning the hit into a miss). */
  accepted: boolean
  /** Name of the reaction used, e.g. `'Shield'` or `'Parry'`. */
  name: string
  /** AC bonus granted by the reaction (e.g. 5 for Shield). */
  bonus: number
  /** True when the AC bonus lasts until the target's next turn (carries across remaining shots in this volley). */
  untilNextTurn: boolean
  /**
   * Settles once any untracked reaction look (such as a Shield ring) has
   * cleared off the map (MYDND-329). Awaited before tracked writes land.
   */
  settled?: Promise<void>
}

export interface Volley {
  shots: number
  hits: number
  criticals: number
  misses: number
  /** Attacks with no AC to judge them by, whose damage was rolled regardless. */
  unjudged: number
  damage: number
  /** Where each target's hit points ended, by label. */
  wounds: Record<string, { current: number; max: number }>
  /** `Fire Elemental is immune`, once each. */
  defended: string[]
  /** How far each target was pushed, by label, and what stopped the last push. */
  pushes: Record<string, Pushed>
  /** Whether `pushes` were pulls (MYDND-319). */
  pulled?: boolean
  /** Conditions applied or resisted per target label (MYDND-323). */
  conditions?: Record<string, ConditionOutcome[]>
  /** Readable notes for condition saves (saved, or unjudged when no save mod/DC). */
  conditionNotes?: string[]
  /** Hits turned into misses by an accepted AC reaction (e.g. `'Archmage blocked with Shield'`, MYDND-324). */
  blocked?: string[]
}

/**
 * Minimum gap between consecutive beams in a volley, in milliseconds
 * (MYDND-329). Matches Atlas' dice reveal wait (`REVEAL_WAIT_MS`) so beams read
 * as separate even when rolls resolve locally with no Atlas dice wait.
 */
export const VOLLEY_STAGGER_MS = 400

/** As a function, so tests can stub it without waiting out real timers. */
export const volleyStaggerMs = (): number => VOLLEY_STAGGER_MS

/**
 * An effect's settlement, never its failure. A clip or a ring is decoration:
 * one Atlas refuses has still left the map, so it must not stop the hit points
 * of a volley the dice already decided, and an all-miss volley that returns
 * without awaiting it must not leave its rejection unhandled (MYDND-329 review).
 */
const settledOf = (effect: Promise<void> | void): Promise<void> =>
  Promise.resolve(effect).catch(() => undefined)

interface PendingHit {
  shot: Shot
  rolledParts: { total: number; type: string | null }[]
}

/**
 * Fires a cast's attacks in two passes (MYDND-329):
 *
 * 1. **Launch pass (untracked only):** rolls each attack in order, pauses for
 *    any reaction prompt (Shield/Parry), launches the beam/clip (staggered by
 *    at least `staggerMs`), and rolls each hit's damage — **without** waiting
 *    for the previous beam's clip to finish. Every launched effect (hits,
 *    misses, and reaction rings) is collected in `inFlight`. Rolls remain
 *    sequential (`never Promise.all`) so physical dice on the table stay
 *    readable.
 * 2. **Apply pass (tracked writes):** if any judged hit landed, waits for every
 *    in-flight effect to clear off the map first — Atlas' `untracked` keeps a
 *    clip off its own undo step, but any tracked write made while a clip token
 *    or untracked measure is still on the map snapshots it into undo history
 *    (MYDND-325). Once clear, applies hit points per hit/part, pushes in shot
 *    order, then conditions (batched per target so a PC gets one `vault-vitals`
 *    write). If every shot missed or was unjudged (zero tracked writes),
 *    returns without waiting out the effects.
 */
export async function fireShots({
  spell,
  shots,
  damage: parts,
  critFrom = 20,
  attackKind,
  attack,
  rollDamage,
  play,
  hurt,
  push,
  pull = false,
  condition = null,
  saveModOf,
  rollSave,
  inflict,
  react,
  staggerMs = 0,
  now = Date.now,
  wait,
}: {
  /** What is attacking: a spell's name, or a weapon's (MYDND-319). */
  spell: string
  shots: readonly Shot[]
  /**
   * What a hit rolls, each part with its own type so each meets the target's
   * defences on its own. Empty for a spell with no dice on its note.
   */
  damage: readonly DamagePart[]
  /** The lowest face that is a critical hit (MYDND-279). */
  critFrom?: number
  /** Melee vs ranged, for melee-only AC reactions like Parry and Defensive Duelist (MYDND-324). */
  attackKind?: AttackKind
  attack: (label: string) => Promise<RolledAttack | null>
  rollDamage: (formula: string, label: string, type: string | null) => Promise<{ total: number } | null>
  /** Draws the bolt or clip. What it returns settles once it has cleared off the map. */
  play: (targetId: string, miss: boolean) => Promise<void> | void
  /** Takes the damage off the token, or null where it has no hit points to take. */
  hurt: (targetId: string, amount: number, type: string | null) => Promise<Hurt | null>
  /** Repelling Blast's rider, or a pull's: moves the token, or null where it cannot be moved. */
  push?: (targetId: string) => Pushed | null
  /** Whether `push` pulls, for the summary's words. */
  pull?: boolean
  /** On-hit condition rider (Topple mastery or an attack spell like Ray of Sickness, MYDND-323). */
  condition?: OnHitCondition | null
  /** Reads a target's saving throw modifier when `condition.save` is set. */
  saveModOf?: (targetId: string, ability: SaveAbility) => Promise<number | null>
  /** Rolls a target's saving throw when `condition.save` is set. */
  rollSave?: (target: { id: string; label: string; saveMod: number }, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>
  /** Applies condition(s) to a target token (checking immunities and syncing PC vitals). */
  inflict?: (targetId: string, conditions: readonly string[]) => Promise<ConditionOutcome[]>
  /**
   * Optional reaction check called on a judged non-critical hit before playing the
   * hit bolt, rolling damage, or running on-hit riders (MYDND-324). Returns null
   * when the target has no eligible reaction in margin.
   */
  react?: (hit: {
    targetId: string
    label: string
    total: number
    ac: number
    attackKind?: AttackKind
  }) => Promise<ReactionOutcome | null>
  /**
   * Minimum gap between consecutive beam launches, in ms (MYDND-329). Requires
   * `wait` (provided by the UI host via `window.setTimeout`, keeping `model/`
   * free of timers); defaults to 0 so pure unit tests need no timer fakes.
   */
  staggerMs?: number
  /** Injectable clock for `staggerMs`. */
  now?: () => number
  /** Host timer for `staggerMs` (e.g. `window.setTimeout` from `CastButton`). */
  wait?: (ms: number) => Promise<void>
}): Promise<Volley> {
  const volley: Volley = {
    shots: shots.length,
    hits: 0,
    criticals: 0,
    misses: 0,
    unjudged: 0,
    damage: 0,
    wounds: {},
    defended: [],
    pushes: {},
    ...(pull && { pulled: true }),
  }

  // Per-volley reaction tracking: `untilNextTurn` boosts carry across later beams
  // at the same target, and a creature only gets one reaction prompt per volley.
  const acBoost = new Map<string, number>()
  const reacted = new Set<string>()
  const inFlight: Promise<void>[] = []
  const pendingHits: PendingHit[] = []
  let lastBeamAt: number | null = null

  for (const [index, shot] of shots.entries()) {
    const count = shots.length > 1 ? ` ${index + 1} of ${shots.length}` : ''
    const rolled = await attack(`${spell}${count} at ${shot.label}`)
    if (!rolled) continue

    const ac = await shot.ac
    const effectiveAc = ac === null ? null : ac + (acBoost.get(shot.id) ?? 0)
    const initial = verdict(rolled.total - rolled.modifier, rolled.total, effectiveAc, critFrom)

    let blockedBy: string | null = null
    if (initial === 'hit' && effectiveAc !== null && react && !reacted.has(shot.id)) {
      const outcome = await react({
        targetId: shot.id,
        label: shot.label,
        total: rolled.total,
        ac: effectiveAc,
        attackKind,
      })
      if (outcome) {
        reacted.add(shot.id)
        if (outcome.settled) inFlight.push(settledOf(outcome.settled))
        if (outcome.accepted) {
          blockedBy = outcome.name
          if (outcome.untilNextTurn) {
            acBoost.set(shot.id, (acBoost.get(shot.id) ?? 0) + outcome.bonus)
          }
        }
      }
    }

    const result: Verdict = blockedBy ? 'miss' : initial
    if (staggerMs > 0 && wait && lastBeamAt !== null) {
      const remaining = staggerMs - (now() - lastBeamAt)
      if (remaining > 0) await wait(remaining)
    }
    lastBeamAt = now()
    const landed = play(shot.id, result === 'miss')
    if (landed) inFlight.push(settledOf(landed))

    if (result === 'miss') {
      volley.misses += 1
      if (blockedBy) {
        volley.blocked = [...(volley.blocked ?? []), `${shot.label} blocked with ${blockedBy}`]
      }
      continue
    }
    if (result === 'unjudged') volley.unjudged += 1
    else volley.hits += 1
    if (result === 'critical') volley.criticals += 1

    const critical = result === 'critical'
    const rolledParts: { total: number; type: string | null }[] = []
    for (const [n, part] of parts.entries()) {
      const what = n === 0 ? 'damage' : 'extra damage'
      const rolledPart = await rollDamage(
        critical ? criticalFormula(part.formula) : part.formula,
        `${spell} ${critical ? `critical ${what}` : what}`,
        part.type,
      )
      if (rolledPart) rolledParts.push({ total: rolledPart.total, type: part.type })
    }

    if (result === 'unjudged') {
      for (const part of rolledParts) volley.damage += part.total
    } else {
      pendingHits.push({ shot, rolledParts })
    }
  }

  // No judged hits → zero tracked writes, so misses and unjudged shots never
  // hold the volley open waiting for their clips to finish.
  if (pendingHits.length === 0) return volley

  // Every untracked effect (hit clips, miss clips, Shield circles) must be off
  // the map before the first tracked write, or Atlas' undo history snapshots it.
  await Promise.all(inFlight)

  // 1. Hit points: each part meets the defences on its own (a Flame Tongue's
  // fire is resisted by a creature its slashing is not).
  for (const { shot, rolledParts } of pendingHits) {
    for (const part of rolledParts) {
      const wound = await hurt(shot.id, part.total, part.type)
      volley.damage += wound?.dealt ?? part.total
      if (wound) {
        volley.wounds[shot.label] = { current: wound.current, max: wound.max }
        const note = wound.defence ? `${shot.label} is ${wound.defence}` : null
        if (note && !volley.defended.includes(note)) volley.defended.push(note)
      }
    }
  }

  // 2. Pushes in shot order.
  if (push) {
    for (const { shot } of pendingHits) {
      const pushed = push(shot.id) ?? null
      if (pushed) {
        const feet = (volley.pushes[shot.label]?.feet ?? 0) + pushed.feet
        volley.pushes[shot.label] = { feet, stop: pushed.stop }
      }
    }
  }

  // 3. Conditions: roll any required saves, then inflict once per target so a
  // PC receives at most one `vault-vitals` write for the volley (ADR 0003).
  if (condition && condition.conditions.length > 0 && inflict) {
    const toInflict = new Map<string, { label: string; conditions: string[] }>()
    for (const { shot } of pendingHits) {
      let shouldApply = true
      if (condition.save) {
        const { ability, dc } = condition.save
        const riderName = condition.source ?? spell
        const mod = saveModOf ? await saveModOf(shot.id, ability) : null
        if (dc === null || mod === null || !rollSave) {
          volley.conditionNotes = [
            ...(volley.conditionNotes ?? []),
            dc === null
              ? `${shot.label}: no ${riderName} DC — resolve by hand`
              : `${shot.label}: no ${ability} save modifier — resolve ${riderName} by hand`,
          ]
          shouldApply = false
        } else {
          const saveRoll = await rollSave({ id: shot.id, label: shot.label, saveMod: mod }, ability, dc)
          if (!saveRoll) {
            shouldApply = false
          } else if (saveRoll.total >= dc) {
            volley.conditionNotes = [
              ...(volley.conditionNotes ?? []),
              `${shot.label} saved vs ${riderName} (${saveRoll.total} vs DC ${dc})`,
            ]
            shouldApply = false
          }
        }
      }
      if (shouldApply) {
        const bucket = toInflict.get(shot.id) ?? { label: shot.label, conditions: [] }
        for (const c of condition.conditions) {
          if (!bucket.conditions.includes(c)) bucket.conditions.push(c)
        }
        toInflict.set(shot.id, bucket)
      }
    }
    for (const [targetId, { label, conditions }] of toInflict) {
      const outcomes = await inflict(targetId, conditions)
      if (outcomes.length > 0) {
        volley.conditions = {
          ...(volley.conditions ?? {}),
          [label]: [...(volley.conditions?.[label] ?? []), ...outcomes],
        }
      }
    }
  }

  return volley
}

/** The line a volley ends on, since the rolls alone leave the GM to add it up. */
export function volleySummary(spell: string, volley: Volley): string {
  const { shots, hits, criticals, unjudged, damage, wounds, defended, pushes, conditions, conditionNotes, blocked } = volley
  const parts = [shots > 1 ? `${hits} of ${shots} hit` : hits > 0 ? 'hit' : unjudged > 0 ? 'rolled' : 'missed']
  if (criticals > 0) parts.push(criticals > 1 ? `${criticals} critical` : 'critical')
  if (damage > 0) parts.push(`${damage} damage`)
  const sentences = [`${spell}: ${parts.join(', ')}`, ...defended]
  for (const note of blocked ?? []) sentences.push(note)
  for (const [label, { current, max }] of Object.entries(wounds)) {
    sentences.push(current > 0 ? `${label} ${current} of ${max} HP` : `${label} is at 0 HP`)
  }
  for (const [label, pushed] of Object.entries(pushes)) sentences.push(pushLine(label, pushed, volley.pulled === true))
  for (const [label, outcomes] of Object.entries(conditions ?? {})) {
    const condParts = formatConditionOutcomes(outcomes)
    if (condParts.length > 0) sentences.push(`${label}: ${condParts.join(', ')}`)
  }
  for (const note of conditionNotes ?? []) sentences.push(note)
  if (unjudged > 0) {
    sentences.push(`No AC for ${unjudged > 1 ? `${unjudged} attacks` : 'that target'}, so check against the rolls and apply it by hand`)
  }
  return sentences.join('. ')
}
