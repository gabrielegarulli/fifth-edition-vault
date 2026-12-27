// A character's vitals (`vault-vitals`): HP, damage, healing, death saves, hit
// dice and XP rules, plus named re-exports of the fence and resource helpers
// (`./vitals/*`). The store that writes it is `characters/store/vitals.ts`.

import type { Sheet } from './sheet/sheet'
import { nonNegative, type Vitals } from './vitals/fence'

/**
 * A character's mutable state — the half of a sheet that play changes.
 *
 * ## Why this is not in the charsheet fence
 *
 * `renderNote` replaces **the whole managed region** on every re-sync, because
 * the charsheet fence's contract is "mirrors D&D Beyond". Hit points spent in a
 * fight, hit dice spent on a short rest, death saves and XP are the opposite of
 * that: nobody but the table authors them, and a Re-sync-all would silently
 * reset every one.
 *
 * So they live in their own ` ```vault-vitals ` fence, written *outside* the
 * managed markers. `setFence` appends when the fence is absent and replaces in
 * place when it is present, so it lands after the managed region and survives a
 * re-sync untouched.
 *
 * This is not a new pattern — MYDND-6's ` ```vault-inventory ` is there for the
 * identical reason. A third fence invented for a third reason would have been
 * the signal that the first two were wrong.
 *
 * ## It records damage taken, not current hit points
 *
 * **`damage`, not `current`.** Storing an absolute current HP against a maximum
 * that is about to change is how the two come to disagree: level up, the sheet's
 * max goes 50 → 58 on the next re-sync, and a stored `current: 43` has silently
 * cost the character eight points of headroom. In 5e a level-up raises current
 * and maximum together, so the *damage* is the durable quantity and
 * `current = max - damage` is the derivation.
 *
 * `hit_dice_spent` is the same shape against the sheet's `hit_dice` totals, and
 * for the same reason.
 *
 * ## Clamping happens on read, not on write
 *
 * A stored `damage` greater than the current maximum is not corrected in the
 * file. It is clamped when projected, so that lowering a maximum temporarily —
 * which a GM does — and raising it back does not destroy the number underneath.
 * The file holds what happened; the projection holds what it means now.
 *
 * ## `present` is the handover, and leaving it out loses the import
 *
 * D&D Beyond reports a *current* hit point total, and the charsheet fence
 * carries it. So until this plugin has written anything, **that number is the
 * truth** — and projecting `max - damage` over an absent fence would show a
 * character at full health who had walked out of a fight on 94 of 101. (Caught
 * by `characters.test.tsx`, which asserts the roster shows exactly that.)
 *
 * `present` is therefore a real tri-state and not a convenience: no fence means
 * the sheet governs, a fence means this does. The handover happens on the first
 * mutation, which **seeds `damage` from the sheet's own current** so nothing
 * jumps at the moment of transition.
 *
 * After the handover, a re-sync no longer moves hit points. That is deliberate:
 * two files that both believe they own current HP is worse than one that does,
 * and the one being played in should win.
 */

export {
  EMPTY_VITALS,
  VITALS_FENCE,
  emptyVitals,
  extractVitalsForWrite,
  extractVitalsFromNote,
  parseVitals,
  serialiseVitals,
  writeVitalsToNote,
  type DeathSaves,
  type DefenseType,
  type StoredDefense,
  type Vitals,
  type WildShapeForm,
} from './vitals/fence'
export {
  castSpell,
  clearDefense,
  concentrationDc,
  endConcentration,
  hurtFamiliar,
  longRest,
  refundSlot,
  refundUse,
  restoreUses,
  revertShape,
  setConcentration,
  setDefense,
  setExhaustion,
  setInspiration,
  shapeInto,
  shortRest,
  spendPoints,
  spendSlot,
  spendUse,
  cannotConcentrate,
  castWithoutConcentration,
  endsConcentration,
  toggleCondition,
  toggleEffect,
  type CastCost,
  type ShortRestRecovery,
} from './vitals/resources'
export { ordinarySpent, pactSpent, refundPact, settlePact, spendPact, type PactSlots } from './vitals/pactSlots'
export { MAX_EXHAUSTION, clampExhaustion, exhaustionD20Penalty, exhaustionInCondition, foldExhaustion } from './vitals/exhaustion'

// ---------------------------------------------------------------------------
// Health, hit dice, death saves, and XP. All pure, testable without a vault.
// ---------------------------------------------------------------------------

/** The maximum a sheet claims, or null when it does not claim one. */
export function maxHpOf(sheet: Sheet | null | undefined): number | null {
  const max = sheet?.hp?.max
  return typeof max === 'number' && Number.isFinite(max) && max > 0 ? Math.floor(max) : null
}

/**
 * The handover: vitals that have never been written, seeded from the sheet.
 *
 * Called once, on the first mutation, so a character imported on 94 of 101
 * starts the overlay at 7 damage rather than at full health. Without it the
 * first click of a `Damage 5` would read as 101 → 96, silently healing the
 * seven points the import knew about.
 *
 * Idempotent: vitals that already exist are returned untouched, so this can sit
 * unconditionally in front of every transform.
 */
