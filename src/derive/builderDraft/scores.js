// @ts-check
// Builder draft types, ability score arithmetic, point-buy helpers, and
// background ability bonus allocations (VAULT-165 / VAULT-166).
// Shared foundation for `./classes.js`, `./choices.js`, and `./persist.js`;
// public symbols are re-exported by name from `../builderDraft.js`.

import { backgroundAbilityBonus, pointsSpent } from '../vaultDerive.js'
import { POINT_COST, POINT_BUY_BUDGET } from '../dnd5e.js'
import { featAbilityChoice } from '../featAbilities.js'
import { withIncreases } from '../abilityIncreases.js'

/** @typedef {import('../featAbilities.js').FeatRowLike & { id?: string | null }} FeatRow */
/**
 * One class on the draft.
 *
 * @typedef {{
 *   id?: string | null,
 *   name?: string | null,
 *   level?: number | null,
 *   subclass?: { id?: string | null } | null,
 *   spellcastingAbility?: string | null,
 * }} DraftClass
 */
/** @typedef {{ featureId?: unknown, improvements?: unknown }} DraftFamiliar */
/**
 * The builder's draft, as far as these operations read it. The ones that hand
 * a draft back are generic over it and spread the one they were given, so a
 * caller's own draft type comes back as itself.
 *
 * @typedef {{
 *   name: string,
 *   avatarUrl: string,
 *   race?: import('../speciesChoices.js').DraftRace | null,
 *   classes: readonly DraftClass[],
 *   background?: unknown,
 *   originFeat?: unknown,
 *   backgroundBonuses?: Readonly<Record<string, string | null | undefined>> | null,
 *   abilityMethod?: string,
 *   abilityScores: Readonly<Record<string, number>>,
 *   saveProficiencies?: readonly string[],
 *   skillProficiencies: readonly string[],
 *   masteredWeapons?: unknown,
 *   featureChoices?: Readonly<Record<string, unknown>> | null,
 *   familiars: readonly DraftFamiliar[],
 *   spells?: unknown,
 *   equipment?: unknown,
 * }} Draft
 */
/**
 * A `featureChoices` pick, read for the fields these operations ask of it. A
 * bare array is a skill pick and is read apart.
 *
 * @typedef {{
 *   type?: string | null,
 *   first?: string | null,
 *   second?: string | null,
 *   featId?: string | null,
 *   featName?: string | null,
 *   featSource?: string | null,
 *   abilityBonus?: string | null,
 *   skills?: readonly string[] | null,
 * }} DraftPick
 */
/** @typedef {{ amount: number, max?: number | null }} ScoreIncrease */

/**
 * The draft's picks, each read as a `DraftPick`.
 *
 * @param {Readonly<Record<string, unknown>> | null | undefined} featureChoices
 * @returns {[string, DraftPick | null | undefined][]}
 */
export const pickEntries = featureChoices =>
  /** @type {[string, DraftPick | null | undefined][]} */ (Object.entries(featureChoices ?? {}))

/**
 * @param {Readonly<Record<string, unknown>> | null | undefined} featureChoices
 * @returns {(DraftPick | null | undefined)[]}
 */
export const picksOf = featureChoices => pickEntries(featureChoices).map(([, c]) => c)

/**
 * The skills the bare-array picks hold. `Array.isArray` answers `any[]`, so it
 * is said as the string list it is before it leaves.
 *
 * @param {Readonly<Record<string, unknown>> | null | undefined} featureChoices
 * @returns {string[]}
 */
export const arrayPickSkills = featureChoices =>
  Object.values(featureChoices ?? {}).flatMap(c => (Array.isArray(c) ? /** @type {string[]} */ (c) : []))

// --- Ability scores ---------------------------------------------------------

/**
 * @param {Draft} draft
 * @param {string} key
 * @returns {number}
 */
export function asiScoreBonus(draft, key) {
  return picksOf(draft.featureChoices)
    .filter(c => c?.type === 'score')
    .reduce((sum, c) => sum + (c?.first === key ? 1 : 0) + (c?.second === key ? 1 : 0), 0)
}

// The half-feat increases a draft's feat and boon picks have resolved —
// VAULT-166.
//
// Separate from `asiScoreBonus` because it cannot be answered by the draft
// alone: a feat offering one option stores no `abilityBonus` at all (that is the
// contract `featToEffects` and CONTEXT.md share), so the catalog row is the only
// place the ability is written down. `feats` is therefore required to get a
// complete answer and optional to call — a caller without the rows in hand gets
// the pre-VAULT-166 number rather than a crash.
//
// This is the builder's *display* arithmetic, deliberately mirroring what
// `effectBaking.js` bakes rather than replacing it. The saved character's scores
// still come from the effects pipeline; this exists so the ability panel and the
// picker's own cap check agree with what the character will become.
/**
 * @param {Draft} draft
 * @param {string} key
 * @param {readonly (FeatRow | null | undefined)[] | null} [feats]
 * @returns {number}
 */
