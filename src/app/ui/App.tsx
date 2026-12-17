import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import {
  BUILDER_EDIT_PREFIX,
  BUILDER_NEW_PATH,
  CHARACTER_SHEET_PREFIX,
  CONVERT_PREFIX,
  destinationFor,
  NOTE_BUILDER_PREFIX,
  NOTE_EDIT_PREFIX,
} from '../../platform'
import { CharactersPage, CharacterSheetPage } from '../../characters/host'
import { CharacterBuilderPage } from '../../builder/host'
import { CharacterConvertPage } from '../../ddbConvert/host'
import {
  BackgroundsPage,
  ClassesPage,
  ConditionsPage,
  OptionalFeaturesPage,
  LanguagesPage,
  FeatsPage,
  ItemsPage,
  MagicItemsPage,
  MonstersPage,
  SpeciesPage,
  SpellsPage,
} from '../../catalogs/host'
import { GmEncounterPage, GmLogPage, GmNotesPage, GmPartyPage, GmShopPage } from '../../gm/host'
import HomePage from './HomePage'
import { LookScope, SettingsOpenerContext, useElementWidth, useLook, useMenu, useOpenSettings } from '../../platform/host'
import { SettingsModal } from './settings/SettingsModal'
import { AppBar, type AccountHost } from './AppBar'
import { BlazeBackground } from './BlazeBackground'
import { TabBar } from './NarrowNav'
import { NavRail, RailDrawer } from './NavRail'
import { railBand, railMode, useRail } from './railState'
import { useNoteBuilder } from './context'

/**
 * The frame, and the route dispatch.
 *
 * `apps/vault/src/App.jsx` dispatches on a cascade of `pathname === '…'` checks
 * rather than `<Routes>`/`<Route>`, and that is still what happens here — the
 * cascade is now a lookup in `PAGES`, which is the same decision with the
 * comparisons factored out. It reads a pathname and does not care that there is
 * no URL behind it; `MemoryRouter` (see `view.tsx`) supplies the history.
 *
 * The layout: the bar across the top, then a row of the nav rail (MYDND-337)
 * and `<main>`, then the phone's tab bar. The pane *is* the viewport, and
 * Obsidian's own chrome is already around it. Colours come from Obsidian's CSS
 * variables via Tailwind.
 *
 * **`<main>` no longer scrolls.** It did after Phase 0, which is right for a page
 * read top to bottom and wrong for a catalog: scrolling 1785 spells would carry
 * the filters off the top of the pane. It is now a flex column that clips, and
 * each page scrolls the region it wants to with `.my-dnd-vault__scroll` — a
 * catalog's rail and its shelves, say, each on its own. Nothing
 * positions against the window either way, which is the invariant that matters.
 */
const PAGES: Record<string, ComponentType> = {
  '/': HomePage,
  '/spells': SpellsPage,
  '/feats': FeatsPage,
  '/items': ItemsPage,
  '/magic-items': MagicItemsPage,
  '/monsters': MonstersPage,
  '/classes': ClassesPage,
  '/species': SpeciesPage,
  '/backgrounds': BackgroundsPage,
  '/conditions': ConditionsPage,
  '/optional-features': OptionalFeaturesPage,
  '/languages': LanguagesPage,
  '/characters': CharactersPage,
  [BUILDER_NEW_PATH]: CharacterBuilderPage,
  // Settings is a modal over the pane since MYDND-357; the route opens it.
  '/settings': SettingsRoute,
  '/gm/party': GmPartyPage,
  '/gm/encounter': GmEncounterPage,
  '/gm/shop': GmShopPage,
  '/gm/log': GmLogPage,
  '/gm/notes': GmNotesPage,
  ...({}),
}

/**
 * `navInHeader`: the host draws its own bar, with the ≡ toggle in it, so the
 * frame draws none. The web build passes it. The plugin does not, and the frame draws
 * `AppBar` (MYDND-131), whose menu acts through `account`.
 *
 * The look (MYDND-357) is the host's, read through `useLook`: the embers, the
 * theme and the colours, put on the page by `LookScope`. The frame also owns
 * the settings modal, which any page opens through `useOpenSettings`.
 */
