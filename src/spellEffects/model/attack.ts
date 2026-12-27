// Rolling at a token: to hit against its AC, the damage, its defences, and
// what a volley adds up to. Pure; the rolls and the scene are injected.

import { type Defence, type Defences, type DealtPart, type Strike } from '../../characterModel'
import { cantripTier, statblockAc } from '../../compendium'
import { extractFence } from '../../platform'
import type { SaveAbility } from './area'
import { compact } from './beam'
import { formatConditionOutcomes, type ConditionOutcome, type OnHitCondition } from './condition'
import { coverBonus, coverName, type CoverKind } from './cover'
import { pushLine, type Pushed } from './push'
import type { TargetSave } from './targetSave'
import type { AttackKind } from './reaction'

// Moved down to `characterModel` (MYDND-412): a character's note meets a hit as a token does.
export { afterDefences, type DamageRoll, type DealtPart, type Defence, type Defences, type Strike } from '../../characterModel'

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
 * never rolls to hit; Chain Lightning and Disintegrate are saving throws, and
 * so are Inflict Wounds and Ray of Enfeeblement since 2024 (`parseSpellSave`).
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
  // Single attacks a player is likely to pick (MYDND-319). A spell that is not
  // here is read from its note since MYDND-479 (`parseSpellStrike`): add no more.
  chilltouch: ONE,
  produceflame: ONE,
  shockinggrasp: ONE,
  sorcerousburst: ONE,
  starrywisp: ONE,
  thornwhip: ONE,
  primalsavagery: ONE,
  vampirictouch: ONE,
  rayofsickness: ONE,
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
 * token linked to one came out unjudged: no hit points taken, no push. Which
 * spellings are an AC is `statblockAc`'s, the rule the encounter reads by too.
 */
