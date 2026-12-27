// Aimed single-target and multi-beam spell execution helper for `CastButton.tsx`.

import { Notice } from 'obsidian'

import { rollParts, type CastCost } from '../../characterModel'
import type { RollContext, useRoll } from '../../dice/host'
import { fireShots, volleyStaggerMs, volleySummary } from '../model/attack'
import { chosenCover, saveBehindCover } from '../model/cover'
import type { spellPull } from '../model/push'
import { spellAttackKind } from '../model/reaction'
import { strikeCritFrom, strikeLines } from '../model/spellStrike'
import type { ReadyAim } from '../obsidian/bridge'
import type { Aiming, CastOption } from './castOptions'
import { activeConditionsOf, executeSaveCast } from './conditionCast'
import { makeReactionCheck, type useReactionHost } from './ReactionPrompt'
import { rollTargetSave } from './rollTargetSave'
import { reported } from '../../platform'

/**
 * Every target is chosen: pay once, then play it, resolve each target's save,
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
  const { option, aim, attacks, pushing, critical, pulling, condition, applyingCondition, chosenCondition, cover } = aiming
  const activeConditions = condition
    ? activeConditionsOf(condition.conditions, condition.choices, applyingCondition, chosenCondition)
    : []

  if (attacks === null || !attack) {
    if ((condition?.trigger === 'save' && condition.save) || condition?.trigger === 'cast') {
      onCast(option.cost)
      setFiring(true)
      void executeSaveCast({
        name,
        option,
        aim,
        targetIds: picks,
        spec: condition,
        activeConditions,
        successConditions: applyingCondition ? condition.onSuccess?.conditions : [],
        saveDc,
        character,
        roll,
        play,
        pull: pull?.on === 'save' ? pull : null,
        pushing,
        critical,
        cover,
      })
        // Said, because the slot is already spent: a silent stop would read as nothing having happened.
        .catch((error: unknown) => new Notice(reported('N57B58', `${name} stopped partway: check the map, the hit points and the conditions.`, error)))
        .finally(() => setFiring(false))
      return
    }
    commit(option, () => play(aim, picks[0]))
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
      cover: chosenCover(cover, aim.coverOf(id)),
    })),
    damage: damage ? rollParts(damage) : [],
    attackKind: condition?.attack?.kind ?? spellAttackKind(name, range),
    ...(condition?.attack ? { critFrom: strikeCritFrom(condition.attack, attack.characterLevel) } : {}),
    attack: label => roll(attack.bonus, label, character, modifiers, 'attack', null),
    rollDamage: (formula, label, type) => roll(formula, label, character, undefined, 'damage', type),
    play: (id, miss) => beam(id, miss),
    hurt: (id, strikes) => aim.hurt(id, strikes),
    push:
      pushing && pushFeet !== null
        ? id => aim.push(id, pushFeet)
        : pulling && pull
          ? id => aim.pull(id, pull.feet, pull.ignoresSize)
          : undefined,
    pull: !(pushing && pushFeet !== null) && pulling && pull !== null,
    condition:
      activeConditions.length > 0
        ? {
            conditions: activeConditions,
            save: condition?.save ? { ability: condition.save, dc: saveDc } : null,
            onCritical: condition?.onCritical,
          }
        : null,
    saveOf: async (id, ability) => saveBehindCover(await aim.saveOf(id, ability, true), ability, chosenCover(cover, aim.coverOf(id))),
    rollSave: (target, ability, dc) => rollTargetSave(roll, target, ability, dc),
    inflict: (id, conds) => aim.inflict(id, conds),
    react: makeReactionCheck({ aim, attackName: name, askReaction }),
    staggerMs: volleyStaggerMs(),
    wait: ms => new Promise(resolve => window.setTimeout(resolve, ms)),
  })
    .then(volley => {
      const left = condition?.attack ? strikeLines(condition.attack, { landed: volley.hits + volley.unjudged, missed: volley.misses }, saveDc) : []
      return new Notice([volleySummary(name, volley), ...left].join('. '))
    })
    .catch((error: unknown) => new Notice(reported('69SRGA', `${name} stopped partway: check the map, the hit points and the conditions.`, error)))
    .finally(() => setFiring(false))
}
