// Condition menu toggle and the save cast at chosen targets, for CastButton (MYDND-323).

import { Notice } from 'obsidian'

import { rollText } from '../../characterModel'
import type { RollContext, useRoll } from '../../dice/host'
import type { MenuEntry } from '../../platform/host'
import { criticalFormula } from '../model/attack'
import { compact } from '../model/beam'
import { conditionDisplay, woundedFormula, type ConditionTrigger, type SpellConditionSpec } from '../model/condition'
import { chosenCover, saveBehindCover, type CoverChoice } from '../model/cover'
import type { SpellPull } from '../model/push'
import { areaCastSummary, resolveAreaCast, type SaveTarget } from '../model/save'
import { creatureTypeAmong, withMoreDice } from '../model/smite'
import { leapsFromFirst } from '../model/targets'
import type { ReadyAim } from '../obsidian/bridge'
import type { CastOption } from './CastButton'
import { rollTargetSave } from './rollTargetSave'

/** Returns the active lowercase condition list for a cast's current toggle state. */
export function activeConditionsOf(
  conditions: readonly string[],
  choices: readonly string[] | undefined,
  applying: boolean,
  chosen: string | null,
): string[] {
  if (!applying || conditions.length === 0) return []
  if (choices && choices.length > 1) return [chosen ?? choices[0]]
  return [...conditions]
}

/**
 * Builds the condition toggle entry for CastButton's target or area menu.
 * - Fixed condition(s): toggles `on` / `off`.
 * - Choice spell (`Blinded or Deafened`): cycles through each option, then `off`.
 */
export function conditionMenuEntry({
  conditions,
  choices,
  trigger,
  applying,
  chosen,
  onChange,
}: {
  conditions: readonly string[]
  choices?: readonly string[]
  trigger: ConditionTrigger
  applying: boolean
  chosen: string | null
  onChange: (next: { applying: boolean; chosen: string | null }) => void
}): MenuEntry | null {
  if (conditions.length === 0) return null
  const when = { hit: ' on a hit', save: ' on a failed save', cast: '' }[trigger]

  if (choices && choices.length > 1) {
    const current = chosen ?? choices[0]
    return {
      label: `Condition${when}`,
      detail: applying ? conditionDisplay(current) : 'off',
      keepOpen: true,
      onSelect: () => {
        if (!applying) {
          onChange({ applying: true, chosen: choices[0] })
          return
        }
        const idx = choices.indexOf(current)
        if (idx >= 0 && idx + 1 < choices.length) {
          onChange({ applying: true, chosen: choices[idx + 1] })
        } else {
          onChange({ applying: false, chosen: choices[0] })
        }
      },
    }
  }

  const labelNames = conditions.map(conditionDisplay).join(' + ')
  return {
    label: `Apply ${labelNames}${when}`,
    detail: applying ? 'on' : 'off',
    keepOpen: true,
    onSelect: () => onChange({ applying: !applying, chosen }),
  }
}

/**
 * Resolves a saving throw spell cast at chosen targets (e.g. Charm Person, Hold Person,
 * Blindness/Deafness, Sapping Sting): plays the spell effect if any, rolls
 * damage once (if any), rolls the target's save against `saveDc`, applies
 * damage (half on save where stated) and condition(s) on failure, and notifies.
 * A target already hurt may take a bigger die (Toll the Dead), and a failure may
 * pull it in before the damage (Lightning Lure).
 *
 * The note says when the damage lands (`spec.damage`, MYDND-415): a smite's
 * whatever the save, Geas' not on the cast, so it is not rolled. A spell with no
 * save on the cast (Blinding Smite) lands its damage and condition outright.
 *
 * A smite may roll more dice against some creatures, and twice the dice where
 * the attack it adds to was critical; the summary says both (MYDND-417).
 *
 * A spell of several targets (MYDND-419) rolls its damage once and each one's
 * save. Where its bolts leap from the first target, the others' cover is judged
 * from there. What changes the dice for one target alone (a wounded target's
 * die, a smite's bane) belongs to spells that have only one, so the first is asked.
 */
