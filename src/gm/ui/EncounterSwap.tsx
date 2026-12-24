// "Swap initiative with…": two rows of the turn order trade places.

import { useEffect, useRef } from 'react'

import type { Combatant } from '../store/encounter'

/**
 * How the table settles a tie its own way, and how Alert's Initiative Swap is
 * made (MYDND-404): one control, because a tied pair is a swap whose numbers
 * happen to be equal. Tied rows are listed first and say so.
 *
 * A native select, and a key that would change it **opens the list instead**:
 * on Windows an arrow on a closed select picks the next option at once, so Down
 * would swap with the first name and the others could not be reached.
 * **Focus comes back to it after the swap**: it is disabled while the note is
 * written and its row then moves in the list, and either one drops the focus to
 * the page, which would send a keyboard user back to the top. It takes the
 * focus back only from there: someone already typing in another box keeps it.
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
  const select = useRef<HTMLSelectElement>(null)
  const swapping = useRef(false)

  // On `busy` alone: a render before the write starts is not the end of it.
  useEffect(() => {
    if (busy || !swapping.current) return
    swapping.current = false
    const control = select.current
    // The control's own document: in a popout window it is not `document`.
    if (control && control.ownerDocument.activeElement === control.ownerDocument.body) control.focus()
  }, [busy])

  const tied = (other: Combatant): boolean => (other.initiative ?? 0) === (c.initiative ?? 0)
  // The place in the order, because four goblins share one name.
  const others = combatants.map((other, i) => ({ other, place: i + 1 })).filter(({ other }) => other.id !== c.id)
  const offered = [...others.filter(o => tied(o.other)), ...others.filter(o => !tied(o.other))]

  return (
    <select
      ref={select}
      aria-label={`Swap initiative with… for ${c.name}`}
      className="bst-select bst-enc-cond-select bst-enc-swap-select"
      value=""
      disabled={busy}
      onKeyDown={e => {
        const changes = /^(Arrow|Page|Home$|End$)/.test(e.key) || (e.key.length === 1 && e.key !== ' ')
        // `showPicker` is missing from older browsers, and from jsdom.
        if (!changes || e.altKey || e.ctrlKey || e.metaKey || !('showPicker' in e.currentTarget)) return
        e.preventDefault()
        e.currentTarget.showPicker()
      }}
      onChange={e => {
        if (!e.target.value) return
        swapping.current = true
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
