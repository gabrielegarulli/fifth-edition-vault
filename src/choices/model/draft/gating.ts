// Per-step gating and save-error checks for the Character Builder draft.

import { pointsRemaining } from '@vault/derive/builderDraft.js'
import { STANDARD_ARRAY } from '@vault/derive/dnd5e.js'
import { speciesChoiceProblems } from '@vault/derive/speciesChoices.js'
import { optionChoicesComplete } from '@vault/derive/startingEquipment.js'

import type { BackgroundRow, ClassFence } from '../../../compendium'
import { speciesFeatProblems, type EquipmentOption, type FeatData } from '../choices'
import {
  ABILITY_KEYS,
  MANUAL_MAX,
  MANUAL_MIN,
  raceData,
  totalLevelOf,
  type BuilderDraft,
  type StepKey,
} from './types'

/** What the builder has loaded for the current choices. */
export interface StepContext {
  /** `raceData(...)` for the chosen species, or null when none / not loaded. */
  race: ReturnType<typeof raceData> | null
  /** The chosen class's fence, or null when none / not loaded. */
  classFence: ClassFence | null
  /** The chosen background's row. */
  background: BackgroundRow | null
  /** Every class's fence, by `draft.classes` index; `classFence` is `[0]` (MYDND-29). */
  classFences?: ReadonlyArray<ClassFence | null>
  /** The starting-equipment option the draft took, resolved — null for none. */
  equipmentOption?: EquipmentOption | null
  /** The background starting-equipment option the draft took, resolved — null for none (MYDND-174). */
  backgroundEquipmentOption?: EquipmentOption | null
  /** The picked feats with their fences: a species feat's +1 is read from it (MYDND-244). */
  feats?: readonly FeatData[]
  /** Whether the class offers a kit at all, so an unchosen one is a warning (MYDND-216). */
  equipmentOffered?: boolean
  /** The same for the background's kit. */
  backgroundEquipmentOffered?: boolean
}

/**
 * One thing the builder shows as open (MYDND-216). **An error blocks the save**;
 * a warning is a choice still open, and saving still works. `step` is where it
 * is answered; `'name'` is the name row above every step.
 */
export interface BuilderProblem {
  text: string
  step: StepKey | 'name'
}

/**
 * What stops a save: a name, a species and a class, and nothing else
 * (MYDND-116). Every other open question is a warning (`stepProblems`,
 * `openChoicesOf`, `scoresOverCap`), saved as it stands and finished in Edit.
 */
export function saveErrors(draft: BuilderDraft): BuilderProblem[] {
  return [
    ...(draft.name.trim() ? [] : [{ text: 'Name the character', step: 'name' as const }]),
    ...(draft.race ? [] : [{ text: 'Choose a species', step: 'species' as const }]),
    ...(draft.classes[0]?.id ? [] : [{ text: 'Choose a class', step: 'class' as const }]),
  ]
}

/**
 * What a step still leaves open, in words shown to the player — **warnings, never
 * a gate** since MYDND-216. The three that stop a save are `saveErrors`.
 *
 * Prose rather than codes because the page prints it, beside the control that
 * answers it: a disabled button with no reason is the web builder's VAULT-170
 * lesson.
 */
export function stepProblems(step: StepKey, draft: BuilderDraft, ctx: StepContext): string[] {
  switch (step) {
    case 'species':
      return draft.race
        ? [...speciesChoiceProblems(ctx.race, draft.race), ...speciesFeatProblems(draft, ctx.race, ctx.feats)]
        : []
    case 'class': {
      if (!draft.classes[0]?.id) return []
      const problems: string[] = []
      draft.classes.forEach((cls, i) => {
        const which = draft.classes.length > 1 ? ` for ${cls.name ?? `class ${i + 1}`}` : ''
        if (!cls.id) {
          problems.push(`Choose class ${i + 1}, or remove it`)
          return
        }
        const fence = i === 0 ? ctx.classFence : (ctx.classFences?.[i] ?? null)
        if (fence?.spellcasting_ability === 'flexible' && !cls.spellcastingAbility) {
          problems.push(`Choose a spellcasting ability${which}`)
        }
      })
      if (totalLevelOf(draft) > 20) problems.push('The levels add up to more than 20')
      return problems
    }
    case 'equipment': {
      if (draft.equipment?.granted) return []
      // A kit with an unanswered "which holy symbol?" or "which gaming set?" is
      // not handed over until it is answered (`kitComplete`): the grant would
      // silently skip the line. Taking no kit is a warning, not an error — a
      // player may start with nothing and buy their own (the web builder's rule).
      const problems: string[] = []
      if (ctx.equipmentOffered && !draft.equipment?.option) problems.push('Choose the class kit or its gold')
      if (ctx.backgroundEquipmentOffered && !draft.equipment?.backgroundOption) problems.push('Choose the background kit or its gold')
      if (!kitComplete(draft, ctx)) problems.push('Choose every item the kit leaves open')
      return problems
    }
    // Feature choices, feats and spells: an unanswered one is `openChoicesOf`'s,
    // listed under its feature and on Review, as the web builder outlines it.
    case 'spells':
      return []
    case 'background': {
      const b = draft.backgroundBonuses ?? {}
      if (!draft.background) return ['Choose a background']
      if (b.mode === 'three_ones') return []
      const problems: string[] = []
      if (!b.primary) problems.push('Choose the +2')
      if (!b.secondary) problems.push('Choose the +1')
      return problems
    }
    case 'abilities': {
      const scores = draft.abilityScores
      if (draft.abilityMethod === 'pointbuy') {
        const left = pointsRemaining(draft)
        if (left < 0) return [`${-left} point${left === -1 ? '' : 's'} over budget`]
        if (ABILITY_KEYS.some(k => scores[k] < 8 || scores[k] > 15)) return ['Point buy scores run from 8 to 15']
        return []
      }
      if (draft.abilityMethod === 'standard') {
        const assigned = ABILITY_KEYS.map(k => scores[k]).sort((a, b) => b - a)
        const expected = [...(STANDARD_ARRAY)].sort((a, b) => b - a)
        return assigned.every((v, i) => v === expected[i]) ? [] : ['Assign each standard array value once']
      }
      return ABILITY_KEYS.some(k => !Number.isInteger(scores[k]) || scores[k] < MANUAL_MIN || scores[k] > MANUAL_MAX)
        ? [`Scores run from ${MANUAL_MIN} to ${MANUAL_MAX}`]
        : []
    }
    case 'review':
      return []
  }
}

/**
 * Whether both kits' open lines are answered. An incomplete kit is not handed
 * over on a save, and stays to hand over on a later one, rather than handed over
 * without the line it left open.
 */
export function kitComplete(draft: BuilderDraft, ctx: StepContext): boolean {
  return (
    optionChoicesComplete(ctx.equipmentOption ?? null, draft.equipment?.choices ?? {}) &&
    optionChoicesComplete(ctx.backgroundEquipmentOption ?? null, draft.equipment?.backgroundChoices ?? {})
  )
}
