// The one roll every cast and strike makes for a target's saving throw.

import type { useRoll } from '../../dice/host'
import type { SaveAbility } from '../model/area'
import type { SaveTarget } from '../model/save'

/** Rolled under the target's own name, so the caster's feats stay off it, with its Advantage or Disadvantage (MYDND-403). */
export function rollTargetSave(roll: ReturnType<typeof useRoll>, target: SaveTarget, ability: SaveAbility, dc: number) {
  const modifiers = target.mode ? { shiftKey: target.mode === 'advantage', altKey: target.mode === 'disadvantage' } : undefined
  return roll(target.saveMod ?? 0, `${target.label} ${ability} save (DC ${dc})`, { name: target.label }, modifiers, 'save', null)
}
