// Pure vitals operations for spell slots, feature uses, rests, casting,
// concentration, defences, Wild Shape, familiars, inspiration, and conditions.

import { clampExhaustion, exhaustionInCondition } from './exhaustion'
import type { RestRecovery } from '../restRecovery'
import { nonNegative, type DefenseType, type Vitals, type WildShapeForm } from './fence'
import { settlePact, spendPact, type PactSlots } from './pactSlots'

/** One fewer, and the key gone at zero, so the fence does not carry `3: 0`. */
function decrement(counts: Record<string, number>, key: string): Record<string, number> {
  const used = counts[key] ?? 0
  if (used <= 0) return counts
  const next = { ...counts }
  if (used === 1) delete next[key]
  else next[key] = used - 1
  return next
}

/**
 * Spend one spell slot of a rank, if one is left.
 *
 * `max` is passed in rather than read: the sheet states it, and a transform
 * that went looking for it would be a second reader of the charsheet fence.
 */
export function spendSlot(vitals: Vitals, rank: number, max: number): Vitals {
  const key = String(rank)
  const used = vitals.spellSlotsUsed[key] ?? 0
  if (used >= nonNegative(max)) return vitals
  return { ...vitals, spellSlotsUsed: { ...vitals.spellSlotsUsed, [key]: used + 1 } }
}

/** Give back one spent slot of a rank. Refunding is never blocked — it corrects a click. */
export function refundSlot(vitals: Vitals, rank: number): Vitals {
  return { ...vitals, spellSlotsUsed: decrement(vitals.spellSlotsUsed, String(rank)) }
}

/** Spend one use of a free cast, if one is left. */
export function spendUse(vitals: Vitals, key: string, max: number): Vitals {
  const used = vitals.featureUsesUsed[key] ?? 0
  if (used >= nonNegative(max)) return vitals
  return { ...vitals, featureUsesUsed: { ...vitals.featureUsesUsed, [key]: used + 1 } }
}

export function refundUse(vitals: Vitals, key: string): Vitals {
  return { ...vitals, featureUsesUsed: decrement(vitals.featureUsesUsed, key) }
}

/**
 * Spend several points of a pool at once — Lay on Hands (MYDND-47). Refuses an
 * amount larger than what is left rather than spending part of it: "heal 7" from
 * a pool of 5 is a mistake to correct, not 5 to take.
 */
export function spendPoints(vitals: Vitals, key: string, amount: number, max: number): Vitals {
  const n = Math.floor(nonNegative(amount))
  const used = vitals.featureUsesUsed[key] ?? 0
  if (n === 0 || used + n > nonNegative(max)) return vitals
  return { ...vitals, featureUsesUsed: { ...vitals.featureUsesUsed, [key]: used + n } }
}

/** Refill one pool — the web sheet's per-row restore. */
export function restoreUses(vitals: Vitals, key: string): Vitals {
  if (!(key in vitals.featureUsesUsed)) return vitals
  const featureUsesUsed = { ...vitals.featureUsesUsed }
  delete featureUsesUsed[key]
  return { ...vitals, featureUsesUsed }
}

/**
 * What a short rest gives back beyond the fixed clears below — worked out from
 * the sheet by `characterModel/model/spells/slots.ts`'s `shortRestPlan`, and passed in so this module
 * stays free of the slot rules.
 */
export interface ShortRestRecovery extends RestRecovery {
  /** Spell slot ranks to refill — a pact-only caster's, on a note with no `pact_slots`. */
  slotRanks?: readonly number[]
  /** The character's Pact Magic slots, all of which come back (MYDND-401). */
  pact?: PactSlots | null
  /** Free casts and class resources that recover on a short rest. */
  useKeys?: readonly string[]
  /** Uses handed back on a pool that otherwise waits for a long rest (MYDND-47). */
  regain?: Readonly<Record<string, number>>
}

