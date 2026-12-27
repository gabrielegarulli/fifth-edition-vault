// @ts-check
// Core Vault character types, constants, identity readers, ability scores,
// hit points, and shared derivation helpers. Foundation for the other modules
// under `./` and re-exported by name from `../vaultDerive.js`.

import { PROF_BY_LEVEL, POINT_COST, ABILITY_FULL_NAMES, abilityMod } from '../dnd5e.js'
import { withIncreases } from '../abilityIncreases.js'
import { sumAmounts } from '../effects.js'

/** @typedef {import('../effects.js').Effect} Effect */
/** @typedef {import('../effects.js').AmountContext} AmountContext */
/** @typedef {import('../weaponActions.js').InventoryRow} InventoryRow */

// A Vault character's `json`, as far as this file reads it. **It is read, not
// checked**: `data()` takes it on trust, as this file always has, and every
// reader below is written for a key that is missing. A key the builder writes
// and this does not name is simply not read here.

/**
 * @typedef {{
 *   id?: string | null,
 *   name?: string | null,
 *   level?: number | null,
 *   hit_die?: number | null,
 *   subclass?: { name?: string | null } | string | null,
 * }} VaultClass
 */
/**
 * How a 2024 background's increase was allocated; see `backgroundAbilityBonus`.
 *
 * @typedef {{
 *   mode?: string | null,
 *   primary?: string | null,
 *   secondary?: string | null,
 *   first?: string | null,
 *   second?: string | null,
 *   third?: string | null,
 * }} BackgroundBonuses
 */
/**
 * An invocation or a metamagic option as the builder stores it: the whole
 * entry, so the sheet needs no fetch.
 *
 * @typedef {{ name?: string | null, description?: string | null, [field: string]: unknown }} OptionPick
 */
/**
 * One builder pick in `featureChoices`. Which fields it has depends on `type`.
 *
 * @typedef {{
 *   type?: string | null,
 *   first?: string | null,
 *   second?: string | null,
 *   label?: string | null,
 *   optionName?: string | null,
 *   optionDescription?: string | null,
 *   className?: string | null,
 *   minLevel?: number | null,
 *   uses?: number | null,
 *   resets?: string | null,
 *   spells?: readonly ({ spellId?: string | null, spellName: string, spellLevel: number } | null | undefined)[] | null,
 *   metamagic?: readonly (OptionPick | null | undefined)[] | null,
 *   invocations?: readonly (OptionPick | null | undefined)[] | null,
 * }} FeatureChoice
 */
/**
 * @typedef {{
 *   name?: string | null,
 *   avatarUrl?: string | null,
 *   backdropUrl?: string | null,
 *   race?: { id?: string | null, name?: string | null } | null,
 *   classes?: readonly VaultClass[] | null,
 *   abilityScores?: Readonly<Record<string, number | null | undefined>> | null,
 *   ability_overrides?: Readonly<Record<string, unknown>> | null,
 *   backgroundBonuses?: BackgroundBonuses | null,
 *   featureChoices?: Readonly<Record<string, FeatureChoice | null | undefined>> | null,
 *   feats?: readonly ({ id?: string | null, name?: string | null } | null | undefined)[] | null,
 *   originFeat?: { id?: string | null, name?: string | null } | null,
 *   hp?: { current?: number | null, max?: number | null } | null,
 *   hp_max_override?: unknown,
 *   speed?: number | null,
 *   saveProficiencies?: readonly string[] | null,
 *   skillProficiencies?: readonly string[] | null,
 *   skillExpertise?: readonly string[] | null,
 *   familiars?: readonly unknown[] | null,
 * }} VaultJson
 */
/**
 * A character row. Only its `json` is read, through `data()`.
 *
 * @typedef {{ json?: unknown } | null | undefined} VaultChar
 */
/** @typedef {{ notation: string, dice: { count: number, sides: number }[], modifier: number }} ResourceRoll */
/**
 * A resource pool, as the sheet renders it and the rests refill it.
 *
 * @typedef {{
 *   key: string,
 *   name: string,
 *   uses: number,
 *   resets: string,
 *   detail?: string,
 *   die?: number,
 *   roll?: ResourceRoll,
 *   unit?: string,
 *   pool?: boolean,
 *   shortRestRegain?: number,
 * }} FeatureResource
 */
