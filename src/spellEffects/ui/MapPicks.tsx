// A sheet's click still owed by the map, and what closing the sheet does to it.

import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'

/** Hands over how to stop the pick or placement a button has just started. */
export type AwaitPick = (stop: () => void) => void

const MapPicksContext = createContext<AwaitPick>(() => undefined)

/**
 * Closing a sheet cancels the cast, strike or push it left waiting for a click
 * (MYDND-463): without it the next click on the map cast the spell and spent the
 * slot, from a sheet nobody could see. A pane that moves on to another
 * character's sheet has closed the first, hence `sheet`.
 *
 * Here and not in each button, so a row that a filter hides does not cancel.
 *
 * **`outlived` is a sheet on Atlas's own card** (ADR 0011). An unpinned card
 * closes as Ctrl is let go, or at the first press outside it, which is the very
 * click being waited for. So its picks go on, and Escape stops them.
 */
export function MapPicksProvider({ sheet, outlived = false, children }: { sheet: string | null; outlived?: boolean; children: ReactNode }) {
  const pending = useRef<(() => void) | null>(null)
  const awaitPick = useCallback<AwaitPick>(stop => {
    pending.current = stop
  }, [])

  useEffect(
    () => () => {
      if (outlived) return
      pending.current?.()
      pending.current = null
    },
    [sheet, outlived],
  )

  return <MapPicksContext.Provider value={awaitPick}>{children}</MapPicksContext.Provider>
}

export const useAwaitPick = (): AwaitPick => useContext(MapPicksContext)
