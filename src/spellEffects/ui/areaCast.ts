// Area spell menu & resolution helper for `CastButton.tsx` (MYDND-322).

import { Notice } from 'obsidian'

import { rollText } from '../../characterModel'
import type { RollContext, useRoll } from '../../dice/host'
import { boltShownMs } from '../model/beam'
import { describeArea, type SpellArea } from '../model/area'
import { laterLine } from '../model/areaTiming'
import { chosenCover, saveBehindCover, type CoverChoice } from '../model/cover'
import { resolveRayCast } from '../model/rays'
import { areaCastSummary, resolveAreaCast, type SaveTarget } from '../model/save'
import type { AreaPlacementResult, ReadyAreaAim } from '../obsidian/areaBridge'
import type { CastOption } from './CastButton'
import { activeConditionsOf } from './conditionCast'
import { rollTargetSave } from './rollTargetSave'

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
  /** Whether an area that starts at the caster takes them in as well (MYDND-409). */
  includeCaster: boolean
  /** The cover its Dexterity saves are made with (MYDND-409). */
  cover: CoverChoice
}

/**
 * Runs a confirmed area placement: pays cost, rolls damage once, rolls saves
 * sequentially for every token in the area, applies damage through defences,
 * pushes failed saves where enabled, cleans up the temporary template, and
 * notifies the GM with the summary.
 *
 * A save that comes on a creature's turn is not asked here (`area.later`,
 * MYDND-418): the area is placed, a condition it simply gives lands, and the
 * summary says what is still to come. An area may also ask its save now and
 * deal its damage later (`area.damageLater`, MYDND-447): no dice are rolled.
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
  const { option, area, aim, keep, pushing, applyingCondition, chosenCondition, includeCaster, cover } = current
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
    const rolls = option.roll?.kind === 'damage' ? option.roll : null
    const owed = area.later ? laterLine(area.later, saveDc, rolls ? rollText(rolls) : null) : null
    const waits = area.damageLater && rolls ? `Its ${rollText(rolls)} damage comes when the note says, not with this save.` : null
    if (owed && activeConditions.length === 0) {
      new Notice(`${name}: nothing lands yet. ${owed}`)
      return
    }

    const found = aim.targetsAt(placement.placed, includeCaster)
    const targets: SaveTarget[] = await Promise.all(
      found.map(async t => ({
        id: t.id,
        label: t.label,
        ...(area.save
          ? saveBehindCover(await aim.saveOf(t.id, area.save, true), area.save, chosenCover(cover, aim.coverOf(placement.placed, t.id)))
          : { saveMod: null }),
      })),
    )

    const damage = rolls && !area.later && !area.damageLater ? { formula: rolls.formula, type: rolls.damageType, ...(rolls.extra ? { extra: rolls.extra } : {}) } : null
    const pushFeet = pushing ? area.pushFeet : null

    const shared: Pick<Parameters<typeof resolveAreaCast>[0], 'spell' | 'dc' | 'damage' | 'targets' | 'rollDamage' | 'rollSave' | 'hurt' | 'inflict'> = {
      spell: name,
      dc: saveDc,
      damage,
      targets,
      rollDamage: (formula, label, type) => roll(formula, label, character, undefined, 'damage', type),
      rollSave: (target, ability, dc) => rollTargetSave(roll, target, ability, dc),
      hurt: (id, strikes) => aim.hurt(id, strikes),
      inflict: activeConditions.length > 0 ? (id, conds) => aim.inflict(id, conds) : undefined,
    }
    if (area.rays && area.save) {
      const struck = await resolveRayCast({
        ...shared,
        save: area.save,
        halfOnSave: area.halfOnSave,
        rays: area.rays,
        // Which ray is chance and no part of the spell's damage, so no feat or effect reaches the die.
        rollRay: (target, formula) => roll(formula, `${target.label} ray`, { name: target.label }, undefined, null, null),
        conditions: activeConditions,
      })
      new Notice(areaCastSummary(name, struck))
      return
    }

    const result = await resolveAreaCast({
      ...shared,
      area,
      push: pushFeet !== null ? id => aim.push(id, pushFeet, area.pushIgnoresSize) : undefined,
      // With no save in the note, its condition hangs on a hit this cast does not roll, unless being in the area is enough.
      conditions: area.save || area.unsaved ? activeConditions : [],
    })

    new Notice([areaCastSummary(name, result), owed, waits].filter(Boolean).join(' '))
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