/** @typedef {{ source: string | null, condition: string | null }} AdvantageSource */
/** @typedef {{ sense: string, range: number, source: string | null }} Sense */

export const VAULT_SKILLS = [
  { name: 'Acrobatics',     slug: 'acrobatics',     ability: 'dex' },
  { name: 'Animal Handling',slug: 'animal_handling', ability: 'wis' },
  { name: 'Arcana',         slug: 'arcana',          ability: 'int' },
  { name: 'Athletics',      slug: 'athletics',       ability: 'str' },
  { name: 'Deception',      slug: 'deception',       ability: 'cha' },
  { name: 'History',        slug: 'history',         ability: 'int' },
  { name: 'Insight',        slug: 'insight',         ability: 'wis' },
  { name: 'Intimidation',   slug: 'intimidation',    ability: 'cha' },
  { name: 'Investigation',  slug: 'investigation',   ability: 'int' },
  { name: 'Medicine',       slug: 'medicine',        ability: 'wis' },
  { name: 'Nature',         slug: 'nature',          ability: 'int' },
  { name: 'Perception',     slug: 'perception',      ability: 'wis' },
  { name: 'Performance',    slug: 'performance',     ability: 'cha' },
  { name: 'Persuasion',     slug: 'persuasion',      ability: 'cha' },
  { name: 'Religion',       slug: 'religion',        ability: 'int' },
  { name: 'Sleight of Hand',slug: 'sleight_of_hand', ability: 'dex' },
  { name: 'Stealth',        slug: 'stealth',         ability: 'dex' },
  { name: 'Survival',       slug: 'survival',        ability: 'wis' },
]

/** @type {Readonly<Record<string, string>>} */
export const VAULT_ABILITY_LABELS = {
  str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA',
}

// Canonically `dnd5e.js`'s `ABILITY_FULL_NAMES`; kept under this name because
// the UI imports it from here.
export const VAULT_ABILITY_FULL = ABILITY_FULL_NAMES

export const VAULT_ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha']

/**
 * @param {VaultChar} char
 * @returns {VaultJson}
 */
export function data(char) {
  return /** @type {VaultJson} */ (char?.json ?? {})
}

/**
 * @param {readonly Effect[]} effects
 * @param {string} type
 * @returns {Effect[]}
 */
export function effectsOfType(effects, type) {
  return effects.filter(e => e.type === type)
}

// The context every amount is resolved against — VAULT-76's grammar needs the
// character's proficiency bonus, ability modifiers and class levels to turn
// `{ kind: 'proficiency_bonus' }` into a number.
//
// Takes the already-computed ability modifiers rather than the character,
// because `vaultAbilityScores` is what produces them and an amount inside an
// `ability_score_bonus` would otherwise be defined in terms of itself. Callers
// that resolve ability scores pass `{}` and get `null` for a modifier-keyed
// amount, which is the honest answer at that point in the derivation.
/**
 * @param {VaultChar} char
 * @param {Readonly<Record<string, number>>} [abilityMods]
 * @returns {AmountContext}
 */
export function amountContext(char, abilityMods = {}) {
  /** @type {Record<string, number>} */
  const classLevels = {}
  for (const cls of (data(char).classes ?? [])) {
    if (cls?.name) classLevels[cls.name] = cls.level ?? 0
  }
  return { pb: vaultPb(char), abilityMods, classLevels }
}

/**
 * @param {readonly { key: string, mod: number }[]} scores
 * @returns {Record<string, number>}
 */
export function modMap(scores) {
  return Object.fromEntries(scores.map(a => [a.key, a.mod]))
}

// Advantage is not arithmetic, so it cannot fold into a `total` — it rides as
// its own flag with the granting features named, so the sheet never shows it
// unexplained. `vaultSaves` emitted this shape first, for Barbarian Danger Sense
// and Rage; VAULT-82 generalises it to attack rolls and ability checks rather
// than writing the same reduce out four more times.
//
// `key` is the field the effect narrows by — `ability` for saves and checks —
// or null for a type that applies to every roll of its kind.
/**
 * @param {readonly Effect[]} effects
 * @param {string} type
 * @param {'ability' | null} [key]
 * @returns {Record<string, AdvantageSource[]>}
 */