export async function executeSaveCast({
  name,
  option,
  aim,
  targetIds,
  spec,
  activeConditions,
  saveDc,
  character,
  roll,
  play,
  pull = null,
  pushing = false,
  critical = false,
  cover = 'map',
}: {
  name: string
  option: CastOption
  aim: ReadyAim
  targetIds: readonly string[]
  spec: SpellConditionSpec
  activeConditions: readonly string[]
  saveDc: number | null
  character?: RollContext | null
  roll: ReturnType<typeof useRoll>
  play: (aim: ReadyAim, targetId: string) => Promise<void> | null
  /** What a failed save pulls, where the spell does. */
  pull?: SpellPull | null
  /** Whether a failed save pushes, where the spell does (`spec.push`). */
  pushing?: boolean
  /** Whether the attack a smite adds to was a critical hit. */
  critical?: boolean
  /** The cover a Dexterity save is made with (MYDND-409). */
  cover?: CoverChoice
}): Promise<void> {
  const [first] = targetIds
  const leaps = leapsFromFirst(spec.targets, targetIds)
  const drawn = targetIds.length > 1 ? aim.playAll(targetIds, leaps) : play(aim, first)
  const landed = Promise.resolve(drawn).catch(() => undefined)
  const { save: ability } = spec
  const targetsPromise = Promise.all(
    targetIds.map(async (id): Promise<SaveTarget> => {
      const label = aim.targets.find(t => t.id === id)?.label ?? 'the target'
      if (!ability) return { id, label, saveMod: null }
      const onMap = aim.coverOf(id, leaps && id !== first ? first : undefined)
      return { id, label, ...saveBehindCover(await aim.saveOf(id, ability, true), ability, chosenCover(cover, onMap)) }
    }),
  )
  // Let the spell effect finish before Atlas throws damage and save dice,
  // matching `executeAreaCast` so 3D dice never contend with the animation.
  const { against } = spec
  const banePromise = against
    ? aim.creatureTypesOf(first).then(written => creatureTypeAmong(written, against.types), () => null)
    : Promise.resolve(null)
  const [, targets, bane] = await Promise.all([landed, targetsPromise, banePromise])
  const die = spec.woundedDie !== undefined && aim.isWounded(first) ? spec.woundedDie : null
  const rolls = option.roll?.kind === 'damage' ? option.roll : null
  // Only a smite's dice belong to an attack, so only those can be critical.
  const doubled = critical && spec.damage === 'always'
  const more = against && bane !== null ? against.dice : null
  // The extra dice go in first: a critical hit doubles those too.
  const diceOf = (formula: string): string => {
    const sized = die === null ? formula : woundedFormula(formula, die)
    const all = more === null ? sized : withMoreDice(sized, more)
    return doubled ? criticalFormula(all) : all
  }
  const extra = rolls?.extra
  const damage =
    rolls && spec.damage !== 'later'
      ? {
          formula: diceOf(rolls.formula),
          type: rolls.damageType,
          ...(extra ? { extra: { formula: doubled ? criticalFormula(extra.formula) : extra.formula, type: extra.type } } : {}),
        }
      : null
  const reach = pull?.hurtsWithin
  const push = pushing ? spec.push : undefined

  const result = await resolveAreaCast({
    spell: name,
    area: {
      save: spec.save,
      halfOnSave: spec.halfOnSave,
      ...(spec.damage === 'always' ? { damage: spec.damage } : {}),
      ...(spec.saveUpTo !== undefined ? { saveUpTo: spec.saveUpTo } : {}),
    },
    dc: saveDc,
    damage,
    targets,
    rollDamage: (formula, rollLabel, type) => roll(formula, rollLabel, character, undefined, 'damage', type),
    rollSave: (target, ability, dc) => rollTargetSave(roll, target, ability, dc),
    hurt: (id, strikes) => aim.hurt(id, strikes),
    ...(pull ? { pull: (id: string) => aim.pull(id, pull.feet, pull.ignoresSize) } : {}),
    ...(push ? { push: (id: string) => aim.push(id, push.feet, push.ignoresSize) } : {}),
    ...(reach !== undefined ? { inReach: (id: string) => aim.within(id, reach) } : {}),
    conditions: activeConditions,
    inflict: (id, conds) => aim.inflict(id, conds),
  })

  const failed = result.outcomes.some(outcome => outcome.saved === false)
  // Said where it took hold, or dice promised in the menu would look forgotten.
  const owed = rolls && spec.damage === 'later' && failed
  const countered = compact(name) === 'counterspell' && failed
  const dice = [
    more !== null && bane !== null ? ` ${more} more: it is ${conditionDisplay(bane)}.` : '',
    doubled ? ' Critical hit: the dice are doubled.' : '',
  ].join('')
  new Notice(
    `${areaCastSummary(name, result)}${damage ? dice : ''}${owed ? ` Its ${rollText(rolls)} damage comes later.` : ''}${countered ? ' Its spell is lost, and the slot kept.' : ''}`,
  )
}
