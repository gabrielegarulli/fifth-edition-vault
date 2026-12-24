// Damage that meets defences, and a volley's hits on a character (MYDND-412).
//
// `afterDefences` came down here from `spellEffects/model/attack.ts`, which
// re-exports it: a monster's token and a character's note meet a hit the same way.

import { resolveDefenseGrants } from '@vault/derive/defenseGrants.js'
import { damageSections } from '@vault/derive/defenseSections.js'
import { effectApplies, resolveAmount } from '@vault/derive/effects.js'
import { sheetAmountContext } from '@vault/derive/sheetBenefits.js'

import type { ResolvedEffect } from '../../compendium'
import type { Sheet } from './sheet/sheet'
import { takeDamage, type Vitals } from './vitals'

/** A creature's damage defences, lower-cased. */
export interface Defences {
  immune: string[]
  resistant: string[]
  vulnerable: string[]
}

export const NO_DEFENCES: Defences = { immune: [], resistant: [], vulnerable: [] }

export type Defence = 'immune' | 'resistant' | 'vulnerable' | 'resistant and vulnerable'

/**
 * Immunity takes it all, resistance halves rounding down, vulnerability doubles.
 * With both, both apply in that order (2024, MYDND-403): 15 is 7, then 14.
 */
export function afterDefences(
  amount: number,
  damageType: string | null | undefined,
  defences: Defences = NO_DEFENCES,
): { dealt: number; defence: Defence | null } {
  const type = damageType?.trim().toLowerCase()
  if (!type) return { dealt: amount, defence: null }
  if (defences.immune.includes(type)) return { dealt: 0, defence: 'immune' }
  const resistant = defences.resistant.includes(type)
  const vulnerable = defences.vulnerable.includes(type)
  const halved = resistant ? Math.floor(amount / 2) : amount
  return {
    dealt: vulnerable ? halved * 2 : halved,
    defence: resistant && vulnerable ? 'resistant and vulnerable' : resistant ? 'resistant' : vulnerable ? 'vulnerable' : null,
  }
}

/**
 * Hand-declared effects, given the envelope the gate needs.
 *
 * `sourceKind`/`sourceFeatureId` are stamped the same way `featEffects.ts`
 * stamps a catalog one, because `effectKey` is `null` without them and an
 * activated effect then never applies. A declared effect may name its own
 * `source` and `benefitKey`; what it may not do is go without an id.
 */
export function declaredEffects(raw: readonly Record<string, unknown>[]): ResolvedEffect[] {
  return raw.map((effect, i) => ({
    ...effect,
    type: String(effect.type),
    source: typeof effect.source === 'string' ? effect.source : 'Declared',
    sourceKind: 'feat' as const,
    sourceFeatureId: typeof effect.sourceFeatureId === 'string' ? effect.sourceFeatureId : `declared-${i}`,
    benefitKey: typeof effect.benefitKey === 'string' ? effect.benefitKey : null,
    benefitName: typeof effect.benefitName === 'string' ? effect.benefitName : null,
  }))
}

/**
 * The feats whose effects a character has: its fence's and its sheet's, the
 * fence first, because it is where a GM corrects a name D&D Beyond spelled
 * differently. A fence is editable, so `feats:` may be anything by the time it
 * is read back, hence the coercion.
 */
export function featNamesOf(fenceFeats: readonly string[], sheetFeats: unknown): string[] {
  const fromSheet = Array.isArray(sheetFeats) ? sheetFeats.map(f => String(f ?? '').trim()).filter(Boolean) : []
  return [...new Set([...fenceFeats, ...fromSheet])]
}

/**
 * A character's damage defences as its Defences tab shows them (MYDND-48), at
 * their highest tier: resistance and immunity to fire is immunity to fire.
 * Vulnerability is the exception (MYDND-403): the tab drops one beside a
 * resistance, to show each type once, but the damage meets both.
 *
 * - the sheet's `defenses` (D&D Beyond's, from its modifiers) and
 *   `worn_defenses` (the worn items', laid over on read);
 * - the hand-set ones in `vault-vitals`;
 * - every effect's grant, through the tab's own resolver and its gate: the
 *   feats' (`catalogEffects`, resolved by the caller, which has the catalog),
 *   a Vault character's baked `feature_effects` (Rage's only while switched
 *   on) and the declared ones.
 */
export function characterDefences(
  sheet: Sheet | null | undefined,
  vitals: Vitals,
  catalogEffects: readonly ResolvedEffect[] = [],
): Defences {
  const baked = Array.isArray(sheet?.feature_effects) ? (sheet.feature_effects as ResolvedEffect[]) : []
  const grants = [
    ...[...(sheet?.defenses ?? []), ...(sheet?.worn_defenses ?? [])].map(d => ({
      type: d.type,
      value: d.value,
      source: d.source ?? undefined,
    })),
    ...resolveDefenseGrants({
      character: { source: 'vault' },
      sheet: { resolvedEffects: [...catalogEffects, ...baked, ...declaredEffects(vitals.effects)] },
      vaultState: { activeEffects: vitals.activeEffects },
    }),
  ]
  const sections = damageSections(vitals.defenses, grants)
  const values = (entries: readonly { value: string }[]) => entries.map(e => e.value.trim().toLowerCase())
  const immune = values(sections.immunity)
  const vulnerable = values([...vitals.defenses, ...grants].filter(d => d.type === 'vulnerability'))
  return {
    immune,
    resistant: values(sections.resistance),
    vulnerable: [...new Set(vulnerable)].filter(v => !immune.includes(v)),
  }
}