export function App({ navInHeader = false, account }: { navInHeader?: boolean; account?: AccountHost }) {
  const { pathname } = useLocation()
  const { look } = useLook()
  // `null` closed; a section's id, or `''` for the first, open.
  const [settings, setSettings] = useState<string | null>(null)
  const openSettings = useCallback((section?: string) => setSettings(section ?? ''), [])
  const closeSettings = useCallback(() => setSettings(null), [])
  // Going to another page closes it: a link in a section leads somewhere, and
  // the modal left over the page it led to would hide it. Not the hop through
  // `/settings` and back, which is how the route opens it. Set while rendering,
  // React's way to follow a change of a value, not in an effect.
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    if (settings !== null && lastPath !== '/settings' && pathname !== '/settings') setSettings(null)
  }
  const destination = destinationFor(pathname)
  // The pane's width, not the screen's (MYDND-122), measured on the row that
  // holds the rail and `<main>`: `<main>` is narrower by the rail, so measuring
  // it would let the rail decide its own band. Unmeasured (jsdom, the first
  // frame) is 0, which is wide.
  const [bodyRef, width] = useElementWidth<HTMLDivElement>()
  const band = railBand(width)
  const narrow = band === 'phone'
  const rail = useRail()
  const mode = railMode(band, rail.collapsed)
  const sections = useMenu()
  const { setBand } = rail
  useEffect(() => setBand(band), [band, setBand])
  // The bar's search has its results open (MYDND-334): the page dims under them.
  const [searching, setSearching] = useState(false)
  // The exact-match table first, then the one parameterised route. A character
  // sheet is addressed by its note's *path* — characters are identified by
  // frontmatter and may live anywhere, so there is no folder to make a slug
  // unique against. The page reads the pathname itself; see its own note on why
  // not `useParams`.
  // The builder's edit route and the conversion review share the sheet's
  // prefix, so they are matched first. Both editions have the review: it takes
  // a saved file where it cannot fetch (MYDND-257).
  const Page =
    PAGES[pathname] ??
    (pathname.startsWith(BUILDER_EDIT_PREFIX)
      ? CharacterBuilderPage
      : pathname.startsWith(CONVERT_PREFIX)
        ? CharacterConvertPage
        : pathname.startsWith(CHARACTER_SHEET_PREFIX)
        ? CharacterSheetPage
        : pathname.startsWith(NOTE_BUILDER_PREFIX) || pathname.startsWith(NOTE_EDIT_PREFIX)
        ? NoteBuilderRoute
        : undefined)

  return (
    <SettingsOpenerContext.Provider value={openSettings}>
    <LookScope route={pathname}>
      {look.embers ? <BlazeBackground /> : null}
      {/* Each slot keeps its place when the layout flips, so `<main>` and the
          page inside it are never remounted by a resize: the rail's slot is
          empty on a phone, never gone. */}
      {navInHeader ? null : <AppBar narrow={narrow} account={account} onSearchOpen={setSearching} />}
      <div ref={bodyRef} className={mode === 'none' ? 'my-dnd-vault__body' : 'my-dnd-vault__body my-dnd-vault__body--rail'}>
      {mode === 'none' ? null : <NavRail sections={sections} pathname={pathname} mode={mode} placement="docked" />}
      <main className={searching ? 'my-dnd-vault__main my-dnd-vault__main--searching' : 'my-dnd-vault__main'}>
        {Page ? (
          <Page />
        ) : destination ? (
          <Stub label={destination.label} path={destination.path} phase={destination.phase} />
        ) : (
          <NotFound pathname={pathname} />
        )}
        {searching ? <div aria-hidden="true" className="vs vs-scrim vs-in-scrim" /> : null}
      </main>
      </div>
      {band === 'slim' ? <RailDrawer sections={sections} pathname={pathname} /> : null}
      {narrow && <TabBar pathname={pathname} />}
      {settings !== null ? <SettingsModal section={settings || null} onClose={closeSettings} /> : null}
    </LookScope>
    </SettingsOpenerContext.Provider>
  )
}

/**
 * `/settings`, which the nav, a link or a saved tab names: it opens the modal
 * and steps back off the route to the page it was opened from, or Home, so
 * closing it leaves the page it covered.
 */
function SettingsRoute() {
  const open = useOpenSettings()
  const navigate = useNavigate()
  const { key } = useLocation()
  // Once: StrictMode runs a mount's effect twice, and a second `navigate(-1)`
  // would leave the page the nav was pressed on as well.
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    open?.()
    // Back to the page the nav was pressed on; a tab that opened here goes Home.
    if (key === 'default') void navigate('/', { replace: true })
    else void navigate(-1)
  }, [open, navigate, key])
  return null
}

/**
 * The fallback for a destination with no page.
 *
 * **Nothing reaches it today** — every one of `DESTINATIONS`' entries has a
 * `PAGES` key since MYDND-14 dropped `/map`, which was the last stub. It stays
 * because the alternative for a destination added ahead of its page is
 * `NotFound`, and "nothing here" is the wrong sentence for a tile the nav drew.
 */
function Stub({ label, path, phase }: { label: string; path: string; phase: number }) {
  return (
    <div className="my-dnd-vault__scroll p-4">
      <h1 className="text-ui-larger font-bold text-normal">{label}</h1>
      <p className="mt-1 text-muted">
        <code>{path}</code> — arrives in phase {phase}.
      </p>
    </div>
  )
}

/**
 * `/homebrew/new/<kind>` and `/homebrew/edit/<kind>` (MYDND-272): the plugin's
 * note builders (MYDND-233), drawn by the
 * slot rather than imported, so the web build, which renders this same `App`,
 * never bundles one. Where the host has none, a sentence (ADR 0014).
 */
function NoteBuilderRoute() {
  const render = useNoteBuilder()
  if (render) return <>{render()}</>
  return (
    <div className="my-dnd-vault__scroll p-4">
      <h1 className="text-ui-larger font-bold text-normal">Only in Obsidian</h1>
      <p className="mt-1 text-muted">The note builders write into your vault, so they are in the Obsidian plugin only.</p>
    </div>
  )
}

function NotFound({ pathname }: { pathname: string }) {
  return (
    <div className="my-dnd-vault__scroll p-4">
      <h1 className="text-ui-larger font-bold text-normal">Nothing here</h1>
      <p className="mt-1 text-muted">
        No destination matches <code>{pathname}</code>.
      </p>
    </div>
  )
}
