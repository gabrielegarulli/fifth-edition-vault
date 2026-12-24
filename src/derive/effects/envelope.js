// @ts-check
// Effect envelope, activation gate, and amount grammar — VAULT-82 / VAULT-76.
//
// Reads and gates effect envelopes (`readEnvelope`, `effectApplies`,
// `applicableEffects`, `effectsOfType`) and evaluates the closed `amount`
// grammar (`resolveAmount`, `describeAmount`, `sumAmounts`). Re-exported by
// `../effects.js`.

/**
 * @typedef {import('./vocabulary.js').AmountObject} AmountObject
 * @typedef {import('./vocabulary.js').AmountContext} AmountContext
 * @typedef {import('./vocabulary.js').Effect} Effect
 * @typedef {import('./vocabulary.js').Envelope} Envelope
 */

// ---------------------------------------------------------------------------
// The envelope
// ---------------------------------------------------------------------------

/**
 * The fields every effect may carry regardless of its type.
 *
 * - `activation`  'passive' | 'activated' — whether a toggle governs it
 * - `duration`    prose; how long it lasts once activated
 * - `trigger`     prose. **Never detected.** Ruling 8 settles this for the whole
 *                 envelope: the design brief has no trigger-detection UI, so
 *                 `trigger: 'critical_hit'` is a printed reminder and nothing more
 * - `weapon`      a predicate narrowing the effect to some weapons
 * - `requires`    a precondition the sheet can check (`'armor'`, `'unarmored'`)
 * - `source`      the granting feature's display name
 * - `sourceFeatureId` the granting row's id
 * - `sourceKind`  'feat' | 'feature' | 'race' | 'item' — what kind of row that was
 * - `benefitKey`  which benefit of that row, for the choice and activation keys
 */
/** @type {readonly string[]} */
export const ENVELOPE_FIELDS = Object.freeze([
  'activation', 'duration', 'trigger', 'weapon', 'requires',
  'source', 'sourceFeatureId', 'sourceKind', 'benefitKey',
])

/**
 * The `weapon` predicate's vocabulary: every key `weaponMatches` in
 * `weaponActions.js` walks, and nothing else. It lives here rather than beside
 * its walker because the envelope owns it and `weaponActions.js` already
 * imports this file — not the other way round.
 *
 * **A key outside this list is not checked, so it narrows nothing.** VAULT-184:
 * `weaponQualifier` used to speak a `type` key ("with a quarterstaff") that the
 * walker had never heard of, so the effect read as one weapon and applied to
 * every weapon. `effectProblems` refuses any other key at save time, and a test
 * pins the describer to this list.
 */
/** @type {readonly string[]} */
export const WEAPON_PREDICATE_KEYS = Object.freeze([
  'category', 'property', 'grip', 'sole', 'ability', 'offHand',
  // One weapon by name (MYDND-243), matched as whole words of the held one's.
  'name',
])

/** @type {readonly string[]} */
export const WEAPON_PREDICATE_CATEGORIES = Object.freeze(['melee', 'ranged'])
/** @type {readonly string[]} */
export const WEAPON_PREDICATE_GRIPS = Object.freeze(['one-handed', 'two-handed'])

/** @type {readonly string[]} */
export const ACTIVATIONS = Object.freeze(['passive', 'activated'])

/** @type {readonly string[]} */
export const SOURCE_KINDS = Object.freeze(['feat', 'feature', 'race', 'item'])

/**
 * Read an effect's envelope, normalising the one field that has two spellings.
 *
 * **`active_only: true` and `activation: 'activated'` mean the same thing, and
 * both are read for one release.** Four live rows carry the old flag — Rage's
 * three resistances and its Strength-save advantage — and they are content, not
 * code, so they change on their own schedule. Reading both here is what lets the
 * consumers stop caring which spelling a row uses.
 *
 * @param {Effect | null | undefined} effect
 * @returns {Envelope} the envelope, with `activation` always one of ACTIVATIONS
 */
