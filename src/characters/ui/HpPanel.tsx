// The HP panel: damage, healing, temporary HP, death saves and hit dice, over
// the vitals store.

import { healthState } from '@vault/derive/combatant.js'
import { useState, type ReactNode } from 'react'

import { deathCauseLabel, type ProjectedVitals } from '../../characterModel'
import { describeRollMode, type RollTarget } from '../../dice'
import type { RollContext } from '../../dice/host'
import { useRoll, useRollMode } from '../../dice/host'
import { Icon } from '../../platform/host'

/**
 * Hit points, death saves and the two rest buttons — and, separately, the hit
 * dice.
 *
 * Ported in *intent* from `the-vault`'s `components/HpPanel.jsx` rather than in
 * shape: that one is an MUI card beside a three-column sheet, and this is a
 * strip in a pane that is sometimes 380px wide.
 *
 * ## It lives in the pinned strip (MYDND-44)
 *
 * So it has no frame of its own — the strip is the frame — and it is as short
 * as it can be: the number and the bar, then one row of verbs. The hit dice
 * moved to the Combat tab's Resources with the other things you spend, which
 * is why they are `HitDiceRows` below rather than part of this panel.
 *
 * ## Damage and healing are one field with two buttons
 *
 * Not two fields. The number a player has in their head after an attack is "7",
 * and which direction it goes is the next thing they say — so one input and two
 * verbs is fewer keystrokes than choosing a field first. Enter applies damage,
 * because taking damage is what happens more often.
 *
 * ## The rests are not symmetrical, and the buttons say so
 *
 * **A short rest heals nothing.** It clears activations and keeps temporary hit
 * points, which last until spent or a long rest (MYDND-392), and it is an
 * *opportunity* to spend hit dice — one click per die,
 * because each one is a roll the player wants to see before the next.
 * A long rest is the one that fills everything in, so it confirms first: it
 * throws away the state of a whole fight and there is no undo in a vault
 * nothing backs up.
 *
 * ## Dying resolves itself (MYDND-396)
 *
 * At 0 hit points a **Critical hit** box sits beside Damage — a critical is two
 * death-save failures, not one, and above 0 it changes nothing, so it is not
 * drawn there. The death save is rolled as a save (`DeathSaveButton`) and its
 * result written from the d20, so 10, 20 and 1 are the app's to remember, not
 * the table's. The +Success and +Failure buttons stay, for the table's rulings.
 * Dead says why: three failures, massive damage or Exhaustion 6.
 *
 * ## Bloodied is said, not only coloured (MYDND-408)
 *
 * 2024 rules name it: half the maximum or less, and not 0. The bar already
 * turned orange there, which is a colour and not a word.
 */

export interface HpPanelActions {
  /**
   * `critical` only matters at 0 hit points: two death-save failures, not one.
   * These three answer whether the note was written, so the panel knows whether
   * to keep what was typed (MYDND-474).
   */
  damage: (amount: number, critical?: boolean) => Promise<boolean>
  heal: (amount: number) => Promise<boolean>
  setTemp: (amount: number) => Promise<boolean>
  shortRest: () => void
  longRest(): void
  /** `rolled` is what the die came to, Constitution included. */
  spendHitDie(label: string, rolled: number): void
  deathSave(kind: 'success' | 'failure'): void
  /** A rolled death save: the kept d20 `face` and the `total` with every bonus. */
  deathSaveRolled: (face: number, total: number) => void
  clearDeathSaves: () => void
}

const LABEL = 'text-smallest font-semibold uppercase tracking-wide text-faint'

