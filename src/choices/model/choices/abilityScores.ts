import { ABILITY_SCORE_CAP, increasesLost } from '@vault/derive/abilityIncreases.js'
import { effectiveScore, multiclassPrereqsUnmet, scoreIncreases, uncappedScore } from '@vault/derive/builderDraft.js'
import { ABILITY_FULL } from '@vault/derive/speciesChoices.js'

import { ADJUSTMENT_CAP } from '../../../characterModel'
import { baseClassName } from '../../../compendium'
import { ABILITY_KEYS, type AbilityKey, type BuilderDraft } from '../draft'

import type { FeatData } from './types'

// Ability scores: effective scores, the cap, multiclass prerequisites.
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.

// --- Scores -------------------------------------------------------------------

export function effectiveScores(draft: BuilderDraft, feats: readonly FeatData[]): Record<AbilityKey, number> {
  return Object.fromEntries(ABILITY_KEYS.map(k => [k, effectiveScore(draft, k, [...feats])])) as Record<
    AbilityKey,
    number
  >
}

/**
 * The sum an increase picker tests its cap against: every increase, before the
 * cap (VAULT-262). A picker subtracts its own pick and asks whether the rest
 * already reaches 20; against the capped score, 20 with the pick's own +1 inside
 * reads as 19, and the picker would offer an ability the +1 cannot raise.
 */
export function uncappedScores(draft: BuilderDraft, feats: readonly FeatData[]): Record<AbilityKey, number> {
  return Object.fromEntries(ABILITY_KEYS.map(k => [k, uncappedScore(draft, k, [...feats])])) as Record<
    AbilityKey,
    number
  >
}

/** What an increase may raise a score to when it names no maximum of its own. */
export { ABILITY_SCORE_CAP }

export interface ScoreOverCap {
  ability: AbilityKey
  /** The score the character has: the increases held to their maximums. */
  score: number
  /** The points of increase the maximum swallowed. */
  lost: number
}

/**
 * The increases a score cannot take (MYDND-155, MYDND-181) — a warning, because
 * an open question never gates a save.
 *
 * Since VAULT-262 `@vault/derive` holds every increase to its own maximum, 20
 * unless it names another, so a score is never baked past it: what is left to
 * say is that a point was spent on nothing. An Epic Boon's +1 to 30 is lost only
 * past 30, and a base already over 20 (a D&D Beyond conversion's finals, a
 * Manual's) is never lowered, both by derive's rule.
 *
 * `AsiPicker`'s `atCap` cannot catch these: Features comes before Background
 * and Abilities, so at pick time the base scores are not set yet (a standard
 * array starts at 0).
 */
export function scoresOverCap(draft: BuilderDraft, feats: readonly FeatData[]): ScoreOverCap[] {
  return ABILITY_KEYS.flatMap(ability => {
    const base = draft.abilityScores[ability] ?? 8
    const lost = increasesLost(base, scoreIncreases(draft, ability, [...feats]))
    return lost > 0 ? [{ ability, lost, score: effectiveScore(draft, ability, [...feats]) }] : []
  })
}

/** How the warning reads, the same in the sidebar, on Abilities and on Review. */
export function scoreOverCapText({ ability, score, lost }: ScoreOverCap): string {
  const name = ABILITY_FULL[ability] ?? ability
  return `${name} stops at ${score}: ${lost} point${lost === 1 ? '' : 's'} of increase ${lost === 1 ? 'is' : 'are'} lost`
}

/** A score with the player's modifier lines on it (MYDND-216): penalties first, then bonuses held to 30. */
export function adjustedScore(draft: BuilderDraft, ability: AbilityKey, score: number): number {
  const values = (draft.abilityAdjustments ?? []).filter(a => a.ability === ability).map(a => a.value)
  let total = score
  for (const v of values) if (v < 0) total += v
  for (const v of values) if (v > 0) total = Math.max(total, Math.min(total + v, ADJUSTMENT_CAP))
  return total
}

/**
 * The scores a prerequisite is judged on (MYDND-402), or null while they are not
 * set: a standard array still unassigned is all 0s, and untouched point buy all
 * 8s. Classes and feats are asked before the Abilities step, so judging those
 * would warn every new character about scores nobody chose.
 */
export function judgedScores(draft: BuilderDraft, feats: readonly FeatData[]): Record<AbilityKey, number> | null {
  const base = ABILITY_KEYS.map(k => draft.abilityScores[k])
  if (base.some(s => !s) || base.every(s => s === 8)) return null
  const scores = effectiveScores(draft, feats)
  return Object.fromEntries(
    ABILITY_KEYS.map(k => [k, draft.abilityOverrides?.[k] ?? adjustedScore(draft, k, scores[k])]),
  ) as Record<AbilityKey, number>
}

// --- Multiclass ---------------------------------------------------------------

export interface MulticlassProblem {
  /** The class's name as the draft holds it. */
  className: string
  text: string
}

/**
 * The classes whose prerequisite the scores do not meet (MYDND-402). The rule
 * asks it of the new class **and of every class already held**, the first one
 * included, so a single-class character is asked nothing until `adding` names a
 * second. Homebrew always passes, and so does a score not set yet.
 */
export function multiclassProblems(
  draft: BuilderDraft,
  feats: readonly FeatData[],
  adding: string | null = null,
): MulticlassProblem[] {
  const names = [...draft.classes.flatMap(c => (c.id && c.name ? [c.name] : [])), ...(adding ? [adding] : [])]
  const scores = names.length > 1 ? judgedScores(draft, feats) : null
  if (!scores) return []
  return names.flatMap(className => {
    const unmet = multiclassPrereqsUnmet(scores, baseClassName(className))
    return unmet ? [{ className, text: `${className}: multiclass prerequisite not met. It needs ${unmet}` }] : []
  })
}