/** An amount that comes off a hit before its defences (MYDND-438): Heavy Armor Master's. */
export interface DamageReduction {
  amount: number
  /** The damage types it counts together, lower-cased; empty is every type. */
  types: string[]
  /** Whether only an attack's hit is reduced, so an area spell is not. */
  attackOnly: boolean
  /** Whether it takes Heavy armor. */
  heavyArmor: boolean
  /** Whether it counts right now: what it asks to be worn is worn. */
  applies: boolean
  source: string | null
}

/**
 * The character's `damage_reduction` effects, resolved (MYDND-438), for the
 * Defences tab and for a strike. `effects` are `rollEffects`' joined list.
 *
 * One that needs Heavy armor without it is listed with `applies: false`, so the
 * tab can say why it does not count. One this cannot read is left out rather than
 * guessed at: an amount that does not resolve, a `from` or `requires` nobody
 * knows, and a `trigger` in prose nothing has switched on, as `rollModes` has it.
 */
export function damageReductions(
  sheet: Pick<Sheet, 'proficiency_bonus' | 'abilities' | 'worn_armor'> | null | undefined,
  effects: readonly ResolvedEffect[],
  activeEffects: readonly string[],
): DamageReduction[] {
  const active = new Set(activeEffects)
  const ctx = sheetAmountContext(
    {
      pb: sheet?.proficiency_bonus ?? 2,
      // A fence is editable, so a line may have neither by the time it is read back.
      abilityScores: (sheet?.abilities ?? [])
        .filter(a => typeof a.label === 'string' && typeof a.mod === 'number')
        .map(a => ({ key: a.label.toLowerCase(), mod: a.mod })),
    },
    null,
  )
  const out: DamageReduction[] = []
  for (const e of effects) {
    if (e.type !== 'damage_reduction' || !effectApplies(e, active)) continue
    if (e.trigger && e.activation !== 'activated') continue
    if (e.from != null && e.from !== 'attack') continue
    if (e.requires != null && e.requires !== 'heavy_armor') continue
    const amount = resolveAmount(e.amount ?? null, ctx)
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue
    const types: readonly unknown[] = Array.isArray(e.damageTypes) ? e.damageTypes : []
    const heavyArmor = e.requires === 'heavy_armor'
    out.push({
      amount,
      types: types.filter((t): t is string => typeof t === 'string').map(t => t.trim().toLowerCase()),
      attackOnly: e.from === 'attack',
      heavyArmor,
      applies: !heavyArmor || sheet?.worn_armor === 'heavy',
      source: typeof e.source === 'string' ? e.source : null,
    })
  }
  return out
}

/** One damage roll of a hit: its total, and its type. */
export interface DamageRoll {
  amount: number
  type: string | null
}

/**
 * One hit on a target: its rolls, each meeting the defences on its own (a Flame
 * Tongue's fire is resisted where its slashing is not), and whether it was a
 * critical. A hit is one damage instance, so its parts are dealt together.
 */
export interface Strike {
  parts: readonly DamageRoll[]
  critical: boolean
  /** Whether an attack roll landed it (MYDND-438); a spell's save or a smite's own dice did not. */
  attack?: boolean
}

/** What one part of a strike did, after the target's defences. */
export interface DealtPart {
  dealt: number
  defence: Defence | null
  /** What a reduction took off it first (MYDND-438). Absent when none did. */
  reduced?: number
}

/**
 * A strike's parts after the reductions, which come before Resistance: "bonuses,
 * penalties, or multipliers are applied first; Resistance is applied second"
 * (2024, Order of Application). One reduction is one amount off the whole hit,
 * so a mace's bludgeoning and its rider's piercing share it. It is not spent on
 * a part the character is immune to.
 */
function afterReductions(strike: Strike, reductions: readonly DamageReduction[], defences: Defences): (DamageRoll & { reduced: number })[] {
  const parts = strike.parts.map(part => ({ ...part, reduced: 0 }))
  for (const reduction of reductions) {
    if (!reduction.applies || (reduction.attackOnly && !strike.attack)) continue
    let left = reduction.amount
    for (const part of parts) {
      const type = part.type?.trim().toLowerCase() ?? ''
      if (reduction.types.length > 0 && !reduction.types.includes(type)) continue
      if (defences.immune.includes(type)) continue
      const off = Math.min(left, part.amount)
      part.amount -= off
      part.reduced += off
      left -= off
    }
  }
  return parts
}

/**
 * A volley's strikes on a character, in order, as one transform (ADR 0003):
 * each strike's parts lose the character's reductions, then meet its defences, and each strike with
 * anything left is one `takeDamage`, critical or not. So three beams on a
 * character at 0 hit points are three death-save failures (MYDND-396), all in
 * the one write. `parts` is every part's outcome, strike by strike.
 */
export function strikeVitals(
  vitals: Vitals,
  max: number | null,
  strikes: readonly Strike[],
  defences: Defences,
  reductions: readonly DamageReduction[] = [],
): { vitals: Vitals; parts: DealtPart[] } {
  const parts: DealtPart[] = []
  let next = vitals
  for (const strike of strikes) {
    let total = 0
    for (const part of afterReductions(strike, reductions, defences)) {
      const outcome = afterDefences(part.amount, part.type, defences)
      parts.push(part.reduced > 0 ? { ...outcome, reduced: part.reduced } : outcome)
      total += outcome.dealt
    }
    if (total > 0) next = takeDamage(next, max, total, { critical: strike.critical })
  }
  return { vitals: next, parts }
}
