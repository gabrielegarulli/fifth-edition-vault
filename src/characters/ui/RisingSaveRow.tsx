// Relentless Rage's row under Resources (MYDND-406): the DC it is at, the save,
// and the use that raises it.

import { fmtMod, risingDc, type RisingSave, type Sheet } from '../../characterModel'
import type { RollContext } from '../../dice/host'
import { Rollable } from '../../dice/host'
import { Icon } from '../../platform/host'
import type { SpellSlotActions } from './hooks/useVitals'
import { RESOURCE_ROW } from './resourceRow'

/** `spendUse` refuses past a maximum, and reads one that is not finite as 0. */
const NO_LIMIT = Number.MAX_SAFE_INTEGER

/**
 * No pips: the feature has no number of uses, only a DC that goes up by 5 with
 * each. **Rolling does not raise it.** A player may roll the save for another
 * reason, and the DC is the thing they would then have to correct, so Used is
 * its own click, as a pip is.
 */
export function RisingSaveRow({
  save,
  sheet,
  used,
  actions,
  character,
  busy,
}: {
  save: RisingSave
  sheet: Sheet
  used: number
  actions: Pick<SpellSlotActions, 'spendUse' | 'refundUse'>
  character: RollContext
  busy: boolean
}) {
  const total = (Array.isArray(sheet.saves) ? sheet.saves : []).find(s => s.label === save.ability)?.total
  return (
    <div className={RESOURCE_ROW}>
      <span className="min-w-40 flex-1 text-normal">
        {save.name}
        <span className="block text-smallest text-faint">{save.detail}</span>
      </span>
      <span className="font-mono tabular-nums text-normal">DC {risingDc(save, used)}</span>
      {typeof total === 'number' ? (
        <Rollable
          value={fmtMod(total)}
          label={`${save.name} save`}
          character={character}
          rollType="save"
          target={{ kind: 'save', ability: save.ability }}
          what="Constitution saves"
        />
      ) : null}
      <button
        type="button"
        disabled={busy}
        aria-label={`Use ${save.name}`}
        title={`Used it: the DC goes up by ${save.step}`}
        onClick={() => actions.spendUse(save.key, NO_LIMIT)}
      >
        Use
      </button>
      {used > 0 ? (
        <button
          type="button"
          className="clickable-icon"
          aria-label={`Undo a ${save.name} use`}
          title={`Undo: the DC goes down by ${save.step}`}
          disabled={busy}
          onClick={() => actions.refundUse(save.key)}
        >
          <Icon name="rotate-ccw" />
        </button>
      ) : null}
      <span className="text-smallest text-faint">resets on any rest</span>
    </div>
  )
}
