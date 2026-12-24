// Which d20 rolls are advantaged or disadvantaged right now, and by what, plus
// Exhaustion's penalty: the resolver the sheet's roll chips ask per target.

import { fmtMod } from '@vault/derive/dnd5e.js'
import { effectApplies } from '@vault/derive/effects.js'
import { reachesClass } from '@vault/derive/spellcasting.js'

/**
 * Which rolls on the sheet are advantaged or disadvantaged right now, and by
 * what (MYDND-45).
 *
 * The web sheet draws an arrow on a row whose roll an *effect* changes —
 * `ability_check_advantage` and its kin — and pre-selects the mode in its roll
 * menu. This does the same off the plugin's resolved effects, and adds the one
 * thing the web sheet never did: the **conditions** a character is declared to
 * be under. A Poisoned rogue's Stealth is at disadvantage whether or not anyone
 * remembered, and the sheet is the place to remember.
 *
 * ## Only the unconditional part of a condition
 *
 * The 2024 rules' conditions, as they touch a d20 roll the *character* makes:
 *
 * | Condition     | Their rolls |
 * | ------------- | ----------- |
 * | Blinded       | disadvantage on attacks |
 * | Frightened    | disadvantage on checks and attacks (while the source is in sight) |
 * | Incapacitated | disadvantage on Initiative |
 * | Invisible     | advantage on attacks and on Initiative |
 * | Paralyzed     | disadvantage on Initiative (it includes Incapacitated) |
 * | Petrified     | disadvantage on Initiative (it includes Incapacitated) |
 * | Poisoned      | disadvantage on checks and attacks |
 * | Prone         | disadvantage on attacks |
 * | Restrained    | disadvantage on attacks and on Dexterity saves |
 * | Stunned       | disadvantage on Initiative (it includes Incapacitated) |
 * | Unconscious   | disadvantage on Initiative (it includes Incapacitated) |
 *
 * The four that include Incapacitated carry its Initiative rule themselves
 * (MYDND-393), so the marker names the condition the character is actually
 * under. One also marked Incapacitated is named twice and is still one
 * disadvantage. Incapacitated also ends Concentration: that is a write, not a
 * roll, and `toggleCondition` makes it.
 *
 * What is left out is left out on purpose: Grappled is disadvantage only
 * against *other* targets; Exhaustion is a −2 per level, not a mode — it is
 * `penalty`, below; Paralyzed, Petrified, Stunned and Unconscious also make
 * Strength and Dexterity saves *fail*, which is not a roll at all. "Declare,
 * don't simulate" — on the sheet those are the table's to apply, and a marker
 * claiming them would be wrong half the time. A save one of our casts makes a
 * token roll does fail (`spellEffects/model/targetSave.ts`, MYDND-403). Frightened is kept: "while the source is in
 * sight" is nearly always true in the fight where it was applied, and the
 * marker names its source.
 *
 * ## Advantage and disadvantage cancel
 *
 * The book's rule: with at least one of each, the roll is neither. So a
 * Poisoned, Invisible character's attack is plain, and the marker says so
 * rather than picking a winner.
 *
 * ## Exhaustion is a penalty, not a mode (MYDND-310)
 *
 * The 2024 rule: "When you make a D20 Test, the roll is reduced by 2 times
 * your Exhaustion level." Every target here is a d20 Test — checks (initiative
 * and skills included), saves (the concentration save included), attacks
 * (spell attacks included) — so every one carries `penalty`, and none of the
 * DCs or passive scores do, because none is a roll. It is applied at roll time
 * on the chip, not baked into the sheet's numbers, so the stored sheet never
 * changes and clearing the level clears it at once.
 */