/**
 * A short rest.
 *
 * **It heals nothing on its own**, which is the rule and is worth stating
 * because it is the first thing that looks like a bug. A short rest is an
 * *opportunity* to spend hit dice; spending them is a separate, per-die choice
 * because each one is a roll the player wants to see. So all this does is clear
 * what a short rest clears.
 *
 * **Temporary hit points stay** (MYDND-392). They last until they are spent or
 * you finish a *long* rest, unless the feature that grants them says otherwise,
 * in both editions; clearing them here cost Armor of Agathys, False Life and
 * Dark One's Blessing their pools early.
 */
export function shortRest(vitals: Vitals, recovery: ShortRestRecovery = {}): Vitals {
  const settled = settlePact(vitals, recovery.pact)
  const spellSlotsUsed = { ...settled.spellSlotsUsed }
  const pactSlotsUsed = recovery.pact ? 0 : settled.pactSlotsUsed
  for (const rank of recovery.slotRanks ?? []) delete spellSlotsUsed[String(rank)]
  const featureUsesUsed = { ...vitals.featureUsesUsed }
  for (const key of recovery.useKeys ?? []) delete featureUsesUsed[key]
  for (const [key, n] of Object.entries(recovery.regain ?? {})) {
    const left = (featureUsesUsed[key] ?? 0) - nonNegative(n)
    if (left > 0) featureUsesUsed[key] = left
    else delete featureUsesUsed[key]
  }
  return recovered({ ...vitals, activeEffects: [], spellSlotsUsed, pactSlotsUsed, featureUsesUsed }, recovery)
}

/** The features' share of a rest. Inspiration is held or not, so a second is no more. */
function recovered(vitals: Vitals, { inspiration, exhaustion = 0 }: RestRecovery): Vitals {
  if (!inspiration && exhaustion <= 0) return vitals
  return {
    ...vitals,
    heroicInspiration: vitals.heroicInspiration || inspiration === true,
    exhaustion: Math.max(0, clampExhaustion(vitals.exhaustion) - exhaustion),
  }
}

/**
 * A long rest: full hit points, temp gone, death saves cleared, every spell slot
 * back, **every spent hit die back** ("all spent Hit Point Dice", XPHB), and
 * **one level of Exhaustion off** (MYDND-310) — one, not all: a character on 3
 * needs three nights. `recovery` is what the character's own features add
 * (MYDND-405), Human's Heroic Inspiration among them.
 */
export function longRest(vitals: Vitals, recovery: RestRecovery = {}): Vitals {
  const rested: Vitals = {
    ...vitals,
    exhaustion: Math.max(0, clampExhaustion(vitals.exhaustion) - 1),
    damage: 0,
    temp: 0,
    hitDiceSpent: {},
    // Every slot and every free cast: a long rest is the reset the rest are
    // measured against.
    spellSlotsUsed: {},
    pactSlotsUsed: 0,
    featureUsesUsed: {},
    deathSaves: { successes: 0, failures: 0 },
    instantDeath: false,
    activeEffects: [],
    // Eight hours outlasts nearly every concentration spell, and nobody
    // concentrates through sleep.
    concentration: null,
    // Wild Shape lasts hours equal to half the Druid level; a long rest outlasts it.
    wildShape: null,
    // A familiar rests with its master.
    familiarDamage: {},
  }
  return recovered(rested, recovery)
}

/** Switch an activated effect on or off. The gate `effectApplies` consumes. */
export function toggleEffect(vitals: Vitals, key: string, on?: boolean): Vitals {
  const want = on ?? !vitals.activeEffects.includes(key)
  const without = vitals.activeEffects.filter(k => k !== key)
  return { ...vitals, activeEffects: want ? [...without, key] : without }
}

/** What a cast costs (MYDND-46). Each part optional: a cantrip costs nothing. */
export interface CastCost {
  /**
   * A spell slot of this rank, against the sheet's maximum for it. With `pact`
   * it is a Pact Magic slot (MYDND-401), and `max` is how many of those there are.
   */
  slot?: { rank: number; max: number; pact?: PactSlots }
  /** A free cast — Mystic Arcanum and the like — by its `feature_uses_used` key. */
  use?: { key: string; max: number }
  /** The spell's name when it is a concentration spell. */
  concentration?: string | null
}