export function readEnvelope(effect) {
  /** @type {Effect} */
  const e = effect ?? {}
  const activation = e.activation ?? (e.active_only ? 'activated' : 'passive')
  return {
    activation: ACTIVATIONS.includes(activation) ? activation : 'passive',
    duration: e.duration ?? null,
    trigger: e.trigger ?? null,
    weapon: e.weapon ?? null,
    requires: e.requires ?? null,
    source: e.source ?? null,
    sourceFeatureId: e.sourceFeatureId ?? null,
    sourceKind: e.sourceKind ?? null,
    benefitKey: e.benefitKey ?? null,
  }
}

/**
 * Whether an effect only applies while something has switched it on.
 *
 * @param {Effect | null | undefined} effect
 */
export function isActivated(effect) {
  return readEnvelope(effect).activation === 'activated'
}

/**
 * The key an activated effect is toggled by.
 *
 * **Keyed per benefit, not per feature** (Ruling 9 and Ruling 11): one feat row
 * can carry several independently-toggled benefits, and two copies of a
 * repeatable feat must not collide. `<sourceKind>:<id>:<benefitKey>` is the same
 * shape `featureChoices` uses, so a benefit's choice and its toggle are found
 * under one addressing scheme rather than two.
 *
 * Falls back to the bare `sourceFeatureId` when there is no `benefitKey`, which
 * is what every row authored before this ticket looks like — and is exactly the
 * key `vault_state.activeFeatures` already holds, so the old state keeps working.
 *
 * A second copy of a repeatable feat carries a `copyKey`, the `featureChoices`
 * key it was taken under (MYDND-397), and ends its key with it. The first copy
 * has none, so every key already saved still names it.
 *
 * @param {Effect | null | undefined} effect
 * @returns {string|null} null when the effect names no source at all
 */
export function effectKey(effect) {
  const { sourceFeatureId, sourceKind, benefitKey } = readEnvelope(effect)
  if (!sourceFeatureId) return null
  const copy = effect?.copyKey ? `:${effect.copyKey}` : ''
  if (!benefitKey) return `${sourceFeatureId}${copy}`
  return `${sourceKind ?? 'feature'}:${sourceFeatureId}:${benefitKey}${copy}`
}

/**
 * **The one gate.** Whether an effect applies right now.
 *
 * Modelled on `itemBenefitsApply` (VAULT-51), and here for the same reason it
 * is: before this, the identical check was written out at
 * `deriveCharacterSheet.js:165` and `defenseGrants.js:34`, because
 * `sheet.resolvedEffects` is re-exported *unfiltered* and every consumer had to
 * re-derive the filter. Two copies of a rule that must agree forever is how a
 * resistance shows on the Defensive Profile while the same feature's AC bonus
 * does not.
 *
 * A passive effect always applies. An activated one applies only while its key
 * is switched on — and it is checked under **both** its per-benefit key and its
 * bare feature id, so state written before this ticket still switches Rage on.
 *
 * @param {Effect | null | undefined} effect
 * @param {ReadonlySet<string> | readonly string[] | null} [activeKeys] from `activeEffectKeys(vaultState)`
 * @returns {boolean}
 */
export function effectApplies(effect, activeKeys = new Set()) {
  if (!isActivated(effect)) return true
  const keys = activeKeys instanceof Set ? activeKeys : new Set(activeKeys ?? [])
  const key = effectKey(effect)
  const { sourceFeatureId } = readEnvelope(effect)
  // An activated effect with no source can never be switched on, so it never
  // applies — the safe direction, and it is a content bug rather than a state.
  if (!key) return false
  return keys.has(key) || (!!sourceFeatureId && keys.has(sourceFeatureId))
}

/**
 * The active-toggle keys held in `vault_state`, from either generation.
 *
 * `activeEffects` is the per-benefit list this ticket introduces;
 * `activeFeatures` is the per-feature list it replaces. **Both are read for one
 * release** — the second is what every live character carries today, and a
 * character mid-Rage must not have it switched off by a deploy.
 *
 * @param {{ activeEffects?: readonly string[] | null, activeFeatures?: readonly string[] | null } | null} [vaultState]
 * @returns {Set<string>}
 */
export function activeEffectKeys(vaultState) {
  return new Set([
    ...(vaultState?.activeEffects ?? []),
    ...(vaultState?.activeFeatures ?? []),
  ])
}