/**
 * Initiative is a Dexterity check (2024), so it is `{ kind: 'check', ability:
 * 'DEX', initiative: true }`: whatever reaches a Dex check reaches it, and
 * `initiative_advantage` (Feral Instinct, Remarkable Athlete — MYDND-265)
 * reaches it and nothing else.
 *
 * A save made to keep concentrating carries `concentration: true` (MYDND-118):
 * it is a Constitution save, so everything that reaches a Con save reaches it,
 * and War Caster's advantage reaches it and nothing else.
 *
 * A skill check carries its skill's slug (MYDND-278): an effect naming a
 * `skill` (armour's Stealth disadvantage, Boots of Elvenkind) reaches that
 * skill's check and no other, where one without reaches every check of its
 * ability.
 */
export type RollTarget =
  /**
   * `advantage` and `disadvantage` name what this one roll carries itself
   * (MYDND-404): being surprised, or a stat block's own Advantage on Initiative.
   */
  | {
      kind: 'check'
      ability: string
      initiative?: boolean
      skill?: string
      /** It adds a skill or tool proficiency, which Reliable Talent asks (MYDND-405). */
      proficient?: boolean
      advantage?: readonly string[]
      disadvantage?: readonly string[]
    }
  /**
   * `ability: null` is the death saving throw (MYDND-396), tied to no ability:
   * what reaches every save reaches it, and what names one ability does not.
   */
  | { kind: 'save'; ability: string | null; concentration?: boolean }
  /**
   * `disadvantage` names what a single line imposes on itself (MYDND-278):
   * unproficient armour reaches a Strength or Dexterity weapon's swing and not
   * a spell attack, so `weaponActions.js` answers it per line.
   *
   * `spell` says it is a spell attack, and which class's spell it is (MYDND-438):
   * `spell_attack_advantage` reaches those and no weapon. A null class is a spell
   * no class cast, a feat's or an item's, which an effect naming one passes by.
   */
  | { kind: 'attack'; disadvantage?: readonly string[]; spell?: { class: string | null } }

export type RollMode = 'advantage' | 'disadvantage'

export interface RollModeInfo {
  /** The roll's mode, or `null` when nothing changes it or both cancel. */
  mode: RollMode | null
  /** What grants advantage, by name. */
  advantage: string[]
  /** What imposes disadvantage, by name. */
  disadvantage: string[]
  /** A flat change to the roll, 0 or negative: −2 per Exhaustion level (MYDND-310). */
  penalty: number
  /** What the penalty comes from, `Exhaustion 2`, or null with none. */
  penaltySource: string | null
}

type Rule = { mode: RollMode; applies(target: RollTarget): boolean }

const ATTACKS = (t: RollTarget): boolean => t.kind === 'attack'
const CHECKS = (t: RollTarget): boolean => t.kind === 'check'
const INITIATIVE = (t: RollTarget): boolean => t.kind === 'check' && !!t.initiative
/** Incapacitated's one roll (2024), and so that of the four that include it. */
const INCAPACITATED: Rule[] = [{ mode: 'disadvantage', applies: INITIATIVE }]

/** Keyed by the lowercased condition name, the way `vault-vitals` stores it. */
const CONDITION_RULES: Record<string, Rule[]> = {
  blinded: [{ mode: 'disadvantage', applies: ATTACKS }],
  frightened: [
    { mode: 'disadvantage', applies: ATTACKS },
    { mode: 'disadvantage', applies: CHECKS },
  ],
  incapacitated: INCAPACITATED,
  invisible: [
    { mode: 'advantage', applies: ATTACKS },
    { mode: 'advantage', applies: INITIATIVE },
  ],
  paralyzed: INCAPACITATED,
  petrified: INCAPACITATED,
  poisoned: [
    { mode: 'disadvantage', applies: ATTACKS },
    { mode: 'disadvantage', applies: CHECKS },
  ],
  prone: [{ mode: 'disadvantage', applies: ATTACKS }],
  restrained: [
    { mode: 'disadvantage', applies: ATTACKS },
    { mode: 'disadvantage', applies: t => t.kind === 'save' && t.ability === 'DEX' },
  ],
  stunned: INCAPACITATED,
  unconscious: INCAPACITATED,
}

/** The conditions that change a roll, for a caller that wants to say which do. */
export const CONDITIONS_THAT_CHANGE_ROLLS = Object.keys(CONDITION_RULES)

