// One combatant's initiative, rolled in the scene with everything that changes
// it: the sheet's roll modes, conditions, a stat block's own mode, surprise.

import { useCallback } from 'react'

import type { Sheet } from '../../../characterModel'
import { useCharacterRollModes } from '../../../characters/host'
import { monsterInitiative, type MonsterInitiative } from '../../../compendium'
import { useCompendium } from '../../../compendium/host'
import { rollModes, rollWithMode, type RollTarget } from '../../../dice'
import { useRoll } from '../../../dice/host'

export interface InitiativeRoller {
  name: string
  /** What the roll adds, before Exhaustion. */
  modifier: number
  notePath?: string
  surprised?: boolean
  /** A character: its note and its sheet, for the modes its sheet page shows. */
  character?: { path: string; sheet: Sheet | null } | null
  /** Conditions on anything that is not a character, whose own are in its note. */
  conditions?: readonly string[]
  /** The bestiary row, when its stat block has not been read yet. */
  monsterId?: string | null
  /** Its stat block's own mode, when it has. */
  mode?: MonsterInitiative['mode']
}

/**
 * Every initiative the GM's pages roll goes through here (MYDND-404): the party
 * added, a monster added, a preset loaded, and one row rolled again. Before,
 * each rolled a bare modifier, so Feral Instinct, Invisible and Exhaustion did
 * nothing in the encounter that they do on the sheet.
 *
 * Answers `null` when there is no host to roll with, and every caller treats
 * that as "leave it alone" rather than as a zero: an initiative of 0 is a real
 * value a GM might type, so writing one as a failure mode would be
 * indistinguishable from a decision.
 */
export function useInitiativeRoll(): (who: InitiativeRoller) => Promise<number | null> {
  const roll = useRoll()
  const modesOf = useCharacterRollModes()
  const { monsters } = useCompendium()

  return useCallback(
    async who => {
      const own =
        who.mode !== undefined
          ? who.mode
          : who.monsterId
            ? monsterInitiative((await monsters.detail(who.monsterId))?.fence).mode
            : null
      const target: RollTarget = {
        kind: 'check',
        ability: 'DEX',
        initiative: true,
        advantage: own === 'advantage' ? ['Stat block'] : [],
        disadvantage: [...(own === 'disadvantage' ? ['Stat block'] : []), ...(who.surprised ? ['Surprised'] : [])],
      }
      const modes = who.character
        ? await modesOf(who.character.path, who.character.sheet)
        : rollModes([], [], who.conditions ?? [])
      const { expr, modifiers } = rollWithMode(who.modifier, modes(target))
      const outcome = await roll(
        expr,
        `${who.name} — Initiative`,
        { name: who.name, notePath: who.notePath },
        modifiers,
        'initiative',
      )
      return outcome ? outcome.total : null
    },
    [roll, modesOf, monsters],
  )
}