export function groupSources(effects, type, key = null) {
  /** @type {Record<string, AdvantageSource[]>} */
  const map = {}
  for (const e of effectsOfType(effects, type)) {
    const bucket = key ? e[key] : '*'
    if (!bucket) continue
    ;(map[bucket] ??= []).push({
      source: e.source ?? null,
      // Ruling 3: advantage on saves *against a condition* is this qualifier,
      // not a type of its own. Null for the unqualified case.
      condition: e.condition ?? null,
    })
  }
  return map
}

// The `{ advantage, advantageSources }` half of the shape above, for one bucket.
/**
 * @param {Readonly<Record<string, readonly AdvantageSource[]>>} map
 * @param {string} [bucket]
 */
export function advantageState(map, bucket = '*') {
  const entries = map[bucket] ?? []
  return {
    advantage: entries.length > 0,
    advantageSources: /** @type {string[]} */ (entries.map(x => x.source).filter(Boolean)),
    conditions: /** @type {string[]} */ (entries.map(x => x.condition).filter(Boolean)),
  }
}

// Dice notation for a resource's attached roll. A negative modifier has to read
// "1d10 - 1" rather than "1d10 + -1", which a Monk with a Dexterity penalty
// would otherwise get on Deflect Attacks.
/**
 * @param {number} count
 * @param {number} sides
 * @param {number} modifier
 */
export function rollNotation(count, sides, modifier) {
  const dice = `${count}d${sides}`
  if (!modifier) return dice
  return modifier > 0 ? `${dice} + ${modifier}` : `${dice} - ${Math.abs(modifier)}`
}

/**
 * @param {VaultChar} char
 * @returns {number}
 */
export function vaultPb(char) {
  const level = vaultTotalLevel(char)
  return PROF_BY_LEVEL[(level ?? 1) - 1] ?? 2
}

/**
 * @param {VaultChar} char
 * @returns {number}
 */
export function vaultTotalLevel(char) {
  const classes = data(char).classes ?? []
  return classes.reduce((sum, c) => sum + (c.level ?? 0), 0) || 1
}

/**
 * @param {VaultChar} char
 * @param {string} name
 * @returns {number}
 */
export function vaultClassLevel(char, name) {
  return (data(char).classes ?? []).find(c => c?.name === name)?.level ?? 0
}

/**
 * @param {VaultChar} char
 * @returns {string}
 */
export function vaultName(char) {
  return data(char).name ?? '—'
}

/**
 * @param {VaultChar} char
 * @returns {string | null}
 */
export function vaultAvatarUrl(char) {
  return data(char).avatarUrl ?? null
}

/**
 * @param {VaultChar} char
 * @returns {string | null}
 */
export function vaultBackdropUrl(char) {
  return data(char).backdropUrl ?? null
}

/**
 * @param {VaultChar} char
 * @returns {string | null}
 */
export function vaultRace(char) {
  return data(char).race?.name ?? null
}

/**
 * @param {VaultChar} char
 * @returns {string}
 */
export function vaultFormatClasses(char) {
  const classes = data(char).classes ?? []
  return classes
    .filter(c => c.name)
    .map(c => `${c.name}${c.subclass ? ` (${(typeof c.subclass === 'object' ? c.subclass.name : null) ?? c.subclass})` : ''} ${c.level}`)
    .join(' / ')
}

/**
 * The background Ability Score Increase this character gets in `key` — VAULT-165.
 *
 * 2024 backgrounds allocate their increase one of two ways, and `mode` says
 * which: `'two_one'` puts +2 on `primary` and +1 on `secondary`; `'three_ones'`
 * puts +1 on each of `first`, `second` and `third`.
 *
 * **An absent `mode` means `'two_one'`.** Every character saved before this
 * function existed carries a bare `{ primary, secondary }`, and reading those
 * unchanged is what let the two modes ship without migrating the `character`
 * table. Do not "normalise" old rows to add the field — nothing needs it.
 *
 * The three abilities are stored on the character rather than looked up from
 * the background, so this stays a pure function of the character. Reaching for
 * a `content_background` row here would give the sheet's ability scores a
 * catalog dependency they have never had.
 *
 * @param {BackgroundBonuses | null | undefined} bonuses
 * @param {string | null | undefined} key
 * @returns {number}
 */