/** `str` / `Strength` / `STR` → `STR`; anything else → null. */
function abilityCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim().slice(0, 3).toUpperCase()
  return ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'].includes(v) ? v : null
}

/**
 * The `trigger` an effect carries when it holds only on a save to keep
 * concentrating. The exporter writes War Caster's Concentration benefit with
 * exactly this phrase (`localFeatEffects.ts` in `C:\DnD\5etools\dnd-rules-engine`,
 * MYDND-118); matched whole, never as a substring of some other prose.
 */
export const CONCENTRATION_TRIGGER = 'to maintain concentration'

/**
 * The effect types that set a mode, and the targets each reaches.
 *
 * An effect *narrowed* to part of a target is left out: a save advantage
 * `against being Frightened` is not advantage on Wisdom saves in general, and an
 * attack advantage limited to one weapon is not advantage on every attack.
 *
 * So is a **passive** effect with a `trigger`: the trigger is prose the sheet
 * cannot check (Ruling 8), and War Caster's "to maintain Concentration" is not
 * advantage on every Con save. An *activated* one is different — switching it on
 * is the player declaring the trigger holds, which is how Actor works. The one
 * trigger the sheet can see is concentration, because the concentration save
 * is its own roll (`PlayStrip`).
 */
function effectRule(effect: Record<string, unknown>): Rule | null {
  const ability = abilityCode(effect.ability)
  const trigger = typeof effect.trigger === 'string' ? effect.trigger.trim().toLowerCase() : ''
  const declared = !trigger || effect.activation === 'activated'
  const skill = typeof effect.skill === 'string' && effect.skill.trim() ? skillSlug(effect.skill) : null
  const forAbility = (kind: 'check' | 'save') => (t: RollTarget) =>
    t.kind === kind &&
    (ability === null || t.ability === ability) &&
    (kind !== 'check' || skill === null || (t.kind === 'check' && !!t.skill && skillSlug(t.skill) === skill))

  if (!declared) {
    if (trigger !== CONCENTRATION_TRIGGER) return null
    const onConcentration = (t: RollTarget) => t.kind === 'save' && !!t.concentration && forAbility('save')(t)
    switch (effect.type) {
      case 'saving_throw_advantage':
        return { mode: 'advantage', applies: onConcentration }
      case 'saving_throw_disadvantage':
        return { mode: 'disadvantage', applies: onConcentration }
      default:
        return null
    }
  }

  switch (effect.type) {
    case 'ability_check_advantage':
      return { mode: 'advantage', applies: forAbility('check') }
    case 'ability_check_disadvantage':
      return { mode: 'disadvantage', applies: forAbility('check') }
    case 'initiative_advantage':
      return { mode: 'advantage', applies: INITIATIVE }
    case 'saving_throw_advantage':
      return effect.condition ? null : { mode: 'advantage', applies: forAbility('save') }
    case 'saving_throw_disadvantage':
      return effect.condition ? null : { mode: 'disadvantage', applies: forAbility('save') }
    case 'attack_roll_advantage':
      return effect.weapon ? null : { mode: 'advantage', applies: ATTACKS }
    case 'attack_roll_disadvantage':
      return effect.weapon ? null : { mode: 'disadvantage', applies: ATTACKS }
    case 'spell_attack_advantage':
      return { mode: 'advantage', applies: t => t.kind === 'attack' && !!t.spell && reachesClass(effect, t.spell.class) }
    default:
      return null
  }
}

/**
 * `Sleight of Hand` / `sleight_of_hand` → `sleight-of-hand`: a target carries
 * the skill's name and an effect its key, and the two must meet (MYDND-438).
 */
export function skillSlug(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_]+/g, '-')
}

