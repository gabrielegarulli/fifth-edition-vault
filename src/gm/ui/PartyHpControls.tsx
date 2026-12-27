// A Party page row's hit point box: an amount, then Damage, Heal or Temp.

import { heal, setTemp, takeDamage, type RosterEntry, type Vitals } from '../../characterModel'

export type Apply = (targets: RosterEntry[], transform: (v: Vitals, s: RosterEntry['sheet']) => Vitals, done?: string) => Promise<boolean>

/** What is typed beside one character's hit points and not written yet. */
export interface HpBox {
  amount: string
  critical: boolean
}
export const EMPTY_BOX: HpBox = { amount: '', critical: false }

export interface HpBoxProps {
  box: HpBox
  onBox: (change: (now: HpBox) => HpBox) => void
}

export function HpControls({
  entry,
  busy,
  apply,
  hpBox: { box, onBox },
  dying = false,
  compact = false,
}: {
  entry: RosterEntry
  busy: boolean
  apply: Apply
  hpBox: HpBoxProps
  /** At 0 and not dead: a Crit box appears, two death-save failures not one (MYDND-396). */
  dying?: boolean
  compact?: boolean
}) {
  const { amount, critical } = box
  const n = parseInt(amount, 10)
  const ok = Number.isFinite(n) && n > 0 && !busy
  const run = async (transform: (v: Vitals, s: RosterEntry['sheet']) => Vitals): Promise<void> => {
    if (!ok || !(await apply([entry], transform))) return
    // Cleared once it is written, so a refused hit can be sent again; the next
    // number, typed meanwhile, stays (MYDND-462).
    onBox(now => ({ amount: now.amount === amount ? '' : now.amount, critical: false }))
  }
  const crit = dying && critical
  return (
    <span className="bst-hpctl">
      <input
        type="number"
        min={0}
        inputMode="numeric"
        placeholder="amount"
        aria-label={`Amount for ${entry.name}`}
        value={amount}
        onChange={e => {
          const { value } = e.target
          onBox(now => ({ ...now, amount: value }))
        }}
        className="bst-input bst-hpctl-input"
      />
      <button type="button" disabled={!ok} className="bst-plain bst-hpctl-btn bst-hpctl-btn--dmg" onClick={() => void run((v, s) => takeDamage(v, s?.hp?.max ?? null, n, { critical: crit }))}>
        {compact ? 'Dmg' : 'Damage'}
      </button>
      {dying && (
        <label className="bst-check">
          <input
            type="checkbox"
            className="bst-checkbox"
            checked={critical}
            disabled={busy}
            aria-label={`Critical hit on ${entry.name}`}
            onChange={e => {
              const { checked } = e.target
              onBox(now => ({ ...now, critical: checked }))
            }}
          />
          <span>Crit</span>
        </label>
      )}
      <button type="button" disabled={!ok} className="bst-plain bst-hpctl-btn bst-hpctl-btn--heal" onClick={() => void run((v, s) => heal(v, s?.hp?.max ?? null, n))}>
        Heal
      </button>
      {!compact && (
        <button type="button" disabled={!ok} className="bst-plain bst-hpctl-btn" onClick={() => void run(v => setTemp(v, n))}>
          Temp
        </button>
      )}
    </span>
  )
}
