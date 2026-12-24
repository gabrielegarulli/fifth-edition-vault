// The rail's state (MYDND-337), shared by the frame that draws the rail and the
// bar that toggles it: the plugin's `AppBar` inside `App`, or the web build's
// `WebBar`, which is portalled outside it. `DomainProviders` mounts it above both.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'

import { useDeviceStore } from '../../platform/host'

/**
 * At this pane width and under, the nav is the tab bar along the bottom
 * (MYDND-122). Measured on the pane, never the screen: an Obsidian pane is
 * narrow on a wide monitor. 760px takes in a tablet held upright.
 */
export const NARROW_NAV_WIDTH = 760

/** The expanded rail's width, and the slim one's: `styles/frame.css` draws them. */
export const RAIL_EXPANDED_WIDTH = 220
export const RAIL_SLIM_WIDTH = 54

/**
 * The widest page threshold, `DETAIL_BESIDE_WIDTH` on Items, Magic Items, the
 * Bestiary and Spells: `<main>` at this width puts the open row beside the list.
 */
const WIDEST_PAGE_STEP = 1280

/**
 * What the Vault look takes from `<main>` beside a rail: its sheet's right
 * margin (`styles/vault-look.css`). Counted under every look, so the rail does
 * not move when the look changes.
 */
const VAULT_LOOK_GUTTER = 16

/**
 * The pane width the rail is expanded from: `<main>` keeps 1280px beside it,
 * so the expanded rail never takes away a layout a page had without it.
 * Without the gutter, the Vault look's open row covered the list from 1500 to
 * 1515px, and sat beside it on either side of that (MYDND-444).
 * Below, the rail is slim, which may cost a page its layout in the 54px just
 * above one of its own steps; that was agreed over a rail that came and went
 * every few dozen pixels of a drag (MYDND-337).
 */
export const RAIL_WIDE_FROM = WIDEST_PAGE_STEP + RAIL_EXPANDED_WIDTH + VAULT_LOOK_GUTTER

/** Which nav the pane's width calls for: the tab bar, the slim rail, or the rail that can expand. */
export type RailBand = 'phone' | 'slim' | 'wide'

/**
 * The band for a pane `width` wide. **Unmeasured is wide**: `width` is 0 under
 * jsdom and on the first frame, and wide draws every page as a link, which is
 * what the frame tests drive.
 */
export function railBand(width: number): RailBand {
  if (width === 0) return 'wide'
  if (width <= NARROW_NAV_WIDTH) return 'phone'
  return width >= RAIL_WIDE_FROM ? 'wide' : 'slim'
}

/** The rail as drawn: expanded or slim, or none at all on a phone. */
export type RailMode = 'expanded' | 'slim' | 'none'

export interface RailState {
  band: RailBand
  setBand: (band: RailBand) => void
  /** The rail is slim on a wide pane: the ≡ button's choice, remembered on this device. */
  collapsed: boolean
  /** The expanded rail as a drawer over the page, from ≡ on a slim pane. */
  drawer: boolean
  /** What ≡ does in this band: collapse or expand the rail, or open or close the drawer. */
  toggle: () => void
  closeDrawer: () => void
  /** The section ids folded in the expanded rail, remembered on this device. */
  folded: ReadonlySet<string>
  toggleFold: (id: string) => void
  /** The ≡ button, so focus can go back to it when the drawer closes. */
  toggleRef: RefObject<HTMLButtonElement | null>
}

/** The mode the rail is drawn in, from its band and the ≡ choice. */
export const railMode = (band: RailBand, collapsed: boolean): RailMode =>
  band === 'phone' ? 'none' : band === 'wide' && !collapsed ? 'expanded' : 'slim'

/** The key this device keeps the rail under. */
const RAIL_KEY = 'my-dnd-vault:rail'

interface RailPrefs {
  collapsed: boolean
  folded: string[]
}

function readPrefs(stored: unknown): RailPrefs {
  const raw = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {}
  return {
    collapsed: raw.collapsed === true,
    folded: Array.isArray(raw.folded) ? raw.folded.filter((id): id is string => typeof id === 'string') : [],
  }
}

const RailContext = createContext<RailState | null>(null)

export function RailProvider({ children }: { children: ReactNode }) {
  const device = useDeviceStore()
  const [prefs, setPrefs] = useState<RailPrefs>(() => readPrefs(device.get(RAIL_KEY)))
  const [band, setBand] = useState<RailBand>('wide')
  const [drawer, setDrawer] = useState(false)
  const toggleRef = useRef<HTMLButtonElement | null>(null)

  const save = useCallback(
    (patch: Partial<RailPrefs>) =>
      setPrefs(current => {
        const next = { ...current, ...patch }
        device.set(RAIL_KEY, next)
        return next
      }),
    [device],
  )

  const toggle = useCallback(() => {
    if (band === 'wide') save({ collapsed: !prefs.collapsed })
    else setDrawer(open => !open)
  }, [band, prefs.collapsed, save])

  const closeDrawer = useCallback(() => setDrawer(false), [])

  const toggleFold = useCallback(
    (id: string) => save({ folded: prefs.folded.includes(id) ? prefs.folded.filter(f => f !== id) : [...prefs.folded, id] }),
    [prefs.folded, save],
  )

  const changeBand = useCallback((next: RailBand) => {
    setBand(next)
    // The drawer belongs to the slim band; a pane widened or narrowed past it closes it.
    if (next !== 'slim') setDrawer(false)
  }, [])

  const value = useMemo<RailState>(
    () => ({
      band,
      setBand: changeBand,
      collapsed: prefs.collapsed,
      drawer,
      toggle,
      closeDrawer,
      folded: new Set(prefs.folded),
      toggleFold,
      toggleRef,
    }),
    [band, changeBand, prefs, drawer, toggle, closeDrawer, toggleFold],
  )
  return <RailContext.Provider value={value}>{children}</RailContext.Provider>
}

/** The rail's state. `DomainProviders` mounts its provider, so every host that draws `App` has one. */
export function useRail(): RailState {
  const rail = useContext(RailContext)
  if (!rail) throw new Error('useRail needs a RailProvider: mount App inside DomainProviders')
  return rail
}