/** Title-case a stored condition for display: `poisoned` → `Poisoned`. */
export function conditionLabel(name: string): string {
  const s = name.trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Build the resolver once per render of the sheet; ask it per roll.
 *
 * `effects` are the character's resolved effects (catalog and declared);
 * `activeKeys` the switched-on ones, which `effectApplies` gates an activated
 * effect on — Rage's advantage is not advantage until Rage is on.
 */
export function rollModes(
  effects: readonly Record<string, unknown>[],
  activeKeys: readonly string[],
  conditions: readonly string[],
  exhaustion = 0,
): (target: RollTarget) => RollModeInfo {
  const active = new Set(activeKeys)
  // Clamped here rather than trusted: a hand-edited `exhaustion: 40` is 6.
  const level = Number.isFinite(exhaustion) ? Math.max(0, Math.min(6, Math.floor(exhaustion))) : 0
  const penalty = level > 0 ? -2 * level : 0
  const penaltySource = level > 0 ? `Exhaustion ${level}` : null
  const sourced: { rule: Rule; source: string }[] = []

  for (const effect of effects) {
    const rule = effectRule(effect)
    if (!rule || !effectApplies(effect, active)) continue
    const source = typeof effect.source === 'string' && effect.source ? effect.source : 'A feature'
    sourced.push({ rule, source })
  }
  for (const raw of conditions) {
    const key = raw.trim().toLowerCase()
    for (const rule of CONDITION_RULES[key] ?? []) sourced.push({ rule, source: conditionLabel(key) })
  }

  return target => {
    const advantage: string[] = []
    const disadvantage: string[] = []
    for (const { rule, source } of sourced) {
      if (!rule.applies(target)) continue
      const list = rule.mode === 'advantage' ? advantage : disadvantage
      if (!list.includes(source)) list.push(source)
    }
    if (target.kind === 'check') {
      for (const source of target.advantage ?? []) if (!advantage.includes(source)) advantage.push(source)
    }
    if (target.kind !== 'save') {
      for (const source of target.disadvantage ?? []) if (!disadvantage.includes(source)) disadvantage.push(source)
    }
    const mode =
      advantage.length > 0 && disadvantage.length === 0
        ? 'advantage'
        : disadvantage.length > 0 && advantage.length === 0
          ? 'disadvantage'
          : null
    return { mode, advantage, disadvantage, penalty, penaltySource }
  }
}

/**
 * What to hand `useRoll` for a modifier rolled in a mode with no chip to click:
 * the penalty on the modifier, and the mode as the key a player would hold.
 */
export function rollWithMode(
  modifier: number,
  info: RollModeInfo,
): { expr: string; modifiers: { shiftKey: boolean; altKey: boolean } } {
  return {
    expr: fmtMod(modifier + info.penalty),
    modifiers: { shiftKey: info.mode === 'advantage', altKey: info.mode === 'disadvantage' },
  }
}

/** The sentence a marker carries, so the arrow says where it came from. */
export function describeRollMode(info: RollModeInfo, what: string): string | null {
  const parts: string[] = []
  if (info.mode === 'advantage') parts.push(`Advantage on ${what} — ${info.advantage.join(', ')}`)
  else if (info.mode === 'disadvantage') parts.push(`Disadvantage on ${what} — ${info.disadvantage.join(', ')}`)
  else if (info.advantage.length > 0 && info.disadvantage.length > 0) {
    parts.push(`Advantage and disadvantage cancel on ${what} — ${[...info.advantage, ...info.disadvantage].join(', ')}`)
  }
  if (info.penalty !== 0 && info.penaltySource) parts.push(`${info.penalty} to ${what} — ${info.penaltySource}`)
  return parts.length > 0 ? parts.join('. ') : null
}

/**
 * A shown modifier with the penalty applied: `+7` and −4 → `+3`, `+1` and −4 →
 * `-3`. Null when the value is not a bare modifier, so a chip that shows
 * something else is never rewritten into nonsense.
 */
export function applyPenalty(value: string, penalty: number): string | null {
  if (penalty === 0) return value
  const m = /^\s*([+\-\u2212]?)\s*(\d+)\s*$/.exec(value)
  if (!m) return null
  const n = (m[1] === '-' || m[1] === '\u2212' ? -1 : 1) * Number(m[2]) + penalty
  return n >= 0 ? `+${n}` : String(n)
}