/**
 * Every effect that applies, given the character's toggles. The gate, applied.
 *
 * @template {Effect} E
 * @param {readonly E[] | null | undefined} effects
 * @param {ReadonlySet<string> | readonly string[] | null} [activeKeys]
 * @returns {E[]}
 */
export function applicableEffects(effects, activeKeys = new Set()) {
  return (effects ?? []).filter(e => effectApplies(e, activeKeys))
}

/**
 * Effects of one type, already gated. The shape most consumers want.
 *
 * @template {Effect} E
 * @param {readonly (E | null | undefined)[] | null | undefined} effects
 * @param {string} type
 * @returns {E[]}
 */
export function effectsOfType(effects, type) {
  return (effects ?? []).filter(/** @returns {e is E} */ e => e?.type === type)
}

// ---------------------------------------------------------------------------
// The amount grammar — Ruling 7 / VAULT-76
// ---------------------------------------------------------------------------

// The kinds an amount may take. Closed, and each has exactly one consumer.
/** @type {readonly string[]} */
export const AMOUNT_KINDS = Object.freeze([
  'proficiency_bonus', 'ability_modifier', 'class_level', 'dice', 'sum',
])

// `ability_modifier` may name an ability, or *point at one* the character makes
// true. Both back-references are closed names resolved from `ctx`, never
// expressions — the same reason `AMOUNT_KINDS` is an enum rather than a parser.
//
//   feat_choice  the ability this feat raised — Ruling 9's back-reference.
//                `featToEffects` writes the player's pick in its place at the
//                bake (MYDND-397), each copy of the feat its own, so it is only
//                met here in the catalog or on a feat still waiting for a pick.
//   attack       the ability the *attack being rolled* used, which is not a
//                property of the character at all: a Finesse weapon takes the
//                better of STR and DEX, so one dagger answers 'str' for the
//                barbarian and 'dex' for the rogue. Two-Weapon Fighting's
//                "your ability modifier" means exactly this and nothing else
//                (VAULT-11), which is why naming an ability outright would be
//                wrong for half the characters who take it.
//
// An unset back-reference resolves to null and the amount is unresolvable,
// which is correct: `attack` off a weapon line has no answer, and Ruling 7
// says an unresolvable formula renders as prose rather than as a wrong number.
/** @type {Readonly<Record<string, (ctx: AmountContext) => string | null>>} */
const BACK_REFERENCES = Object.freeze({
  feat_choice: ctx => ctx.featChoiceAbility ?? null,
  attack: ctx => ctx.attackAbility ?? null,
})

// What each back-reference is called when it cannot be resolved — see
// `amountText` in `describe.js`. Kept beside the table above so adding one
// cannot leave the catalog rendering an effect's type name instead of its
// sentence.
/** @type {Readonly<Record<string, string>>} */
export const BACK_REFERENCE_NAMES = Object.freeze({
  feat_choice: "this feat's ability",
  attack: 'ability',
})

/**
 * Resolve an effect's `amount` against a character.
 *
 * A literal number resolves to itself, which is every amount authored today.
 * Beyond that the grammar is a **closed set of tagged objects**, never an
 * expression string — VAULT-66 rejects the generic form and the reason
 * generalises: *a mistyped target must be distinguishable from a real one*.
 * `{ kind: 'proficiency_bonus' }` either parses or does not;
 * `"prof_bonus * 2"` fails silently at render time on one character's sheet,
 * months later.
 *
 * **An unresolvable amount returns `null`, never 0.** Zero is a real answer a
 * feature can legitimately give, so collapsing "I could not work this out" into
 * it would make a broken effect look like a weak one. Callers that need a number
 * to add should treat null as "render the prose instead", which is what Ruling 7
 * means by an unresolvable formula being *ruled prose* rather than a failure.
 *
 * `{ kind: 'dice' }` resolves to `null` too — dice are not a number until they
 * are rolled. `describeAmount` is what renders one.
 *
 * `ctx` (`AmountContext`): `pb`, the proficiency bonus; `abilityMods`, keyed
 * str/dex/con/int/wis/cha; `classLevels`, keyed by class name;
 * `featChoiceAbility`, the ability this feat raised, for
 * `ability: 'feat_choice'` (see `BACK_REFERENCES`); `attackAbility`, the ability
 * the attack being rolled used, for `ability: 'attack'`, supplied only by
 * `weaponActions.js`.
 *
 * @param {unknown} raw the amount
 * @param {AmountContext} [ctx]
 * @returns {number|null}
 */