export function HpPanel({
  vitals,
  actions,
  character,
  busy,
  aside,
  deathSaveBonus = 0,
}: {
  vitals: ProjectedVitals
  actions: HpPanelActions
  character?: RollContext | null
  busy?: boolean
  /** Drawn at the right of the hit-point line: the ⋮ menu on an Atlas card (MYDND-191). */
  aside?: ReactNode
  /** What every save adds, so the death save's too — `deathSaveBonus` (MYDND-396). */
  deathSaveBonus?: number
}) {
  const [amount, setAmount] = useState('')
  const [critical, setCritical] = useState(false)
  const [confirmLong, setConfirmLong] = useState(false)
  const n = Math.max(0, Math.floor(Number(amount) || 0))
  const dying = vitals.down && !vitals.dead

  // Cleared once it is written, so a refused amount can be sent again
  // (MYDND-474). The tick describes the hit being typed, so it goes with it.
  const apply = async (fn: (value: number) => Promise<boolean>): Promise<void> => {
    if (n <= 0 || !(await fn(n))) return
    setAmount('')
    setCritical(false)
  }
  const applyDamage = (): void => void apply(value => actions.damage(value, dying && critical))

  const { current, max, temp } = vitals.hp
  const fraction = max && max > 0 ? Math.max(0, Math.min(1, current / max)) : 0
  // Temporary hit points sit on the end of the bar in their own colour, so a
  // full bar with a buffer reads differently from a full bar without one.
  const tempFraction = max && max > 0 ? Math.min(1 - fraction, temp / max) : 0
  // Three bands, not a gradient: a bar you have to measure is not a status.
  const tone = fraction === 0 ? 'bg-obs-red' : fraction <= 0.5 ? 'bg-obs-orange' : 'bg-obs-green'

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className={LABEL}>Hit Points</span>
        <span className="font-mono text-ui-larger font-bold tabular-nums text-normal">
          {current}
          {max === null ? '' : ` / ${max}`}
        </span>
        {temp > 0 ? (
          <span className="look-temp-chip rounded-full px-2 py-0.5 font-mono font-semibold tabular-nums">
            +{temp} temp
          </span>
        ) : null}
        {vitals.dead ? (
          // Three failures, massive damage or Exhaustion 6 (MYDND-396), and
          // the badge says which.
          <span className="badge text-obs-red">
            {vitals.deathCause ? `Dead · ${deathCauseLabel(vitals.deathCause)}` : 'Dead'}
          </span>
        ) : vitals.stable ? (
          <span className="badge text-obs-green">Stable</span>
        ) : vitals.down ? (
          <span className="badge text-obs-red">Down</span>
        ) : healthState({ hp: current, maxHp: max }) === 'bloodied' ? (
          <span className="badge text-obs-orange">Bloodied</span>
        ) : null}
        {aside ? <span className="ml-auto self-center">{aside}</span> : null}
      </div>

      {max === null ? null : (
        <div
          className="flex h-2 w-full overflow-hidden rounded-full bg-background-primary shadow-[inset_0_0_0_1px_var(--text-muted)]"
          role="progressbar"
          aria-valuenow={current}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-label="Hit points"
        >
          <div className={`h-full ${tone}`} style={{ width: `${fraction * 100}%` }} />
          {tempFraction > 0 ? <div className="look-temp-fill h-full" style={{ width: `${tempFraction * 100}%` }} /> : null}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="number"
          min={0}
          value={amount}
          disabled={busy}
          placeholder="0"
          aria-label="Amount"
          className="w-16"
          onChange={e => setAmount(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') applyDamage()
          }}
        />
        <button type="button" disabled={busy || n <= 0} onClick={applyDamage}>
          Damage
        </button>
        {dying ? (
          <label className="flex min-h-6 items-center gap-1 text-smaller text-muted">
            <input
              type="checkbox"
              checked={critical}
              disabled={busy}
              onChange={e => setCritical(e.target.checked)}
            />
            Critical hit
          </label>
        ) : null}
        <button type="button" disabled={busy || n <= 0} onClick={() => void apply(actions.heal)}>
          Heal
        </button>
        <button type="button" disabled={busy || n <= 0} onClick={() => void apply(actions.setTemp)}>
          Temp
        </button>
        <span className="flex-1" />
        <button
          type="button"
          disabled={busy}
          onClick={actions.shortRest}
          title="Clears activations and refills a pact caster's slots — it does not heal, and temp HP stays"
        >
          <Icon name="moon" /> Short rest
        </button>
        {confirmLong ? null : (
          <button type="button" disabled={busy} onClick={() => setConfirmLong(true)}>
            <Icon name="sunrise" /> Long rest
          </button>
        )}
      </div>

      {confirmLong ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-smallest text-warning">Full HP, every spell slot, all hit dice back. No undo.</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirmLong(false)
              actions.longRest()
            }}
          >
            Confirm
          </button>
          <button type="button" className="btn-ui-link" onClick={() => setConfirmLong(false)}>
            Cancel
          </button>
        </div>
      ) : null}

      {dying ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={LABEL}>Death Saves</span>
          {vitals.stable ? null : (
            <DeathSaveButton
              bonus={deathSaveBonus}
              character={character}
              busy={busy}
              onRolled={actions.deathSaveRolled}
            />
          )}
          <span className="flex items-center gap-1">
            <span className="text-smallest text-muted">Successes</span>
            <span className="look-ink-healing tabular-nums">
              {'●'.repeat(vitals.deathSaves.successes)}
              {'○'.repeat(3 - vitals.deathSaves.successes)}
            </span>
          </span>
          <span className="flex items-center gap-1">
            <span className="text-smallest text-muted">Failures</span>
            <span className="look-ink-damage tabular-nums">
              {'●'.repeat(vitals.deathSaves.failures)}
              {'○'.repeat(3 - vitals.deathSaves.failures)}
            </span>
          </span>
          <button type="button" disabled={busy} onClick={() => actions.deathSave('success')}>
            +Success
          </button>
          <button type="button" disabled={busy} onClick={() => actions.deathSave('failure')}>
            +Failure
          </button>
          {vitals.deathSaves.successes > 0 || vitals.deathSaves.failures > 0 ? (
            <button type="button" className="btn-ui-link" disabled={busy} onClick={actions.clearDeathSaves}>
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** The death save's roll target: a save, tied to no ability (MYDND-396). */
const DEATH_SAVE: RollTarget = { kind: 'save', ability: null }

/**
 * Roll a death saving throw and hand its d20 and total to the write that
 * resolves it (MYDND-396).
 *
 * **Rolled as a save**, so what reaches every save reaches it: the sheet's
 * shared save bonus (`deathSaveBonus`), Exhaustion's −2 per level, and an
 * advantage or disadvantage on all saves — the target names no ability, so one
 * that names an ability passes it by. The kept face decides a 20 or a 1, which
 * is why the outcome, not the chip, is read: `faces[0]` is the die advantage
 * kept. A refused roll (`null`) writes nothing, as `HitDieButton`'s.
 */
function DeathSaveButton({
  bonus,
  character,
  busy,
  onRolled,
}: {
  bonus: number
  character?: RollContext | null
  busy?: boolean
  onRolled: (face: number, total: number) => void
}) {
  const roll = useRoll()
  const info = useRollMode(DEATH_SAVE)
  const [rolling, setRolling] = useState(false)
  const modifier = bonus + (info?.penalty ?? 0)
  const formula = modifier === 0 ? '1d20' : modifier > 0 ? `1d20+${modifier}` : `1d20${modifier}`
  const marker = info ? describeRollMode(info, 'death saves') : null

  const save = async (explicit: { shiftKey: boolean; altKey: boolean } | null): Promise<void> => {
    setRolling(true)
    try {
      const modifiers = explicit ?? { shiftKey: info?.mode === 'advantage', altKey: info?.mode === 'disadvantage' }
      const outcome = await roll(formula, 'Death saving throw', character, modifiers, 'save')
      const face = outcome?.faces[0]
      if (outcome && typeof face === 'number') onRolled(face, outcome.total)
    } finally {
      setRolling(false)
    }
  }

  return (
    <button
      type="button"
      className="roll-chip"
      aria-label={`Roll a death saving throw, ${formula}`}
      title={[marker, '10 or more succeeds; a 20 regains 1 hit point; a 1 is two failures'].filter(Boolean).join('. ')}
      disabled={busy || rolling}
      onClick={event =>
        void save(event.shiftKey || event.altKey ? { shiftKey: event.shiftKey, altKey: event.altKey } : null)
      }
    >
      {formula}
    </button>
  )
}

/**
 * One row per hit-die pool: what is left, and one control that spends a die.
 *
 * **One click rolls, heals and spends** (MYDND-155). Rolling and spending were
 * two controls, so the number that landed had to be typed into Heal by hand and
 * a die could be thrown without being spent. See `HitDieButton`.
 *
 * **The roll is the die plus Constitution** (MYDND-75) — what a spent hit die
 * heals. It rolled a bare `1d8`, which under-healed every character by their
 * CON modifier and put a number on the table nobody heals by.
 */
export function HitDiceRows({
  vitals,
  actions,
  character,
  busy,
  conMod = 0,
}: {
  vitals: ProjectedVitals
  actions: Pick<HpPanelActions, 'spendHitDie'>
  character?: RollContext | null
  busy?: boolean
  /** Added to every hit die rolled — the heal is the die plus Constitution. */
  conMod?: number
}) {
  const bonus = conMod === 0 ? '' : conMod > 0 ? `+${conMod}` : `${conMod}`
  return (
    <>
      {vitals.hitDice.map(line => (
        <div
          key={line.label}
          className="flex flex-wrap items-center gap-2 border-b border-background-modifier-border px-2.5 py-1.5 last:border-b-0"
        >
          <span className="min-w-0 flex-1 text-normal">
            Hit dice <span className="text-smallest text-faint">· {line.label}</span>
          </span>
          <span className="font-mono tabular-nums text-muted">
            {line.remaining}/{line.total}d{line.sides || '?'}
          </span>
          {line.remaining > 0 && line.sides > 0 ? (
            <HitDieButton
              label={line.label}
              formula={`1d${line.sides}${bonus}`}
              character={character}
              busy={busy}
              onRolled={rolled => actions.spendHitDie(line.label, rolled)}
            />
          ) : null}
        </div>
      ))}
    </>
  )
}

/**
 * Roll one hit die through the engine, then hand the total to the write that
 * heals by it and spends the die.
 *
 * The roll comes first because the write needs its number, so **a refused roll
 * (`null`) spends nothing and heals nothing**. It holds itself disabled while
 * the dice land: the wait is ~400ms, longer across an intervention prompt, and
 * a second click would throw a second die.
 */
function HitDieButton({
  label,
  formula,
  character,
  busy,
  onRolled,
}: {
  label: string
  formula: string
  character?: RollContext | null
  busy?: boolean
  onRolled: (rolled: number) => void
}) {
  const roll = useRoll()
  const [rolling, setRolling] = useState(false)

  const spend = async (): Promise<void> => {
    setRolling(true)
    try {
      const outcome = await roll(formula, `${label} hit die`, character)
      if (outcome) onRolled(outcome.total)
    } finally {
      setRolling(false)
    }
  }

  return (
    <button
      type="button"
      className="roll-chip"
      aria-label={`Spend ${formula} — ${label} hit die`}
      title={`Roll ${formula}, heal that much and spend the die`}
      disabled={busy || rolling}
      onClick={() => void spend()}
    >
      Spend {formula}
    </button>
  )
}