export function seedFromSheet(vitals: Vitals, sheet: Sheet | null | undefined): Vitals {
  if (vitals.present) return vitals
  const max = maxHpOf(sheet)
  const current = sheet?.hp?.current
  const seeded: Vitals = { ...vitals, present: true }
  if (max !== null && typeof current === 'number' && Number.isFinite(current)) {
    seeded.damage = Math.max(0, Math.min(max, max - Math.floor(current)))
  }
  // Temp comes across too — it is on the sheet and it is still on the character.
  const temp = sheet?.hp?.temp
  if (typeof temp === 'number' && Number.isFinite(temp) && temp > 0) seeded.temp = Math.floor(temp)
  return seeded
}

/** What a hit can carry beyond its number (MYDND-396). */
export interface DamageOptions {
  /** A Critical Hit: two death-save failures, not one, at 0 hit points. */
  critical?: boolean
}

/**
 * Apply damage: temporary hit points absorb first, and only the remainder
 * reaches the character.
 *
 * That order is the rule and it is not a detail — a character with 5 temp taking
 * 3 damage has taken *no* damage, and recording 3 against `damage` would make
 * the temp pool decorative. Overkill below zero is discarded rather than
 * accumulated: a stored `damage` of 400 against a max of 40 would make every
 * subsequent heal look like it did nothing.
 *
 * ## Dying, in the same transform (MYDND-396)
 *
 * The overkill is still not stored, but it is *read* before it is thrown away:
 *
 * - **Dropping to 0** with a remainder of at least the maximum is massive
 *   damage: `instantDeath`.
 * - **Already at 0**, damage of at least the maximum is `instantDeath` too;
 *   less is one death-save failure, **two on a Critical Hit**. A Stable
 *   character (three successes) starts dying again: the successes go, the
 *   failure counts.
 *
 * **Damage never lowers the stored number** (MYDND-449). It can be above the
 * maximum: take 200 of 224, then take off the amulet that gave 60 of them. The
 * cap is on what this hit adds, or one more hit would write the 200 down to
 * 164 and heal the character when the amulet goes back on.
 *
 * Only damage that gets past temporary hit points counts, as above. With no
 * known maximum none of it applies: nothing here can tell the character is at 0.
 */
export function takeDamage(vitals: Vitals, max: number | null, amount: number, options: DamageOptions = {}): Vitals {
  const incoming = nonNegative(amount)
  if (incoming === 0) return vitals

  const absorbed = Math.min(vitals.temp, incoming)
  const through = incoming - absorbed
  const ceiling = max ?? Number.MAX_SAFE_INTEGER

  const damage = Math.max(vitals.damage, Math.min(ceiling, vitals.damage + through))
  const next: Vitals = {
    ...vitals,
    temp: vitals.temp - absorbed,
    damage,
    // At 0 hit points a character is Incapacitated, and that ends
    // concentration outright — no save (MYDND-46).
    concentration: max !== null && damage >= max ? null : vitals.concentration,
  }
  if (max === null || through === 0) return next

  const current = Math.max(0, max - vitals.damage)
  // What is left once the hit has taken the character to 0. Negative while
  // they are still standing.
  const remainder = through - current
  if (remainder >= max) return { ...next, instantDeath: true }
  if (current > 0 || vitals.instantDeath || vitals.deathSaves.failures >= 3) return next

  const stable = vitals.deathSaves.successes >= 3
  return {
    ...next,
    deathSaves: {
      successes: stable ? 0 : vitals.deathSaves.successes,
      failures: Math.min(3, vitals.deathSaves.failures + (options.critical ? 2 : 1)),
    },
  }
}

/**
 * Heal. Capped at the maximum, which is what `damage` reaching 0 means.
 *
 * **Healing does not touch temporary hit points.** They are a separate pool with
 * their own duration, and a cure that topped them up would be inventing a rule.
 *
 * **Regaining any hit points resets both death-save counts** (MYDND-392), in
 * this same transform so it is one write. Left alone, two failures hid while
 * the character was up and came back at the next drop. Stale marks on a
 * character already at full are cleared too; with nothing to change, the same
 * object comes back.
 *
 * **It heals from the hit points on screen, so it needs the maximum**
 * (MYDND-449). Damage stored above it (gear taken off since) shows as 0, and
 * healing 10 there is 10, not 10 points of a number the projection clamps away.
 * `max` is required, `null` where the sheet has none, so no caller can forget it.
 */
export function heal(vitals: Vitals, max: number | null, amount: number): Vitals {
  const n = nonNegative(amount)
  const saves = vitals.deathSaves
  const marked = saves.successes > 0 || saves.failures > 0
  if (n === 0 || (vitals.damage === 0 && !marked && !vitals.instantDeath)) return vitals
  return {
    ...vitals,
    damage: Math.max(0, Math.min(vitals.damage, max ?? Number.MAX_SAFE_INTEGER) - n),
    deathSaves: marked ? { successes: 0, failures: 0 } : saves,
    // Whatever brings a character back (MYDND-396): *Revivify* is a heal.
    instantDeath: false,
  }
}