export function resolveAmount(raw, ctx = {}) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  // A string is rejected outright rather than parsed. This is the whole point of
  // the closed enum, so it must not be quietly coerced here.
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const amount = /** @type {AmountObject} */ (raw)
  if (!AMOUNT_KINDS.includes(amount.kind ?? '')) return null

  switch (amount.kind) {
    case 'proficiency_bonus': {
      const pb = ctx.pb
      if (typeof pb !== 'number') return null
      const times = amount.times ?? 1
      return typeof times === 'number' ? pb * times : null
    }
    case 'ability_modifier': {
      const ability = BACK_REFERENCES[amount.ability ?? '']?.(ctx) ?? amount.ability
      if (!ability) return null
      const mod = ctx.abilityMods?.[ability]
      if (typeof mod !== 'number') return null
      // "equal to your Charisma modifier (minimum of +1)" — Aura of Protection,
      // Thaumaturge, Wholeness of Body (MYDND-265). `max` is the other end,
      // "(maximum bonus of +2)" (MYDND-345).
      const floored = typeof amount.min === 'number' ? Math.max(amount.min, mod) : mod
      return typeof amount.max === 'number' ? Math.min(amount.max, floored) : floored
    }
    case 'class_level': {
      const level = ctx.classLevels?.[amount.class ?? '']
      return typeof level === 'number' ? level : null
    }
    // Dice are not a number until they are thrown. A caller wanting to render
    // "1d8 + 3" asks describeAmount; one wanting to roll it reads `notation`.
    case 'dice':
      return null
    case 'sum': {
      if (!Array.isArray(amount.of)) return null
      let total = 0
      for (const part of amount.of) {
        const value = resolveAmount(part, ctx)
        // One unresolvable member makes the whole sum unresolvable — a partial
        // total is a wrong number wearing the costume of a right one.
        if (value === null) return null
        total += value
      }
      return total
    }
    default:
      return null
  }
}

/**
 * An amount as text, for the cases that cannot be a single number.
 *
 * `1d8 + PB + CHA` is Knight of the Rose's temp HP: Ruling 6 hands the player
 * the resolved formula and lets them type the result, so the formula has to
 * render with live numbers in it even though it never becomes one.
 *
 * @param {unknown} raw the amount
 * @param {AmountContext} [ctx]
 * @returns {string|null} null when nothing can be said about it
 */
export function describeAmount(raw, ctx = {}) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const amount = /** @type {AmountObject} */ (raw)

  if (amount.kind === 'dice') return amount.notation ?? null
  if (amount.kind === 'sum') {
    if (!Array.isArray(amount.of)) return null
    const parts = amount.of.map(part => describeAmount(part, ctx)).filter(/** @returns {p is string} */ p => Boolean(p))
    return parts.length > 0 ? parts.join(' + ') : null
  }
  const value = resolveAmount(amount, ctx)
  return value === null ? null : String(value)
}

/**
 * The numeric total of every effect of one type, resolved through the grammar.
 *
 * Unresolvable amounts contribute nothing rather than poisoning the sum, which
 * is the opposite of `{ kind: 'sum' }`'s rule above and deliberately so: there,
 * a missing member means one formula is unanswerable; here, one broken effect
 * among several must not silently zero a character's hit points.
 *
 * @param {readonly (Effect | null | undefined)[] | null | undefined} effects
 * @param {string} type
 * @param {AmountContext} [ctx]
 * @returns {number}
 */
export function sumAmounts(effects, type, ctx = {}) {
  return effectsOfType(effects, type).reduce((total, e) => {
    const value = resolveAmount(e.amount ?? 0, ctx)
    return total + (value ?? 0)
  }, 0)
}
