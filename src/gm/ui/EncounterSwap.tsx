// "Swap initiative with…": two rows of the turn order trade places.

import type { Combatant } from '../store/encounter'
import { useActingSelect } from './hooks/useActingSelect'

/**
 * How the table settles a tie its own way, and how Alert's Initiative Swap is
 * made (MYDND-404): one control, because a tied pair is a swap whose numbers
 * happen to be equal. Tied rows are listed first and say so.
 *
 * A native select that acts on `change`, so it goes through `useActingSelect`.
 */
export function EncounterSwap({
  c,
  combatants,
  busy,
  onSwap,
}: {
  c: Combatant
  combatants: readonly Combatant[]
  busy: boolean
  onSwap: (otherId: string) => void
}) {
  const { ref, onKeyDown, acted } = useActingSelect(busy)

  const tied = (other: Combatant): boolean => (other.initiative ?? 0) === (c.initiative ?? 0)
  // The place in the order, because four goblins share one name.
  const others = combatants.map((other, i) => ({ other, place: i + 1 })).filter(({ other }) => other.id !== c.id)
  const offered = [...others.filter(o => tied(o.other)), ...others.filter(o => !tied(o.other))]

  return (
    <select
      ref={ref}
      aria-label={`Swap initiative with… for ${c.name}`}
      className="bst-select bst-enc-cond-select bst-enc-swap-select"
      value=""
      disabled={busy}
      onKeyDown={onKeyDown}
      onChange={e => {
        if (!e.target.value) return
        acted()
        onSwap(e.target.value)
      }}
    >
      <option value="">Swap initiative with…</option>
      {offered.map(({ other, place }) => (
        <option key={other.id} value={other.id}>
          {`${place}. ${other.name} · ${other.initiative ?? '—'}${tied(other) ? ' (tied)' : ''}`}
        </option>
      ))}
    </select>
  )
}