/**
 * Set temporary hit points.
 *
 * **They do not stack — the higher pool wins.** Two castings of *false life* do
 * not make a bigger pool, and adding them would be the single most common way a
 * character ends up unkillable by accident. Setting a *lower* value is still
 * allowed when it is explicit (`replace`), because a GM reducing a pool is a
 * ruling and the app should not argue.
 */
export function setTemp(vitals: Vitals, amount: number, replace = false): Vitals {
  const n = nonNegative(amount)
  if (!replace && n <= vitals.temp) return vitals
  return { ...vitals, temp: n }
}

/**
 * A death saving throw, resolved from what it rolled (MYDND-396): `face` is the
 * kept d20, `total` the roll with every bonus and penalty on it.
 *
 * - **A natural 20** regains 1 hit point, which is `heal`'s and so clears both
 *   counts in the same write.
 * - **A natural 1** is two failures.
 * - Otherwise a **total of 10 or more** is a success, anything less a failure.
 *
 * A character who is not dying — above 0, Stable or dead — is returned as is:
 * there is no death save to make. Nor with no known maximum, which is the
 * same "cannot tell it is at 0" as `takeDamage`'s, and the panel offers no
 * roll then either.
 */
export function resolveDeathSave(vitals: Vitals, max: number | null, face: number, total: number): Vitals {
  const saves = vitals.deathSaves
  if (max === null || vitals.damage < max) return vitals
  if (vitals.instantDeath || saves.successes >= 3 || saves.failures >= 3) return vitals
  if (face === 20) return heal(vitals, max, 1)
  if (face === 1) return recordDeathSave(vitals, 'failure', 2)
  return recordDeathSave(vitals, total >= 10 ? 'success' : 'failure')
}

/** Record a death save. Three of either is the end of the count. */
export function recordDeathSave(vitals: Vitals, kind: 'success' | 'failure', count = 1): Vitals {
  const n = Math.max(1, nonNegative(count))
  const saves = { ...vitals.deathSaves }
  if (kind === 'success') saves.successes = Math.min(3, saves.successes + n)
  else saves.failures = Math.min(3, saves.failures + n)
  return { ...vitals, deathSaves: saves }
}

/**
 * Hit dice a character has left, per line of the sheet's `hit_dice`.
 *
 * The sheet states totals as `13d8`; this subtracts what has been spent. A line
 * whose formula cannot be read reports a total of 0 rather than guessing, which
 * makes it visibly unspendable instead of quietly infinite.
 */
export function hitDicePool(
  sheet: Sheet | null | undefined,
  vitals: Vitals,
): { label: string; sides: number; total: number; spent: number; remaining: number }[] {
  const lines = Array.isArray(sheet?.hit_dice) ? sheet.hit_dice : []
  return lines.map(line => {
    const m = /^\s*(\d+)\s*d\s*(\d+)\s*$/i.exec(String(line.formula ?? ''))
    const total = m ? parseInt(m[1], 10) : 0
    const sides = m ? parseInt(m[2], 10) : 0
    const spent = Math.min(total, nonNegative(vitals.hitDiceSpent[line.label]))
    return { label: line.label, sides, total, spent, remaining: Math.max(0, total - spent) }
  })
}

/**
 * Spend one hit die from a line, if any remain, and heal by what it rolled — one
 * transform, so one write (MYDND-155). With no die left it heals nothing either.
 *
 * `rolled` is the die plus Constitution, and **a spent die heals at least 1**
 * (XPHB, Short Rest: "minimum of 1 Hit Point"), which a low die and a negative
 * modifier would otherwise fall under.
 */
export function spendHitDie(vitals: Vitals, sheet: Sheet | null | undefined, label: string, rolled: number): Vitals {
  const line = hitDicePool(sheet, vitals).find(l => l.label === label)
  if (!line || line.remaining <= 0) return vitals
  const spent = { ...vitals, hitDiceSpent: { ...vitals.hitDiceSpent, [label]: line.spent + 1 } }
  return heal(spent, maxHpOf(sheet), Math.max(1, rolled))
}

/** Award or remove XP. A `null` XP becomes a number the first time it is set. */
export function addXp(vitals: Vitals, delta: number): Vitals {
  const n = Number(delta)
  if (!Number.isFinite(n) || n === 0) return vitals
  return { ...vitals, xp: Math.max(0, Math.floor((vitals.xp ?? 0) + n)) }
}

export function setXp(vitals: Vitals, value: number | null): Vitals {
  if (value === null) return { ...vitals, xp: null }
  const n = Number(value)
  if (!Number.isFinite(n)) return vitals
  return { ...vitals, xp: Math.max(0, Math.floor(n)) }
}