export function acFromStatblock(note: string): number | null {
  const fence = extractFence(note, 'statblock')
  return fence ? statblockAc(/^ac:[ \t]*["']?([^"'\r\n]*)/m.exec(fence)?.[1]) : null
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
  /** The cover it has from this attack, which `ac` does not count (MYDND-409). */
  cover?: CoverKind | null
}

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

/** What a hit did to a token's hit points. */
export interface Hurt {
  /** After defences, before stopping at 0. */
  dealt: number
  defence: Defence | null
  current: number
  max: number
}

/** What a target's strikes did: every part after its defences, in order, and the hit points after. */
export interface Wounds {
  parts: DealtPart[]
  current: number
  max: number
}

/**
 * Deals one target's strikes from a volley, all of them in one call (MYDND-412),
 * so a character's note takes them in one write. Null where the target has no
 * hit points to take.
 */
export type HurtStrikes = (targetId: string, strikes: readonly Strike[]) => Promise<Wounds | null>

/**
 * A one-part `hurt` dealt part by part, in order: a monster's token, as before
 * MYDND-412. A part that found no hit points counts in full; null only where
 * none did.
 */
export function perPart(
  hurt: (targetId: string, amount: number, type: string | null) => Promise<Hurt | null>,
): HurtStrikes {
  return async (targetId, strikes) => {
    const parts: DealtPart[] = []
    let last: Hurt | null = null
    for (const strike of strikes) {
      for (const part of strike.parts) {
        const wound = await hurt(targetId, part.amount, part.type)
        parts.push(wound ? { dealt: wound.dealt, defence: wound.defence } : { dealt: part.amount, defence: null })
        if (wound) last = wound
      }
    }
    return last ? { parts, current: last.current, max: last.max } : null
  }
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
  /** `Fire Elemental is immune`, once each, and `Damage to Brunhild reduced by 4` (MYDND-438). */
  defended: string[]
  /** How far each target was pushed, by label, and what stopped the last push. */
  pushes: Record<string, Pushed>
  /** Whether `pushes` were pulls (MYDND-319). */
  pulled?: boolean
  /** Conditions applied or resisted per target label (MYDND-323). */
  conditions?: Record<string, ConditionOutcome[]>
  /** Readable notes for condition saves (saved, or unjudged when no save mod/DC). */
  conditionNotes?: string[]
  /** The cover each target's AC was judged with, once each (MYDND-409). */
  covered?: string[]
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
  critical: boolean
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
  saveOf,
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
  /** Takes one target's strikes off it, or null where it has no hit points to take (MYDND-412). */
  hurt: HurtStrikes
  /** Repelling Blast's rider, or a pull's: moves the token, or null where it cannot be moved. */
  push?: (targetId: string) => Pushed | null
  /** Whether `push` pulls, for the summary's words. */
  pull?: boolean
  /** On-hit condition rider (Topple mastery or an attack spell like Ray of Sickness, MYDND-323). */
  condition?: OnHitCondition | null
  /** Reads what a target brings to the save when `condition.save` is set. */
  saveOf?: (targetId: string, ability: SaveAbility) => Promise<TargetSave>
  /** Rolls a target's saving throw when `condition.save` is set. */
  rollSave?: (target: { id: string; label: string } & TargetSave, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>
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
    const effectiveAc = ac === null ? null : ac + coverBonus(shot.cover) + (acBoost.get(shot.id) ?? 0)
    if (effectiveAc !== null && shot.cover) {
      const note = `${shot.label} had ${coverName(shot.cover)} (AC ${effectiveAc})`
      if (!volley.covered?.includes(note)) volley.covered = [...(volley.covered ?? []), note]
    }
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
      pendingHits.push({ shot, rolledParts, critical })
    }
  }

  // No judged hits → zero tracked writes, so misses and unjudged shots never
  // hold the volley open waiting for their clips to finish.
  if (pendingHits.length === 0) return volley

  // Every untracked effect (hit clips, miss clips, Shield circles) must be off
  // the map before the first tracked write, or Atlas' undo history snapshots it.
  await Promise.all(inFlight)

  // 1. Hit points: each part meets the defences on its own (a Flame Tongue's
  // fire is resisted by a creature its slashing is not), and every hit on one
  // target goes in one call, each shot a strike with its own critical, so a
  // character's note takes the volley in one write (MYDND-412).
  const byTarget = new Map<string, { label: string; hits: PendingHit[] }>()
  for (const hit of pendingHits) {
    const group = byTarget.get(hit.shot.id) ?? { label: hit.shot.label, hits: [] }
    group.hits.push(hit)
    byTarget.set(hit.shot.id, group)
  }
  for (const [id, { label, hits }] of byTarget) {
    const strikes: Strike[] = hits.map(h => ({
      parts: h.rolledParts.map(p => ({ amount: p.total, type: p.type })),
      critical: h.critical,
      attack: true,
    }))
    const wounds = await hurt(id, strikes)
    const reduced = (wounds?.parts ?? []).reduce((sum, part) => sum + (part.reduced ?? 0), 0)
    if (reduced > 0) volley.defended.push(`Damage to ${label} reduced by ${reduced}`)
    strikes
      .flatMap(s => s.parts)
      .forEach((part, i) => {
        const outcome = wounds?.parts[i]
        volley.damage += outcome?.dealt ?? part.amount
        const note = outcome?.defence ? `${label} is ${outcome.defence}` : null
        if (note && !volley.defended.includes(note)) volley.defended.push(note)
      })
    if (wounds) volley.wounds[label] = { current: wounds.current, max: wounds.max }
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
    for (const { shot, critical } of pendingHits) {
      if (condition.onCritical && !critical) continue
      let shouldApply = true
      if (condition.save) {
        const { ability, dc } = condition.save
        const riderName = condition.source ?? spell
        const save = saveOf ? await saveOf(shot.id, ability) : null
        if (save?.fails) {
          volley.conditionNotes = [
            ...(volley.conditionNotes ?? []),
            `${shot.label} failed vs ${riderName} (${save.fails})`,
          ]
        } else if (dc === null || save === null || save.saveMod === null || !rollSave) {
          volley.conditionNotes = [
            ...(volley.conditionNotes ?? []),
            dc === null
              ? `${shot.label}: no ${riderName} DC — resolve by hand`
              : `${shot.label}: no ${ability} save modifier — resolve ${riderName} by hand`,
          ]
          shouldApply = false
        } else {
          const saveRoll = await rollSave({ id: shot.id, label: shot.label, ...save }, ability, dc)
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
  const { shots, hits, criticals, unjudged, damage, wounds, defended, pushes, conditions, conditionNotes, covered, blocked } = volley
  const parts = [shots > 1 ? `${hits} of ${shots} hit` : hits > 0 ? 'hit' : unjudged > 0 ? 'rolled' : 'missed']
  if (criticals > 0) parts.push(criticals > 1 ? `${criticals} critical` : 'critical')
  if (damage > 0) parts.push(`${damage} damage`)
  const sentences = [`${spell}: ${parts.join(', ')}`, ...defended]
  for (const note of [...(covered ?? []), ...(blocked ?? [])]) sentences.push(note)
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