export function backgroundAbilityBonus(bonuses, key) {
  if (!bonuses || !key) return 0
  if (bonuses.mode === 'three_ones') {
    return (bonuses.first === key ? 1 : 0)
      + (bonuses.second === key ? 1 : 0)
      + (bonuses.third === key ? 1 : 0)
  }
  return (bonuses.primary === key ? 2 : 0) + (bonuses.secondary === key ? 1 : 0)
}

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {{ key: string, label: string, score: number, mod: number }[]}
 */
export function vaultAbilityScores(char, effects = []) {
  const base = data(char).abilityScores ?? {}
  const bonuses = data(char).backgroundBonuses ?? {}
  const featureChoices = data(char).featureChoices ?? {}

  // Every increase is kept apart, with its own cap, rather than summed: an
  // increase may not take a score past its maximum (VAULT-262, `withIncreases`).
  /** @type {Record<string, import('../abilityIncreases.js').Increase[]>} */
  const increases = Object.fromEntries(VAULT_ABILITY_KEYS.map(k => [k, []]))
  for (const choice of Object.values(featureChoices)) {
    if (choice?.type === 'score') {
      if (choice.first)  increases[choice.first]?.push({ amount: 1 })
      if (choice.second) increases[choice.second]?.push({ amount: 1 })
    }
  }
  for (const e of effectsOfType(effects, 'ability_score_bonus')) {
    // The amount is taken as the number it is authored as, as it always was.
    if (e.ability) increases[e.ability]?.push({ amount: /** @type {number} */ (e.amount ?? 0), max: e.max })
  }

  // VAULT-258. A floor, applied after every bonus: the Headband of Intellect
  // "has no effect on you if your Intelligence is 19 or higher without it". The
  // highest of several wins, as the DDB reader takes the largest `set`.
  /** @type {Record<string, number>} */
  const floor = {}
  for (const e of effectsOfType(effects, 'ability_score_set')) {
    const score = Number(e.score)
    if (e.ability && Number.isInteger(score)) floor[e.ability] = Math.max(floor[e.ability] ?? 0, score)
  }

  // MYDND-216. The player's "Override score", as D&D Beyond's: it replaces the
  // total outright, every bonus and floor included. A whole number from 1 to
  // 30, or it is not one (the fence refuses anything else on the way in).
  const overrides = data(char).ability_overrides ?? {}

  return VAULT_ABILITY_KEYS.map(key => {
    const own = withIncreases(base[key] ?? 8, [
      { amount: backgroundAbilityBonus(bonuses, key) },
      ...increases[key],
    ])
    const set = overrides[key]
    const override = typeof set === 'number' && Number.isInteger(set) && set >= 1 && set <= 30 ? set : null
    const score = override ?? Math.max(own, floor[key] ?? 0)
    return { key, label: VAULT_ABILITY_LABELS[key], score, mod: abilityMod(score) }
  })
}

/**
 * @param {readonly { level?: number | null, hit_die?: number | null }[] | null | undefined} classes
 * @param {number} conMod
 * @param {number} [bonusPerLevel]
 * @returns {number | null}
 */
export function calcVaultMaxHp(classes, conMod, bonusPerLevel = 0) {
  if (!classes?.length) return null
  if (!classes.every(c => c.hit_die != null)) return null
  let total = 0
  let firstLevel = true
  for (const cls of classes) {
    // Every class has a hit die: the `every` above returned null otherwise.
    const hitDie = /** @type {number} */ (cls.hit_die)
    for (let i = 0; i < (cls.level ?? 0); i++) {
      // At least 1 a level, whatever Constitution takes off (MYDND-466); a
      // bonus such as Tough's is on top of that, not inside the minimum.
      total += Math.max(1, (firstLevel ? hitDie : Math.floor(hitDie / 2) + 1) + conMod) + bonusPerLevel
      firstLevel = false
    }
  }
  return total
}

/** The highest maximum `hp_max_override` may set (MYDND-389). */
export const HP_MAX_OVERRIDE_MAX = 999