export function featScoreBonus(draft, key, feats = []) {
  return featScoreIncreases(draft, key, feats).reduce((sum, i) => sum + i.amount, 0)
}

// The same increases one by one, each with the cap its feat names (an Epic
// Boon's 30) — what `effectiveScore` needs to hold them to it (VAULT-262).
/**
 * @param {Draft} draft
 * @param {string} key
 * @param {readonly (FeatRow | null | undefined)[] | null} [feats]
 * @returns {ScoreIncrease[]}
 */
export function featScoreIncreases(draft, key, feats = []) {
  /** @type {Map<string | null | undefined, FeatRow>} */
  const byId = new Map()
  for (const f of feats ?? []) if (f) byId.set(f.id, f)
  return picksOf(draft.featureChoices)
    .filter(c => (c?.type === 'feat' || c?.type === 'boon') && c.featId)
    .flatMap(c => {
      const choice = featAbilityChoice(byId.get(c?.featId))
      if (!choice) return []
      // The single-option case resolves itself, exactly as `featToEffects` does;
      // anything else counts only once the player has answered.
      const ability = choice.options.length === 1 ? choice.options[0] : c?.abilityBonus
      return ability === key ? [{ amount: choice.amount, max: choice.max }] : []
    })
}

// Every increase `key` takes in a draft, before any cap: the background's, each
// ASI's +1, each feat's. `effectiveScore` holds them to their maximum; a caller
// that wants to say what the cap swallowed passes them to `increasesLost`.
/**
 * @param {Draft} draft
 * @param {string} key
 * @param {readonly (FeatRow | null | undefined)[] | null} [feats]
 * @returns {ScoreIncrease[]}
 */
export function scoreIncreases(draft, key, feats = []) {
  const asis = picksOf(draft.featureChoices)
    .filter(c => c?.type === 'score')
    .flatMap(c => [c?.first, c?.second].filter(k => k === key).map(() => ({ amount: 1 })))
  return [
    { amount: backgroundAbilityBonus(draft.backgroundBonuses, key) },
    ...asis,
    ...featScoreIncreases(draft, key, feats),
  ]
}

// The score the draft will have: its base, raised by every increase but never
// past that increase's own maximum (VAULT-262). It agrees with
// `vaultAbilityScores`, which is what the saved character is baked by.
/**
 * @param {Draft} draft
 * @param {string} key
 * @param {readonly (FeatRow | null | undefined)[] | null} [feats]
 * @returns {number}
 */
export function effectiveScore(draft, key, feats = []) {
  return withIncreases(draft.abilityScores[key] ?? 8, scoreIncreases(draft, key, feats))
}

// The plain sum, before any cap — what an increase picker's "at 20" test reads.
// A picker subtracts its own pick and asks whether the rest already reaches the
// cap; against the capped score that undercounts (20 with its own +1 inside reads
// as 19) and would offer an ability the +1 cannot raise (VAULT-262).
/**
 * @param {Draft} draft
 * @param {string} key
 * @param {readonly (FeatRow | null | undefined)[] | null} [feats]
 * @returns {number}
 */
export function uncappedScore(draft, key, feats = []) {
  return scoreIncreases(draft, key, feats).reduce((sum, i) => sum + i.amount, draft.abilityScores[key] ?? 8)
}

/**
 * @param {Draft} draft
 * @returns {number}
 */
export function pointsRemaining(draft) {
  return POINT_BUY_BUDGET - pointsSpent(draft.abilityScores)
}

/**
 * @param {Draft} draft
 * @param {string} key
 * @returns {boolean}
 */
export function canIncrementScore(draft, key) {
  const s = draft.abilityScores[key]
  if (s >= 15) return false
  const cost = (POINT_COST[s + 1] ?? Infinity) - (POINT_COST[s] ?? 0)
  return pointsRemaining(draft) >= cost
}

/**
 * @param {Draft} draft
 * @returns {number}
 */
export function totalLevel(draft) {
  return draft.classes.reduce((sum, c) => sum + (c.level ?? 0), 0)
}

// --- Background ability increases (VAULT-165) --------------------------------

// The two allocation modes a 2024 background offers. `two_one` is the default
// and the shape every pre-VAULT-165 character is stored in, so an absent `mode`
// is read as this one rather than being treated as unset.
/** @type {readonly string[]} */
export const BACKGROUND_BONUS_MODES = ['two_one', 'three_ones']

const TWO_ONE_SLOTS = ['primary', 'secondary']
const THREE_ONES_SLOTS = ['first', 'second', 'third']

