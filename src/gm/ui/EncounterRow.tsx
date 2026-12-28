// One combatant row in the `/gm/encounter` turn order: initiative, HP, conditions, and concentration.

import { useState } from 'react'
import { healthState } from '@vault/derive/combatant.js'
import { fmtMod } from '@vault/derive/dnd5e.js'

import { cannotConcentrate, deathCauseLabel } from '../../characterModel'
import type { ConditionRow } from '../../compendium'
import { conditionLabel } from '../../dice'
import { catalogRowPath, nameKey } from '../../platform'
import { Icon, ReadFailed, useRouteLink } from '../../platform/host'
import type { ResolvedCombatantStatus } from '../model/encounterStatus'
import type { Combatant, EncounterState, LegendaryPools, NewTimer } from '../store/encounter'
import { EncounterSwap } from './EncounterSwap'
import { TimerChips, TimerForm, timedNames } from './EncounterTimers'
import { LegendaryCounter } from './LegendaryCounter'
import { useActingSelect } from './hooks/useActingSelect'

/**
 * One row of the `/gm/encounter` turn order (MYDND-91, MYDND-309).
 *
 * The main grid holds the five turn-order columns (`INIT`, `COMBATANT`, `AC`,
 * `HIT POINTS`, remove); a second strip spans the row for active condition and
 * concentration chips plus compact Damage/Heal, `+ Condition`, and concentration
 * controls so the five columns stay aligned and wrap cleanly down to 320px.
 *
 * Direct HP edits are buffered locally and committed on blur or Enter so typing
 * `45` over `59` writes once and never fires a spurious concentration check.
 * Initiative is buffered the same way (MYDND-378): mid-fight a new number moves
 * the row, and typing `19` must not move it to 1 first.
 *
 * Surprise is marked before Start, when it changes a roll; once the fight is on
 * the box shows only on a row still marked, so it can be cleared before a
 * re-roll. The swap is the other way round: there is no order to change until
 * the fight starts (MYDND-404).
 */
