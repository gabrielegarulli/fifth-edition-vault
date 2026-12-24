// Asks whether a cast is countered, before it is paid for (MYDND-409).

import { Notice } from 'obsidian'

import type { CastCost } from '../../characterModel'
import type { RollContext, useRoll } from '../../dice/host'
import { COUNTERSPELL_FEET } from '../model/counterspell'
import type { CounterspellAim } from '../obsidian/counterspell'
import type { AskCounterspell } from './ReactionPrompt'

/** `countered`: the spell is lost. `by-hand`: a Counterspell this could not roll against, so nothing went on. */
export type CounterspellOutcome = 'none' | 'countered' | 'by-hand'

/** What a countered cast still costs: "the slot isn't expended", and nothing says so of a free use or a charge. */
export const costWhenCountered = ({ slot, use }: CastCost): CastCost | null => (slot ? null : use ? { use } : {})

/**
 * Offers each creature near enough its Counterspell, nearest first, and rolls
 * the character's Constitution save against the ones the GM accepts. One that
 * the character saves against leaves the next free to try.
 */
export async function resolveCounterspell({
  aim,
  spell,
  cost,
  character,
  ask,
  roll,
  mode,
}: {
  aim: CounterspellAim
  spell: string
  cost: CastCost
  character?: RollContext | null
  ask: AskCounterspell
  roll: ReturnType<typeof useRoll>
  /** What the sheet itself gives the character's Constitution saves. */
  mode: 'advantage' | 'disadvantage' | null
}): Promise<CounterspellOutcome> {
  const caster = character?.name ?? 'The caster'
  for (const { label, dc, usage } of await aim.find()) {
    if (!(await ask({ label, caster, spell, feet: COUNTERSPELL_FEET, dc, usage }))) continue

    const save = await aim.save()
    const rollMode = mode ?? save.mode ?? null
    const rolled =
      dc === null || save.saveMod === null
        ? null
        : await roll(
            save.saveMod,
            `${caster} CON save vs Counterspell (DC ${dc})`,
            character,
            rollMode ? { shiftKey: rollMode === 'advantage', altKey: rollMode === 'disadvantage' } : undefined,
            'save',
            null,
          )
    if (dc === null || !rolled) {
      new Notice(
        `${label} counters ${spell}, but there is no ${dc === null ? 'save DC in its note' : `Constitution save for ${caster}`}. ` +
          'Nothing was spent: roll the save by hand, and cast again if it succeeds.',
      )
      return 'by-hand'
    }
    if (rolled.total >= dc) {
      new Notice(`${caster} saved against ${label}'s Counterspell (${rolled.total} vs DC ${dc}).`)
      continue
    }
    new Notice(
      [
        `${label} countered ${spell}: ${caster} failed the save (${rolled.total} vs DC ${dc}).`,
        cost.slot ? 'The slot is kept.' : null,
        // Casting it had begun, which is what ends the last one (2024); the sheet still holds that.
        cost.concentration ? 'Concentration on an earlier spell ends all the same.' : null,
      ]
        .filter(Boolean)
        .join(' '),
    )
    return 'countered'
  }
  return 'none'
}