/**
 * Cast a spell: spend what it costs and, for a concentration spell, start
 * concentrating on it — **in one write**. Two actions would be two writes, and
 * the second is refused while the first is busy, so a cast that spent the slot
 * would silently not start concentrating.
 *
 * A slot or use with none left leaves the vitals unchanged and starts nothing:
 * a cast that could not be paid for did not happen.
 */
export function castSpell(vitals: Vitals, cost: CastCost, max: number | null = null): Vitals {
  let next = vitals
  if (cost.slot) {
    next = cost.slot.pact ? spendPact(next, cost.slot.pact) : spendSlot(next, cost.slot.rank, cost.slot.max)
    if (next === vitals) return vitals
  }
  if (cost.use) {
    const before = next
    next = spendUse(next, cost.use.key, cost.use.max)
    if (next === before) return vitals
  }
  const name = cost.concentration?.trim()
  return name && !castWithoutConcentration(vitals, cost, max) ? { ...next, concentration: name } : next
}

/**
 * Whether this cast's Concentration would not start (MYDND-501), for the caller
 * to say so. The cast is still paid for: whether an Incapacitated character
 * casts at all is the table's, and a condition nobody cleared must not eat it.
 */
export function castWithoutConcentration(vitals: Vitals, cost: CastCost, max: number | null): boolean {
  return Boolean(cost.concentration?.trim()) && cannotConcentrate(vitals.conditions, atZero(vitals, max))
}

/**
 * Start or clear concentration directly — e.g. from the encounter tracker or a non-spell ability (MYDND-309).
 * Starting it is refused to a character who cannot concentrate; clearing never is.
 */
export function setConcentration(vitals: Vitals, spell: string | null, max: number | null = null): Vitals {
  const name = typeof spell === 'string' ? spell.trim() : ''
  const next = name === '' ? null : name
  if (next !== null && cannotConcentrate(vitals.conditions, atZero(vitals, max))) return vitals
  return vitals.concentration === next ? vitals : { ...vitals, concentration: next }
}

/** Stop concentrating — a failed save, or the player's choice. */
export function endConcentration(vitals: Vitals): Vitals {
  return vitals.concentration === null ? vitals : { ...vitals, concentration: null }
}

/**
 * The Constitution save to keep concentrating after taking damage: DC 10 or half
 * the damage, whichever is higher, to a maximum of 30 (2024).
 */
export function concentrationDc(damage: number): number {
  return Math.min(30, Math.max(10, Math.floor(nonNegative(damage) / 2)))
}

/**
 * Set a defence by hand, replacing whatever was stored for that value — one
 * answer per damage type, the web sheet's `setDefense` rule (MYDND-48).
 */
export function setDefense(vitals: Vitals, value: string, type: DefenseType): Vitals {
  const v = value.trim().toLowerCase()
  if (!v) return vitals
  return { ...vitals, defenses: [...vitals.defenses.filter(d => d.value !== v), { type, value: v }] }
}

/** Withdraw a hand-set defence. A grant on the same value is not stored, so it stays. */
export function clearDefense(vitals: Vitals, value: string): Vitals {
  const v = value.trim().toLowerCase()
  return { ...vitals, defenses: vitals.defenses.filter(d => d.value !== v) }
}

/**
 * Take a beast form (MYDND-51), in one write: the form, the temporary hit
 * points it grants (kept if already higher — they do not stack), and one use of
 * Wild Shape when the sheet counts them. With no uses left it refuses, as the
 * web sheet's `wildShapeInto` caps the counter.
 */
