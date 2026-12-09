// Aimed single-target and multi-beam spell execution helper for `CastButton.tsx`.

import { Notice } from 'obsidian'

import type { CastCost } from '../../characterModel'
import type { RollContext, useRoll } from '../../dice/host'
import { fireShots, volleyStaggerMs, volleySummary } from '../model/attack'
import { pushLine, type spellPull } from '../model/push'
import { spellAttackKind } from '../model/reaction'
import type { ReadyAim } from '../obsidian/bridge'
import type { Aiming, CastOption } from './castOptions'
import { activeConditionsOf, executeSingleTargetSaveCast } from './conditionCast'
import { makeReactionCheck, type useReactionHost } from './ReactionPrompt'

/**
 * Every target is chosen: pay once, then play it, resolve a single-target save,
 * or fire its multi-attack volley.
 */
export function executeAimedCast({
  name,
  aiming,
  picks,
  attack,
  attackMode,
  range,
  pushFeet,
  pull,
  saveDc,
  character,
  roll,
  onCast,
  setFiring,
  commit,
  play,
  askReaction,
}: {
  name: string
  aiming: Aiming
  picks: readonly string[]
  attack?: { bonus: number; characterLevel: number } | null
  attackMode: 'advantage' | 'disadvantage' | null
  range?: string | null
  pushFeet: number | null
  pull: ReturnType<typeof spellPull>
  saveDc: number | null
  character?: RollContext | null
  roll: ReturnType<typeof useRoll>
  onCast: (cost: CastCost) => void
  setFiring: (busy: boolean) => void
  commit: (option: CastOption, play?: () => Promise<void> | void | null) => void
  play: (aim: ReadyAim, targetId: string, miss?: boolean) => Promise<void> | null
  askReaction: ReturnType<typeof useReactionHost>['askReaction']
}): void {
  const { option, aim, attacks, pushing, pulling, condition, applyingCondition, chosenCondition } = aiming
  const activeConditions = condition
    ? activeConditionsOf(condition.conditions, condition.choices, applyingCondition, chosenCondition)
    : []

  if (attacks === null || !attack) {
    if (condition?.trigger === 'save' && condition.save) {
      onCast(option.cost)
      setFiring(true)
      void executeSingleTargetSaveCast({
        name,
        option,
        aim,
        targetId: picks[0],
        spec: condition,
        activeConditions,
        saveDc,
        character,
        roll,
        play,
      })
        // Said, because the slot is already spent: a silent stop would read as nothing having happened.
        .catch(() => new Notice(`${name} stopped partway: check the map, the hit points and the conditions.`))
        .finally(() => setFiring(false))
      return
    }
    commit(option, () => {
      const landed = play(aim, picks[0])
      // A pull on a failed save: the GM said it failed, so it moves once the effect lands.
      if (pull && pulling) {
        const label = aim.targets.find(t => t.id === picks[0])?.label ?? 'The target'
        void Promise.resolve(landed).then(() => {
          const moved = aim.pull(picks[0], pull.feet)
          new Notice(moved ? pushLine(label, moved, true) : `${label} could not be moved.`)
        })
      }
      return landed
    })
    return
  }

  onCast(option.cost)
  setFiring(true)
  const modifiers = { shiftKey: attackMode === 'advantage', altKey: attackMode === 'disadvantage' }
  const damage = option.roll?.kind === 'damage' ? option.roll : null
  // Draws one attack's bolt or clip, returning its settlement promise for both
  // hits and misses: in a multi-beam volley, a later hit must wait for an
  // earlier miss's clip to clear before any tracked write lands (MYDND-329).
  const beam = (targetId: string, miss: boolean): Promise<void> | void => play(aim, targetId, miss) ?? undefined

  void fireShots({
    spell: name,
    shots: picks.map(id => ({
      id,
      label: aim.targets.find(t => t.id === id)?.label ?? 'the target',
      ac: aim.acOf(id),
    })),
    damage: damage ? [{ formula: damage.formula, type: damage.damageType ?? null }] : [],
    attackKind: spellAttackKind(name, range),
    attack: label => roll(attack.bonus, label, character, modifiers, 'attack', null),
    rollDamage: (formula, label, type) => roll(formula, label, character, undefined, 'damage', type),
    play: (id, miss) => beam(id, miss),
    hurt: (id, amount, type) => aim.hurt(id, amount, type),
    push:
      pushing && pushFeet !== null
        ? id => aim.push(id, pushFeet)
        : pulling && pull
          ? id => aim.pull(id, pull.feet)
          : undefined,
    pull: !(pushing && pushFeet !== null) && pulling && pull !== null,
    condition:
      activeConditions.length > 0
        ? {
            conditions: activeConditions,
            save: condition?.save ? { ability: condition.save, dc: saveDc } : null,
          }
        : null,
    saveModOf: (id, ability) => aim.saveModOf(id, ability),
    rollSave: (target, ability, dc) =>
      roll(target.saveMod, `${target.label} ${ability} save (DC ${dc})`, { name: target.label }, undefined, 'save', null),
    inflict: (id, conds) => aim.inflict(id, conds),
    react: makeReactionCheck({ aim, attackName: name, askReaction }),
    staggerMs: volleyStaggerMs(),
    wait: ms => new Promise(resolve => window.setTimeout(resolve, ms)),
  })
    .then(volley => new Notice(volleySummary(name, volley)))
    .catch(() => new Notice(`${name} stopped partway: check the map, the hit points and the conditions.`))
    .finally(() => setFiring(false))
}
