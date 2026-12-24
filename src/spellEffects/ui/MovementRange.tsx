import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Notice } from 'obsidian'

import { useRollsOff } from '../../dice/host'
import { useObsidian } from '../../platform/host'
import type { EffectiveMovement } from '../model/movement'
import { canAim } from '../obsidian/bridge'
import { clearMovementRange, showMovementRange } from '../obsidian/movementOverlay'

/**
 * Character movement range context for the character sheet (MYDND-320).
 *
 * Keeps `StatGrid` (Combat tab) and `DefencesTab` (Senses and movement) sharing
 * one active highlight state: clicking Walk or Fly highlights reachable squares
 * on the open Atlas VTT scene, clicking again or pressing Escape or moving the
 * token clears it. Without Atlas installed (including the web build) or under
 * `<NoRolls>`, every speed stays plain read-only text.
 */
export interface MovementRangeContextValue {
  movement: EffectiveMovement
  activeMode: string | null
  toggle: (mode: string, sheetDoc?: Document | null) => void
}

const MovementRangeContext = createContext<MovementRangeContextValue | null>(null)

export function MovementRangeProvider({
  character,
  movement,
  children,
}: {
  character: { name?: string; notePath?: string }
  movement: EffectiveMovement
  children: ReactNode
}) {
  const app = useObsidian()
  const [activeMode, setActiveMode] = useState<string | null>(null)
  const ownedRef = useRef(false)
  /** What the highlight on the map was drawn for, so a change to it takes the highlight down. */
  const shownRef = useRef<{ mode: string; speed: number; prone: boolean } | null>(null)

  useEffect(() => {
    return () => {
      if (ownedRef.current) {
        ownedRef.current = false
        clearMovementRange()
      }
    }
  }, [])

  // A condition, a benefit or Wild Shape changed the speed under a highlight:
  // the cells on the map are no longer this character's, so they go.
  useEffect(() => {
    const shown = shownRef.current
    if (!shown || !ownedRef.current) return
    if ((movement.speeds[shown.mode] ?? 0) !== shown.speed || movement.prone !== shown.prone) clearMovementRange()
  }, [movement])

  const toggle = useCallback(
    (rawMode: string, sheetDoc?: Document | null) => {
      const mode = rawMode.trim().toLowerCase()
      if (!mode) return
      if (activeMode === mode) {
        clearMovementRange()
        return
      }
      const speed = movement.speeds[mode] ?? 0
      if (speed <= 0) {
        clearMovementRange()
        const reason = movement.limitedBy.length > 0 ? ` (${movement.limitedBy.join(', ')})` : ''
        new Notice(`${character.name ?? 'This character'} has 0 ft ${mode} speed${reason}.`)
        return
      }
      const outcome = showMovementRange(app, character, {
        mode,
        speed,
        prone: movement.prone,
        includeDash: true,
        sheetDocument: sheetDoc ?? null,
        onClear: () => {
          ownedRef.current = false
          shownRef.current = null
          setActiveMode(cur => (cur === mode ? null : cur))
        },
      })
      if (outcome.kind === 'shown') {
        ownedRef.current = true
        shownRef.current = { mode, speed, prone: movement.prone }
        setActiveMode(mode)
        if (outcome.result.truncated) new Notice(`${modeTitle(mode)} range is too large to show in full; the nearest part is highlighted.`)
      } else if (outcome.kind === 'no-caster') {
        new Notice(`${character.name ?? 'This character'} has no token on this map.`)
      } else if (outcome.kind === 'none') {
        new Notice('Open an Atlas map to highlight movement range.')
      } else {
        new Notice(`${character.name ?? 'This character'} has 0 ft ${mode} speed.`)
      }
    },
    [activeMode, app, character, movement],
  )

  const value = useMemo<MovementRangeContextValue>(
    () => ({ movement, activeMode, toggle }),
    [movement, activeMode, toggle],
  )

  return <MovementRangeContext.Provider value={value}>{children}</MovementRangeContext.Provider>
}

export const useMovementRange = (): MovementRangeContextValue | null => useContext(MovementRangeContext)

const modeTitle = (mode: string, label?: string): string =>
  label ?? (mode.length > 0 ? mode.charAt(0).toUpperCase() + mode.slice(1) : 'Walk')

/**
 * A movement speed value on the sheet: interactive button when Atlas VTT is
 * installed and the sheet is live; plain text otherwise (web build, no Atlas,
 * or conversion review).
 */
export function MovementSpeed({
  mode,
  speed,
  label,
}: {
  mode: string
  speed: number
  /** Mode name shown beside the number (e.g. "Walk", "Fly"). Omit for bare "30 ft" in StatGrid. */
  label?: string
}) {
  const app = useObsidian()
  const off = useRollsOff()
  const ctx = useMovementRange()
  const key = mode.trim().toLowerCase()
  const shown = ctx?.movement.speeds[key] ?? speed

  if (off || !ctx || !canAim(app)) {
    return label ? (
      <span className="text-normal">
        {label} <span className="font-mono">{shown} ft</span>
      </span>
    ) : (
      <>{shown} ft</>
    )
  }

  const pressed = ctx.activeMode === key
  const name = modeTitle(key, label)
  const notes = [
    ctx.movement.prone ? 'Prone (crawling, or half your Speed to stand)' : null,
    ...ctx.movement.limitedBy.filter(c => c.trim().toLowerCase() !== 'prone'),
  ].filter(Boolean)
  const rangeText = shown > 0 ? `${shown} ft, Dash ${shown * 2} ft` : '0 ft'
  const title = pressed
    ? `Hide ${name} movement range on Atlas VTT (Esc)`
    : `Highlight ${name} movement range on Atlas VTT (${rangeText}${notes.length > 0 ? ` · ${notes.join(', ')}` : ''})`

  return (
    <button
      type="button"
      className="speed-chip"
      aria-pressed={pressed}
      aria-label={`${name} ${shown} ft`}
      title={title}
      onClick={e => ctx.toggle(key, e.currentTarget.ownerDocument)}
    >
      {label ? (
        <>
          {label} <span className="font-mono">{shown} ft</span>
        </>
      ) : (
        `${shown} ft`
      )}
    </button>
  )
}

/** Compact multi-mode speed readout for the sheet's StatGrid (Walk + any Fly/Swim/Climb/Burrow). */
export function MovementSpeedCell({
  walk,
  speeds,
}: {
  walk?: number | null
  speeds?: Readonly<Record<string, number>> | null
}) {
  const movement = useMovementRange()?.movement
  const walkSpeed = movement?.speeds.walk ?? walk ?? undefined
  const extra = Object.entries(movement?.speeds ?? speeds ?? {}).filter(
    ([mode, v]) => mode !== 'walk' && (v > 0 || Boolean(movement && movement.limitedBy.length > 0)),
  )
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-1">
      {typeof walkSpeed === 'number' ? <MovementSpeed mode="walk" speed={walkSpeed} /> : null}
      {extra.map(([mode, v]) => (
        <MovementSpeed key={mode} mode={mode} speed={v} label={modeTitle(mode)} />
      ))}
    </span>
  )
}