/**
 * @param {Draft} draft
 * @returns {'two_one' | 'three_ones'}
 */
export function backgroundBonusMode(draft) {
  return draft.backgroundBonuses?.mode === 'three_ones' ? 'three_ones' : 'two_one'
}

// `three_ones` has nothing to choose — it raises all three eligible abilities —
// so switching into it fills the slots outright. Switching back to `two_one`
// keeps whatever +2/+1 was picked before, because the two modes' fields do not
// overlap: a player toggling to see the other option and back loses nothing.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {string} mode
 * @param {readonly (string | null | undefined)[] | null | undefined} eligible
 * @returns {D}
 */
export function withBackgroundBonusMode(draft, mode, eligible) {
  if (!BACKGROUND_BONUS_MODES.includes(mode)) return draft
  const bonuses = draft.backgroundBonuses ?? {}
  if (mode === 'two_one') return { ...draft, backgroundBonuses: { ...bonuses, mode } }
  const [first = null, second = null, third = null] = eligible ?? []
  return { ...draft, backgroundBonuses: { ...bonuses, mode, first, second, third } }
}

// Picking the same ability for both the +2 and the +1 is not a legal spread, so
// choosing one for a slot clears the other slot if it already held it. The
// Selects also disable the taken option, but that only stops a *forward* pick —
// an old draft can arrive with both slots already equal.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {string} slot
 * @param {string | null | undefined} ability
 * @returns {D}
 */
export function withBackgroundBonus(draft, slot, ability) {
  if (!TWO_ONE_SLOTS.includes(slot)) return draft
  const bonuses = draft.backgroundBonuses ?? {}
  const other = slot === 'primary' ? 'secondary' : 'primary'
  return {
    ...draft,
    backgroundBonuses: {
      ...bonuses,
      mode: 'two_one',
      [slot]: ability || null,
      ...(ability && bonuses[other] === ability ? { [other]: null } : {}),
    },
  }
}

// Swapping Acolyte (INT/WIS/CHA) for Soldier (STR/DEX/CON) has to drop a +2 in
// Intelligence — the new background does not offer it. Without this the draft
// keeps a bonus no background grants, and because `vaultAbilityScores` reads the
// stored slots rather than re-checking the catalog, that bonus survives all the
// way onto the finished sheet.
/**
 * @template {Draft} D
 * @param {D} draft
 * @param {{ id?: string | null, name?: string | null, source?: string | null } | null | undefined} bg
 * @param {readonly (string | null | undefined)[] | null | undefined} eligible
 * @returns {D}
 */
export function withBackgroundSelected(draft, bg, eligible) {
  // No background grants nothing, whatever `eligible` says: a caller that
  // treats "unknown abilities" as all six (the Background step does) must not
  // keep the old +2/+1 or invent a +1 STR/DEX/CON for a character with no
  // background at all (MYDND-275).
  if (!bg) return { ...draft, background: null, backgroundBonuses: { mode: 'two_one', primary: null, secondary: null } }
  const background = { id: bg.id, name: bg.name, source: bg.source }
  const allowed = new Set(eligible ?? [])
  const bonuses = draft.backgroundBonuses ?? {}
  /** @type {Record<string, string | null | undefined>} */
  const kept = {}
  for (const slot of [...TWO_ONE_SLOTS, ...THREE_ONES_SLOTS]) {
    kept[slot] = allowed.has(bonuses[slot]) ? bonuses[slot] : null
  }
  const next = { ...bonuses, ...kept }
  // `three_ones` raises all three or it is not that mode at all; if any slot was
  // just cleared, refill from the new background rather than leaving a partial
  // spread that silently grants less than +1/+1/+1.
  if (backgroundBonusMode(draft) === 'three_ones') {
    const [first = null, second = null, third = null] = eligible ?? []
    return { ...draft, background, backgroundBonuses: { ...next, first, second, third } }
  }
  return { ...draft, background, backgroundBonuses: next }
}

// The slugs a Select must offer for `slot`: the background's eligible three,
// plus whatever the draft already holds there. A character built before this
// constraint existed can carry a pick outside the three, and an option a Select
// cannot find renders as an empty box — so the stale value is listed rather
// than dropped, and stays visible until the player changes it.
/**
 * @template {string | null | undefined} T
 * @param {Draft} draft
 * @param {string} slot
 * @param {readonly T[] | null | undefined} eligible
 * @returns {readonly (T | string)[]}
 */
export function backgroundBonusOptions(draft, slot, eligible) {
  const current = draft.backgroundBonuses?.[slot]
  const options = eligible ?? []
  return current && !/** @type {readonly unknown[]} */ (options).includes(current) ? [...options, current] : options
}