export function EncounterRow({
  c,
  encounter,
  status,
  acting,
  looking,
  narrow,
  busy,
  vitalsLoading,
  conditionNotes,
  allConditions,
  onLook,
  onInit,
  onRoll,
  onSwap,
  onSurprised,
  onHpSet,
  onDamage,
  onHeal,
  onToggleCondition,
  onSetConcentration,
  onAddTimer,
  onRemoveTimer,
  onLegendary,
  onRemove,
}: {
  c: Combatant
  /** The whole fight, for the swap and the timers. */
  encounter: EncounterState
  status: ResolvedCombatantStatus
  acting: boolean
  looking: boolean
  narrow: boolean
  busy: boolean
  vitalsLoading: boolean
  conditionNotes: ReadonlyMap<string, ConditionRow>
  allConditions: readonly string[]
  onLook: () => void
  onInit: (value: number | null) => void
  onRoll: () => void
  onSwap: (otherId: string) => void
  onSurprised: (surprised: boolean) => void
  onHpSet: (hp: number) => void
  /** `critical` is offered only for a PC dying at 0 (MYDND-396): two death-save failures. */
  onDamage: (amount: number, critical?: boolean) => Promise<boolean>
  onHeal: (amount: number) => Promise<boolean>
  onToggleCondition: (name: string) => void
  onSetConcentration: (spell: string | null) => Promise<boolean>
  onAddTimer: (timer: NewTimer) => Promise<boolean>
  onRemoveTimer: (id: string) => void
  onLegendary: (change: (l: LegendaryPools) => LegendaryPools) => void
  onRemove: () => void
}) {
  const { combatants, started } = encounter
  const link = useRouteLink()

  // Local HP draft synced to external updates during render (avoids set-state-in-effect).
  const [hpDraft, setHpDraft] = useState(String(status.hp))
  const [prevHp, setPrevHp] = useState(status.hp)
  if (prevHp !== status.hp) {
    setPrevHp(status.hp)
    setHpDraft(String(status.hp))
  }

  const shownInit = c.initiative === null ? '' : String(c.initiative)
  const [initDraft, setInitDraft] = useState(shownInit)
  const [prevInit, setPrevInit] = useState(shownInit)
  if (prevInit !== shownInit) {
    setPrevInit(shownInit)
    setInitDraft(shownInit)
  }

  const [amount, setAmount] = useState('')
  const [critical, setCritical] = useState(false)
  const [editingConc, setEditingConc] = useState(false)
  const [concDraft, setConcDraft] = useState('')

  const statusLocked = busy || (c.kind === 'pc' && (vitalsLoading || status.unread !== null))
  const { ref: conditionRef, onKeyDown: onConditionKey, acted: conditionPicked } = useActingSelect(statusLocked)
  // Incapacitated, or at 0 hit points: Concentration cannot start (MYDND-501).
  const noConcentration = cannotConcentrate(status.conditions, status.down)
  const down = status.down
  const r = status.maxHp > 0 ? status.hp / status.maxHp : 1
  const tone = down ? 'down' : r <= 0.5 ? 'low' : r < 1 ? 'hurt' : 'full'
  const cls = [
    'bst-enc-row',
    acting ? 'bst-enc-row--acting' : '',
    looking && !acting ? 'bst-enc-row--looking' : '',
    down ? 'bst-enc-row--down' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const activeCondKeys = new Set(status.conditions.map(x => x.trim().toLowerCase()))
  const offeredConditions = allConditions.filter(name => !activeCondKeys.has(name))

  const parsedAmount = parseInt(amount, 10)
  const amountOk = Number.isFinite(parsedAmount) && parsedAmount > 0 && !statusLocked

  const commitHp = () => {
    const trimmed = hpDraft.trim()
    if (trimmed === '') {
      setHpDraft(String(status.hp))
      return
    }
    const next = Number(trimmed)
    if (!Number.isFinite(next)) {
      setHpDraft(String(status.hp))
      return
    }
    const clamped = Math.max(0, status.maxHp > 0 ? Math.min(status.maxHp, Math.floor(next)) : Math.floor(next))
    setHpDraft(String(clamped))
    if (clamped !== status.hp) onHpSet(clamped)
  }

  const commitInit = () => {
    const trimmed = initDraft.trim()
    const next = trimmed === '' ? null : Number(trimmed)
    if (next !== null && !Number.isFinite(next)) {
      setInitDraft(shownInit)
      return
    }
    if (next !== c.initiative) onInit(next)
  }

  // A PC dying at 0 hit points, read live from its vitals: the one row where
  // a critical changes anything (MYDND-396).
  const dying = status.synced && status.down && !status.dead

  const submitDamage = async () => {
    if (!amountOk) return
    const ok = await onDamage(parsedAmount, dying && critical)
    if (ok) {
      setAmount('')
      setCritical(false)
    }
  }

  const submitHeal = async () => {
    if (!amountOk) return
    const ok = await onHeal(parsedAmount)
    if (ok) setAmount('')
  }

  const submitConcentration = async () => {
    const spell = concDraft.trim()
    if (!spell || statusLocked || noConcentration) return
    const ok = await onSetConcentration(spell)
    if (ok) {
      setConcDraft('')
      setEditingConc(false)
    }
  }

  const kindLabel = down
    ? status.dead
      ? 'dead'
      : status.stable
        ? 'stable'
        : 'down'
    : c.kind === 'pc'
      ? status.unread !== null
        ? 'character · not read'
        : vitalsLoading
        ? 'reading vitals…'
        : status.synced
          ? 'character · synced'
          : 'character'
      : c.kind === 'monster'
        ? 'bestiary'
        : 'added by name'

  return (
    <li aria-current={acting ? 'step' : undefined} className={narrow ? `${cls} bst-enc-row--narrow` : cls}>
      <span className="bst-enc-init">
        <input
          type="number"
          value={initDraft}
          aria-label={`${c.name} initiative`}
          className="bst-input bst-enc-initbox"
          disabled={busy}
          onChange={e => setInitDraft(e.target.value)}
          onBlur={commitInit}
          onKeyDown={e => {
            if (e.key === 'Enter') commitInit()
          }}
        />
        {/* Re-rolls one combatant in the scene and writes the result back,
            which is why it is a button rather than a `Rollable`: a `Rollable`
            throws dice and tells nobody, and an initiative that is not stored
            is not an initiative. Typing over it still works. */}
        <button
          type="button"
          className="bst-plain bst-enc-roll"
          disabled={busy}
          aria-label={`Roll ${c.name} initiative`}
          title={`Roll initiative (${fmtMod(c.dexMod)}${c.surprised ? ', Disadvantage: surprised' : ''})`}
          onClick={onRoll}
        >
          <Icon name="dices" />
        </button>
      </span>
      <button type="button" className="bst-plain bst-enc-who" onClick={onLook} aria-pressed={looking}>
        <span aria-hidden="true" className={c.kind === 'pc' ? 'bst-enc-tile bst-enc-tile--pc' : 'bst-enc-tile'}>
          {c.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="bst-row-main">
          <span className="bst-row-name">{c.name}</span>
          <span className="bst-row-kind">{kindLabel}</span>
        </span>
      </button>
      {!narrow && <span className="bst-mono bst-enc-ac">{status.ac ?? '—'}</span>}
      {status.maxHp > 0 ? (
        <span className="bst-enc-hp">
          {!narrow && (
            <span className="bst-hp-bar">
              <span
                className={`bst-hp-fill bst-hp-fill--${tone === 'down' ? 'low' : tone}`}
                style={{ width: `${Math.max(0, Math.min(100, r * 100))}%` }}
              />
            </span>
          )}
          <input
            type="number"
            value={hpDraft}
            aria-label={`${c.name} hit points`}
            className={`bst-input bst-enc-hpbox bst-hp-value--${tone === 'down' ? 'low' : tone}`}
            disabled={statusLocked}
            onChange={e => setHpDraft(e.target.value)}
            onBlur={commitHp}
            onKeyDown={e => {
              if (e.key === 'Enter') commitHp()
            }}
          />
          <span className="bst-mono bst-muted bst-enc-max">
            / {status.maxHp}
            {status.tempHp > 0 ? ` +${status.tempHp}` : ''}
          </span>
        </span>
      ) : (
        // `healthState` answers `unknown` for a combatant with no maximum,
        // which an ad-hoc row legitimately has. Showing a 0/0 bar would be a
        // lie about a creature nobody statted.
        <span className="bst-note">{status.unread !== null ? 'HP not read' : 'no HP tracked'}</span>
      )}
      <button
        type="button"
        className="bst-plain bst-close bst-close--sm"
        disabled={busy}
        onClick={onRemove}
        aria-label={`Remove ${c.name}`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      <div className="bst-enc-sub">
        {status.unread !== null ? <ReadFailed error={status.unread} canvas /> : null}
        <div className="bst-enc-chips">
          {/* The 2024 word, which monster traits and actions ask about (MYDND-408). */}
          {!down && !status.dead && healthState(status) === 'bloodied' && <span className="bst-pchip">Bloodied</span>}
          {status.down && status.deathSaves && (
            <span className="bst-pchip bst-pchip--down">
              {status.dead
                ? status.deathCause
                  ? `Dead (${deathCauseLabel(status.deathCause)})`
                  : 'Dead'
                : status.stable
                  ? 'Stable'
                  : 'Dying'}{' '}
              · {status.deathSaves.successes}✓{' '}
              {status.deathSaves.failures}✗
            </span>
          )}
          {status.concentration && (
            <span className="bst-enc-chip bst-enc-chip--conc">
              <span>
                Conc: <strong>{status.concentration}</strong>
              </span>
              <button
                type="button"
                className="bst-plain bst-enc-chip-x"
                disabled={statusLocked}
                aria-label={`End concentration on ${status.concentration} for ${c.name}`}
                title="End concentration"
                onClick={() => void onSetConcentration(null)}
              >
                <Icon name="x" />
              </button>
            </span>
          )}
          {status.conditions.map(raw => {
            const label = conditionLabel(raw.trim().toLowerCase())
            const note = conditionNotes.get(nameKey(raw))
            return (
              <span key={raw} className="bst-enc-chip">
                {note ? (
                  <button
                    type="button"
                    className="bst-plain bst-enc-chip-link"
                    aria-label={`${label}, open in Conditions`}
                    title={`${label}: open in Conditions`}
                    {...link(catalogRowPath('/conditions', note.id), { back: 'Encounter' })}
                  >
                    {label}
                  </button>
                ) : (
                  <span>{label}</span>
                )}
                <button
                  type="button"
                  className="bst-plain bst-enc-chip-x"
                  disabled={statusLocked}
                  aria-label={`Clear ${label} on ${c.name}`}
                  title={`Clear ${label}`}
                  onClick={() => onToggleCondition(raw)}
                >
                  <Icon name="x" />
                </button>
              </span>
            )
          })}
          <TimerChips c={c} encounter={encounter} busy={busy} onRemove={onRemoveTimer} />
          {c.legendary && <LegendaryCounter name={c.name} legendary={c.legendary} onChange={onLegendary} />}
        </div>

        <div className="bst-enc-tools">
          {started && combatants.length > 1 && (
            <EncounterSwap c={c} combatants={combatants} busy={busy} onSwap={onSwap} />
          )}
          {/* Never `disabled`: that drops the keyboard's focus on every tick, and
              a click during a write is already ignored by `update`. */}
          {(!started || c.surprised) && (
            <label className="bst-check" title="Disadvantage on Initiative. Roll again if it was already rolled.">
              <input
                type="checkbox"
                className="bst-checkbox"
                checked={c.surprised}
                aria-label={`${c.name} surprised`}
                onChange={e => onSurprised(e.target.checked)}
              />
              <span>Surprised</span>
            </label>
          )}
          <select
            ref={conditionRef}
            aria-label={`Add condition for ${c.name}`}
            className="bst-select bst-enc-cond-select"
            value=""
            disabled={statusLocked || offeredConditions.length === 0}
            onKeyDown={onConditionKey}
            onChange={e => {
              if (!e.target.value) return
              conditionPicked()
              onToggleCondition(e.target.value)
            }}
          >
            <option value="">+ Condition</option>
            {offeredConditions.map(name => (
              <option key={name} value={name}>
                {conditionLabel(name)}
              </option>
            ))}
          </select>

          {editingConc ? (
            <span className="bst-enc-conc-edit">
              <input
                type="text"
                value={concDraft}
                aria-label={`Concentration spell for ${c.name}`}
                placeholder="Spell or effect…"
                className="bst-input bst-enc-conc-input"
                disabled={statusLocked}
                onChange={e => setConcDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') void submitConcentration()
                  if (e.key === 'Escape') {
                    setEditingConc(false)
                    setConcDraft('')
                  }
                }}
              />
              <button
                type="button"
                className="bst-plain bst-enc-mini-btn"
                disabled={statusLocked || noConcentration || concDraft.trim() === ''}
                aria-label={`Set concentration for ${c.name}`}
                onClick={() => void submitConcentration()}
              >
                Set
              </button>
              <button
                type="button"
                className="bst-plain bst-enc-mini-btn"
                onClick={() => {
                  setEditingConc(false)
                  setConcDraft('')
                }}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="bst-plain bst-enc-mini-btn"
              disabled={statusLocked || noConcentration}
              title={noConcentration ? 'Incapacitated: cannot concentrate' : undefined}
              aria-label={`Concentrate for ${c.name}`}
              onClick={() => {
                setConcDraft(status.concentration ?? '')
                setEditingConc(true)
              }}
            >
              Concentrate
            </button>
          )}
          {started && (
            <TimerForm c={c} combatants={combatants} active={timedNames(status.conditions, status.concentration)} busy={busy} onAdd={onAddTimer} />
          )}

          {status.maxHp > 0 && (
            <span className="bst-enc-dmg">
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={amount}
                placeholder="HP"
                aria-label={`Damage or heal amount for ${c.name}`}
                className="bst-input bst-enc-amt"
                disabled={statusLocked}
                onChange={e => setAmount(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') void submitDamage()
                }}
              />
              <button
                type="button"
                className="bst-plain bst-hpctl-btn bst-hpctl-btn--dmg bst-enc-hp-btn"
                disabled={!amountOk}
                aria-label={`Damage ${c.name}`}
                onClick={() => void submitDamage()}
              >
                Damage
              </button>
              {dying && (
                <label className="bst-check">
                  <input
                    type="checkbox"
                    className="bst-checkbox"
                    checked={critical}
                    disabled={statusLocked}
                    aria-label={`Critical hit on ${c.name}`}
                    onChange={e => setCritical(e.target.checked)}
                  />
                  <span>Crit</span>
                </label>
              )}
              <button
                type="button"
                className="bst-plain bst-hpctl-btn bst-hpctl-btn--heal bst-enc-hp-btn"
                disabled={!amountOk}
                aria-label={`Heal ${c.name}`}
                onClick={() => void submitHeal()}
              >
                Heal
              </button>
            </span>
          )}
        </div>
      </div>
    </li>
  )
}