export function shapeInto(
  vitals: Vitals,
  form: WildShapeForm,
  { tempHp, uses, key = 'wild_shape' }: { tempHp: number; uses: number | null; key?: string },
): Vitals {
  let next = vitals
  if (uses !== null) {
    next = spendUse(vitals, key, uses)
    if (next === vitals) return vitals
  }
  return { ...next, wildShape: form, temp: Math.max(next.temp, nonNegative(tempHp)) }
}

/** Back to the Druid. The temporary hit points stay — they are the Druid's now. */
export function revertShape(vitals: Vitals): Vitals {
  return vitals.wildShape === null ? vitals : { ...vitals, wildShape: null }
}

/** Damage or heal a familiar, within its maximum. */
export function hurtFamiliar(vitals: Vitals, featureId: string, delta: number, max: number): Vitals {
  const now = vitals.familiarDamage[featureId] ?? 0
  const next = Math.max(0, Math.min(nonNegative(max), now + Math.trunc(delta)))
  const familiarDamage = { ...vitals.familiarDamage }
  if (next === 0) delete familiarDamage[featureId]
  else familiarDamage[featureId] = next
  return { ...vitals, familiarDamage }
}

/** Gain or spend Heroic Inspiration. Not a counter — you have it or you don't. */
export function setInspiration(vitals: Vitals, on: boolean): Vitals {
  return vitals.heroicInspiration === on ? vitals : { ...vitals, heroicInspiration: on }
}

/**
 * Set the Exhaustion level (MYDND-310), clamped to 0–6. The stepper's one
 * write; the rules it carries are `exhaustion.ts`'s.
 */
export function setExhaustion(vitals: Vitals, level: number): Vitals {
  const next = clampExhaustion(level)
  return vitals.exhaustion === next ? vitals : { ...vitals, exhaustion: next }
}

/**
 * Declare or clear a condition. Prose is the final state; see ADR 0003.
 *
 * **Exhaustion is not a string any more** (MYDND-310): `"exhaustion"` (or
 * `"exhaustion 3"`) reaches the level instead. On raises it to at least what
 * the string names — so a spell that imposes Exhaustion through
 * `applyVitalsCondition` lands, and never lowers a level already worse — and
 * off clears it, which is what clearing a condition chip always meant.
 *
 * **Incapacitated ends Concentration** (2024; MYDND-393), and so do the four
 * conditions that include it. Turning one on clears `concentration` in the
 * same returned vitals, so the sheet chip, the encounter tracker and a spell's
 * `applyVitalsCondition` all drop it in their one write, as `takeDamage` does
 * at 0 hit points. Turning it off never brings Concentration back: it ended.
 */
export function toggleCondition(vitals: Vitals, condition: string, on?: boolean): Vitals {
  const name = String(condition ?? '').trim()
  if (name === '') return vitals
  const level = exhaustionInCondition(name)
  if (level !== null) {
    const want = on ?? vitals.exhaustion === 0
    return setExhaustion(vitals, want ? Math.max(vitals.exhaustion, level) : 0)
  }
  const want = on ?? !vitals.conditions.includes(name)
  const without = vitals.conditions.filter(c => c !== name)
  const next = { ...vitals, conditions: want ? [...without, name] : without }
  return want && endsConcentration(name) ? { ...next, concentration: null } : next
}

/** Incapacitated and the conditions that include it (2024), lowercased. */
const INCAPACITATING = new Set(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'])

/** Whether being under `condition` ends Concentration: Incapacitated, or one that includes it. */
export function endsConcentration(condition: string): boolean {
  return INCAPACITATING.has(condition.trim().toLowerCase())
}

/** At 0 hit points; never with no known maximum, as `takeDamage` cannot tell either. */
const atZero = (vitals: Vitals, max: number | null): boolean => max !== null && max > 0 && vitals.damage >= max

/** Whether Concentration cannot start (MYDND-501): under one of those conditions, or at 0 hit points. */
export function cannotConcentrate(conditions: readonly string[], down: boolean): boolean {
  return down || conditions.some(endsConcentration)
}
