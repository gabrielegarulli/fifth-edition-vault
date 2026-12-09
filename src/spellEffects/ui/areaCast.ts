// Area spell menu & resolution helper for `CastButton.tsx` (MYDND-322).

import { Notice } from 'obsidian'

import type { RollContext, useRoll } from '../../dice/host'
import { boltShownMs } from '../model/beam'
import { describeArea, type SpellArea } from '../model/area'
import { areaCastSummary, resolveAreaCast, type SaveTarget } from '../model/save'
import type { AreaPlacementResult, ReadyAreaAim } from '../obsidian/areaBridge'
import type { CastOption } from './CastButton'
import { activeConditionsOf } from './conditionCast'

/** An area spell waiting on map placement. Nothing has been paid while one exists. */
export interface AreaAiming {
  option: CastOption
  area: SpellArea
  aim: ReadyAreaAim
  /** Keep the template on Atlas after the cast settles (default on for non-instantaneous spells). */
  keep: boolean
  /** Push creatures that fail their save (Thunderwave). */
  pushing: boolean
  /** Apply the spell's condition(s) on a failed save (MYDND-323). */
  applyingCondition: boolean
  /** Selected option for choice-condition spells, or null. */
  chosenCondition: string | null
}

/**
 * Runs a confirmed area placement: pays cost, rolls damage once, rolls saves
 * sequentially for every token in the area, applies damage through defences,
 * pushes failed saves where enabled, cleans up the temporary template, and
 * notifies the GM with the summary.
 */
export async function executeAreaCast({
  name,
  current,
  placement,
  saveDc,
  character,
  roll,
}: {
  name: string
  current: AreaAiming
  placement: AreaPlacementResult
  saveDc: number | null
  character?: RollContext | null
  roll: ReturnType<typeof useRoll>
}): Promise<void> {
  const { option, area, aim, keep, pushing, applyingCondition, chosenCondition } = current
  const minShown = keep ? Promise.resolve() : new Promise<void>(resolve => window.setTimeout(resolve, boltShownMs()))
  const activeConditions = activeConditionsOf(area.conditions, area.conditionChoices, applyingCondition, chosenCondition)
  // Once only: a kept template's clear is a no-op (its write was tracked, so it
  // stays), and an instantaneous one is cleared before the saves.
  let cleared = false
  const clear = (): void => {
    if (cleared) return
    cleared = true
    placement.clear()
  }

  try {
    // The clip plays out and is gone before a save is rolled (MYDND-325), and
    // so is an instantaneous template, once shown (MYDND-326): both are
    // untracked writes, and the next tracked one (a hit point) snapshots the
    // store with them in it, so an undo would bring them back for good. Targets
    // come from the placed geometry, not the measure, so clearing first is safe.
    await Promise.all([aim.playClip(placement.placed), minShown])
    if (!keep) clear()
    const found = aim.targetsAt(placement.placed)
    const targets: SaveTarget[] = await Promise.all(
      found.map(async t => ({
        id: t.id,
        label: t.label,
        saveMod: area.save ? await aim.saveModOf(t.id, area.save) : null,
      })),
    )

    const damage =
      option.roll?.kind === 'damage'
        ? { formula: option.roll.formula, type: option.roll.damageType ?? null }
        : null
    const pushFeet = pushing ? area.pushFeet : null

    const result = await resolveAreaCast({
      spell: name,
      area,
      dc: saveDc,
      damage,
      targets,
      rollDamage: (formula, label, type) => roll(formula, label, character, undefined, 'damage', type),
      rollSave: (target, ability, dc) =>
        roll(target.saveMod ?? 0, `${target.label} ${ability} save (DC ${dc})`, { name: target.label }, undefined, 'save', null),
      hurt: (id, amount, type) => aim.hurt(id, amount, type),
      push: pushFeet !== null ? id => aim.push(id, pushFeet, area.pushIgnoresSize) : undefined,
      conditions: activeConditions,
      inflict: activeConditions.length > 0 ? (id, conds) => aim.inflict(id, conds) : undefined,
    })

    new Notice(areaCastSummary(name, result))
  } catch (error) {
    clear()
    throw error
  }
}

export function placementPrompt(name: string, area: SpellArea): string {
  const shape = describeArea(area)
  return area.origin === 'caster'
    ? `${name} (${shape}): aim on the map and click to cast. Esc to cancel.`
    : `${name} (${shape}): click on the map to place. Esc to cancel.`
}
