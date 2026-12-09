// Condition menu toggle & single-target save cast helper for CastButton (MYDND-323).

import { Notice } from 'obsidian'

import type { RollContext, useRoll } from '../../dice/host'
import type { MenuEntry } from '../../platform/host'
import { conditionDisplay, type SpellConditionSpec } from '../model/condition'
import { areaCastSummary, resolveAreaCast } from '../model/save'
import type { ReadyAim } from '../obsidian/bridge'
import type { CastOption } from './CastButton'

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
  trigger: 'hit' | 'save'
  applying: boolean
  chosen: string | null
  onChange: (next: { applying: boolean; chosen: string | null }) => void
}): MenuEntry | null {
  if (conditions.length === 0) return null
  const when = trigger === 'hit' ? 'on a hit' : 'on a failed save'

  if (choices && choices.length > 1) {
    const current = chosen ?? choices[0]
    return {
      label: `Condition ${when}`,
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
    label: `Apply ${labelNames} ${when}`,
    detail: applying ? 'on' : 'off',
    keepOpen: true,
    onSelect: () => onChange({ applying: !applying, chosen }),
  }
}

/**
 * Resolves a single-target saving throw spell (e.g. Charm Person, Hold Person,
 * Blindness/Deafness, Sapping Sting): plays the spell effect if any, rolls
 * damage once (if any), rolls the target's save against `saveDc`, applies
 * damage (half on save where stated) and condition(s) on failure, and notifies.
 */
export async function executeSingleTargetSaveCast({
  name,
  option,
  aim,
  targetId,
  spec,
  activeConditions,
  saveDc,
  character,
  roll,
  play,
}: {
  name: string
  option: CastOption
  aim: ReadyAim
  targetId: string
  spec: SpellConditionSpec
  activeConditions: readonly string[]
  saveDc: number | null
  character?: RollContext | null
  roll: ReturnType<typeof useRoll>
  play: (aim: ReadyAim, targetId: string) => Promise<void> | null
}): Promise<void> {
  const label = aim.targets.find(t => t.id === targetId)?.label ?? 'the target'
  const landed = play(aim, targetId)
  const saveMod = spec.save ? await aim.saveModOf(targetId, spec.save) : null
  const damage =
    option.roll?.kind === 'damage' ? { formula: option.roll.formula, type: option.roll.damageType ?? null } : null

  const result = await resolveAreaCast({
    spell: name,
    area: { save: spec.save, halfOnSave: spec.halfOnSave },
    dc: saveDc,
    damage,
    targets: [{ id: targetId, label, saveMod }],
    rollDamage: (formula, rollLabel, type) => roll(formula, rollLabel, character, undefined, 'damage', type),
    rollSave: (target, ability, dc) =>
      roll(target.saveMod ?? 0, `${target.label} ${ability} save (DC ${dc})`, { name: target.label }, undefined, 'save', null),
    hurt: async (id, amount, type) => {
      await landed
      return aim.hurt(id, amount, type)
    },
    conditions: activeConditions,
    inflict: async (id, conds) => {
      await landed
      return aim.inflict(id, conds)
    },
  })

  await landed
  new Notice(areaCastSummary(name, result))
}
