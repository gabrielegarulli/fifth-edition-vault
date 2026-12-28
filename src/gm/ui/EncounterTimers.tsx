// How long a condition or a spell still lasts: the chips on a combatant's row,
// the form that adds one, and the question asked when time is up (MYDND-509).

import { useId, useState } from 'react'
import { timerIsUp, timerTurnsLeft } from '@vault/derive/encounterTimers.js'

import { conditionLabel } from '../../dice'
import { Icon } from '../../platform/host'
import type { Combatant, EncounterState, EncounterTimer, NewTimer } from '../store/encounter'

const nameOf = (state: EncounterState, id: string): string => state.combatants.find(c => c.id === id)?.name ?? 'someone who left'

export function TimerChips({ c, encounter, busy, onRemove }: { c: Combatant; encounter: EncounterState; busy: boolean; onRemove: (id: string) => void }) {
  return c.timers.map(timer => {
    const left = timerTurnsLeft(encounter, timer)
    const whose = `the ${timer.at} of ${nameOf(encounter, timer.by)}’s turn`
    return (
      <span key={timer.id} className="bst-enc-chip bst-enc-chip--timer" title={`Until ${whose}`}>
        <Icon name="timer" />
        <span>
          <strong>{timer.what}</strong>{' '}
          {timerIsUp(encounter, timer) ? 'time is up' : left === 0 ? (encounter.combatants.some(o => o.id === timer.by) ? 'ends this turn' : 'ends this round') : `${left} ${left === 1 ? 'turn' : 'turns'}`}
        </span>
        <button
          type="button"
          className="bst-plain bst-enc-chip-x"
          disabled={busy}
          aria-label={`Remove the timer on ${timer.what} for ${c.name}`}
          title="Remove the timer"
          onClick={() => onRemove(timer.id)}
        >
          <Icon name="x" />
        </button>
      </span>
    )
  })
}

export function TimerForm({
  c,
  combatants,
  active,
  busy,
  onAdd,
}: {
  c: Combatant
  combatants: readonly Combatant[]
  /** What is on the row now, offered as names: its conditions and its spell. */
  active: readonly string[]
  busy: boolean
  onAdd: (timer: NewTimer) => Promise<boolean>
}) {
  const list = useId()
  const [open, setOpen] = useState(false)
  const [what, setWhat] = useState('')
  const [turns, setTurns] = useState('1')
  const [by, setBy] = useState(c.id)
  const [at, setAt] = useState<'start' | 'end'>('end')
  const n = parseInt(turns, 10)
  const ok = !busy && what.trim() !== '' && n > 0

  if (!open) {
    return (
      <button
        type="button"
        className="bst-plain bst-enc-mini-btn"
        disabled={busy}
        aria-label={`Add a timer for ${c.name}`}
        onClick={() => {
          setWhat(active.length === 1 ? active[0] : '')
          setTurns('1')
          setBy(c.id)
          setAt('end')
          setOpen(true)
        }}
      >
        Timer
      </button>
    )
  }
  const add = async (): Promise<void> => {
    if (ok && (await onAdd({ what: what.trim(), by, at, turns: n }))) setOpen(false)
  }
  return (
    <span role="group" aria-label={`Timer for ${c.name}`} className="bst-enc-conc-edit">
      <input
        type="text"
        autoFocus
        list={list}
        value={what}
        aria-label="What is timed"
        placeholder="Condition or spell…"
        className="bst-input bst-enc-conc-input"
        onChange={e => setWhat(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') void add()
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      <datalist id={list}>
        {active.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <input
        type="number"
        min={1}
        inputMode="numeric"
        value={turns}
        aria-label="How many turns"
        title="A minute is 10 turns"
        className="bst-input bst-enc-amt"
        onChange={e => setTurns(e.target.value)}
      />
      <select aria-label="Ends at" className="bst-select bst-enc-cond-select bst-enc-timer-end" value={at} onChange={e => setAt(e.target.value === 'end' ? 'end' : 'start')}>
        <option value="start">start of</option>
        <option value="end">end of</option>
      </select>
      <select aria-label="Whose turn" className="bst-select bst-enc-cond-select" value={by} onChange={e => setBy(e.target.value)}>
        {combatants.map(other => (
          <option key={other.id} value={other.id}>
            {other.name}’s turn
          </option>
        ))}
      </select>
      <button type="button" className="bst-plain bst-enc-mini-btn" disabled={!ok} aria-label={`Set the timer for ${c.name}`} onClick={() => void add()}>
        Set
      </button>
      <button type="button" className="bst-plain bst-enc-mini-btn" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </span>
  )
}

/** What a row offers a timer for: its conditions as they read, and the spell it concentrates on. */
export const timedNames = (conditions: readonly string[], concentration: string | null): string[] => [
  ...conditions.map(name => conditionLabel(name.trim().toLowerCase())),
  ...(concentration ? [concentration] : []),
]

/** Everything whose time is up, asked about and never ended by itself: a save or a reaction may have changed it. */
export function TimersUp({
  encounter,
  busy,
  onEnd,
  onKeep,
}: {
  encounter: EncounterState
  busy: boolean
  onEnd: (c: Combatant, timer: EncounterTimer) => void
  onKeep: (c: Combatant, timer: EncounterTimer) => void
}) {
  if (!encounter.started) return null
  const up = encounter.combatants.flatMap(c => c.timers.filter(t => timerIsUp(encounter, t)).map(timer => ({ c, timer })))
  if (up.length === 0) return null
  return (
    <div role="alert" className="bst-enc-timers-up">
      {up.map(({ c, timer }) => (
        <div key={timer.id} className="bst-enc-conc-alert">
          <span className="bst-enc-conc-alert-text">
            Time is up: <strong>{timer.what}</strong> on <strong>{c.name}</strong>
          </span>
          <span className="bst-enc-conc-alert-acts">
            <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" disabled={busy} aria-label={`Keep ${timer.what} on ${c.name}`} onClick={() => onKeep(c, timer)}>
              Keep
            </button>
            <button type="button" className="bst-plain bst-btn-danger bst-btn-sm" disabled={busy} aria-label={`End ${timer.what} on ${c.name}`} onClick={() => onEnd(c, timer)}>
              End
            </button>
          </span>
        </div>
      ))}
    </div>
  )
}