/**
 * A Vault character's hand-set maximum hit points (MYDND-389), or null when it
 * has none or the value is not a whole number from 1 to `HP_MAX_OVERRIDE_MAX`.
 * The fence's check refuses a malformed one; this reader ignores it.
 *
 * @param {unknown} raw the json's `hp_max_override`
 * @returns {number | null}
 */
export function hpMaxOverrideOf(raw) {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= HP_MAX_OVERRIDE_MAX ? raw : null
}

/**
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {{ current: number, max: number }}
 */
export function vaultHp(char, effects = []) {
  // A maximum the player set by hand (MYDND-389): rolled hit points, or a GM's
  // ruling. Like D&D Beyond's `overrideHitPoints` it is the whole maximum, so
  // nothing is added to it: not Constitution, not Tough, not an `hp_bonus`.
  const override = hpMaxOverrideOf(data(char).hp_max_override)
  if (override !== null) return { current: data(char).hp?.current ?? 0, max: override }

  const classes = data(char).classes ?? []
  const conMod = vaultAbilityScores(char, effects).find(a => a.key === 'con')?.mod ?? 0

  // The baked effects, plus a name-matched fallback applied **per source** —
  // VAULT-119.
  //
  // This used to be all-or-nothing: read the effects when there were any, and
  // name-match otherwise. So the first baked effect from *any* source closed the
  // fallback and dropped the bonus — a character did not need a new effect for
  // Tough or for Dwarven Toughness, they needed any effect at all. One click of
  // ↻ Re-sync Effects, the button you press *because* a sheet looks wrong, cost
  // Alfred Muscles 40 hit points (203 → 163) before Tough was authored.
  //
  // Adding per source instead means the two branches cannot disagree: a source
  // that has authored its effect is counted once, from the effect, and one that
  // has not is still counted from its name. The fallback is scaffolding for the
  // rows the catalog has not caught up with, not a second opinion on the ones
  // it has.
  const baked = effectsOfType(effects, 'hp_bonus_per_level')
  const bakedSourceIds = new Set(baked.map(e => e.sourceFeatureId).filter(Boolean))
  // Summed as authored numbers, not through the amount grammar, as it always was.
  let bonusPerLevel = baked.reduce((sum, e) => sum + /** @type {number} */ (e.amount ?? 0), 0)

  const allFeats = [
    ...(data(char).feats ?? []),
    ...(data(char).originFeat ? [data(char).originFeat] : []),
  ]
  if (allFeats.some(f => f?.name === 'Tough' && !bakedSourceIds.has(f.id))) bonusPerLevel += 2

  // An exact name, not a substring. Of the two dwarf rows in `content_race`
  // only the PHB `Dwarf` has Dwarven Toughness — `Dune Dwarf` trades it away for
  // Desert Resilience — so `includes('dwarf')` was granting a bonus that species
  // never had.
  const race = data(char).race
  if (race?.name === 'Dwarf' && !bakedSourceIds.has(race.id)) bonusPerLevel += 1

  // `hp_bonus` is a flat addition to the maximum, where `hp_bonus_per_level`
  // multiplies by level — two different mechanics that read almost the same.
  // Tough is per-level; a one-off "+5 hit points" is this.
  const scores = vaultAbilityScores(char, effects)
  const flatBonus = sumAmounts(effects, 'hp_bonus', amountContext(char, modMap(scores)))

  const derivedMax = calcVaultMaxHp(classes, conMod, bonusPerLevel)
  const max = (derivedMax ?? (data(char).hp?.max ?? 0)) + flatBonus
  return { current: data(char).hp?.current ?? 0, max }
}

/**
 * @param {number | null | undefined} hitDie
 * @param {number | null | undefined} level
 * @param {number} conMod
 * @returns {number | null}
 */
export function calcMaxHp(hitDie, level, conMod) {
  if (!hitDie || !level) return null
  return Math.max(1, hitDie + conMod) + (level - 1) * Math.max(1, Math.floor(hitDie / 2) + 1 + conMod)
}

/**
 * @param {Readonly<Record<string, number>>} scores
 * @returns {number}
 */
export function pointsSpent(scores) {
  return VAULT_ABILITY_KEYS.reduce((sum, k) => sum + (POINT_COST[scores[k]] ?? 0), 0)
}
