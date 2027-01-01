import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

import { containTab, focusFirstButton, Icon, useFocusReturn, useGo, useMenu, useOpenSettings, useRouteLink } from '../../platform/host'
import { ownerPath, PHONE_TABS, sectionOf, type ResolvedSection } from '../../platform'

export { NARROW_NAV_WIDTH } from './railState'

/** The sheet More opens: the sections after the first four, and Settings. */
const MORE = 'more'

/** How long a closing sheet waits for its animation before it unmounts anyway. */
const CLOSE_FALLBACK_MS = 400

/**
 * The phone's nav, at 760px and under (MYDND-122, MYDND-337): a tab per
 * section, the first four of the user's menu, and More.
 *
 * - **A section of one page is a tab that goes there** (Home, Heroes).
 * - **Any other opens a sheet** that slides up from behind the tab bar, listing
 *   its pages: the current one marked, and the page last open in it, so going
 *   back is one tap more than the chip strip it replaced, never a search.
 * - **More opens the same sheet** with the sections that have no tab and
 *   Settings; with none left (the SRD edition's default) it goes straight to
 *   Settings.
 *
 * The sheet and its scrim are `absolute` against `.my-dnd-vault`, never the
 * window, and the sheet is not a native `<dialog>`: `showModal()` would lift it
 * out of the pane and make all of Obsidian inert. It holds Tab with
 * `containTab`, closes on Escape, the scrim or its tab, and hands focus back to
 * that tab. It stays mounted until its closing animation ends; where nothing
 * animates (jsdom), it goes at once.
 */
export function TabBar({ pathname }: { pathname: string }) {
  const go = useGo()
  const openSettings = useOpenSettings()
  const sections = useMenu()
  const tabs = sections.slice(0, PHONE_TABS)
  const rest = sections.slice(PHONE_TABS)
  const current = sectionOf(sections, pathname)

  // What the sheet shows (a section id, or More), and whether it is going.
  const [sheet, setSheet] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const opener = useRef<HTMLButtonElement | null>(null)
  // The page last open in each section, written after each route change and
  // read when a sheet draws, so a section remembers where the user was.
  const lastIn = useRef<Record<string, string>>({})
  const [lastOpen, setLastOpen] = useState<Record<string, string>>({})

  useEffect(() => {
    const owner = ownerPath(pathname, sections)
    if (!current || !owner || lastIn.current[current.id] === owner) return
    lastIn.current = { ...lastIn.current, [current.id]: owner }
  }, [current, pathname, sections])

  useFocusReturn(sheet !== null && !closing, opener)
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const finishClose = () => {
    window.clearTimeout(closeTimer.current)
    setSheet(null)
    setClosing(false)
  }

  const close = () => {
    if (sheet === null || closing) return
    const el = sheetRef.current
    const animation = el ? el.ownerDocument.defaultView?.getComputedStyle(el).animationName : ''
    // Nothing animates it (jsdom, or a theme that drops the keyframes): go now.
    if (!animation || animation === 'none') return finishClose()
    // It stays mounted while it slides away, with focus still in it, so
    // `useFocusReturn` sees nothing lost: hand focus back now.
    if (el?.contains(el.ownerDocument.activeElement)) opener.current?.focus()
    setClosing(true)
    closeTimer.current = window.setTimeout(finishClose, CLOSE_FALLBACK_MS)
  }

  const open = (id: string, trigger: HTMLButtonElement) => {
    window.clearTimeout(closeTimer.current)
    opener.current = trigger
    // Read once, as the sheet opens: what to mark as "last open".
    setLastOpen({ ...lastIn.current })
    // Another tab's sheet swaps its content in place, without sliding down and up.
    setSheet(id)
    setClosing(false)
  }

  const onTab = (id: string, evt: MouseEvent<HTMLButtonElement>, single?: string) => {
    if (single) {
      finishClose()
      go(single, evt)
      return
    }
    if (sheet === id && !closing) close()
    else open(id, evt.currentTarget)
  }

  const onMore = (evt: MouseEvent<HTMLButtonElement>) => {
    if (rest.length === 0) {
      finishClose()
      openSettings?.()
      if (!openSettings) go('/settings', evt)
      return
    }
    onTab(MORE, evt)
  }

  const onSheetKey = (evt: KeyboardEvent<HTMLElement>) => {
    if (evt.key === 'Escape') close()
    containTab(evt)
  }

  const shownSection = sheet && sheet !== MORE ? sections.find(s => s.id === sheet) : undefined
  // The sheet's section left the menu while it was open (an edit in Settings): nothing to show.
  const sheetBody: ReactNode =
    sheet === MORE ? (
      <>
        {rest.map(s => (
          <SheetSection key={s.id} section={s} pathname={pathname} lastOpen={lastOpen[s.id]} onPick={finishClose} />
        ))}
        <section className="nav-sheet__section">
          <h2 className="nav-sheet__title">Vault</h2>
          <div className="nav-sheet__grid">
            <button
              type="button"
              className="nav-sheet__item"
              onClick={() => {
                finishClose()
                openSettings?.()
              }}
            >
              <span>Settings</span>
            </button>
          </div>
        </section>
      </>
    ) : shownSection ? (
      <SheetSection section={shownSection} pathname={pathname} lastOpen={lastOpen[shownSection.id]} onPick={finishClose} />
    ) : null

  // A tab is lit for the sheet it has open, else for the section of the page.
  const lit = sheet !== null && !closing ? sheet : current ? (tabs.includes(current) ? current.id : MORE) : pathname === '/settings' ? MORE : null
  const moreOpens = rest.length > 0

  return (
    <>
      {sheet !== null && (
        <div aria-hidden="true" className={`nav-scrim nav-scrim--sheet${closing ? ' nav-scrim--closing' : ''}`} onClick={close} />
      )}
      {sheet !== null && sheetBody && (
        <div
          // An inline ref runs on every render: focus moves in only while the
          // sheet is opening, never as it closes, when focus has gone back.
          ref={el => {
            sheetRef.current = el
            if (el && !closing && !el.contains(el.ownerDocument.activeElement)) focusFirstButton(el)
          }}
          role="dialog"
          aria-modal="true"
          aria-label={sheet === MORE ? 'More' : (shownSection?.name ?? '')}
          // A press on the sheet's background lands here rather than on
          // `<body>`, so Escape and Tab still reach `onSheetKey`.
          tabIndex={-1}
          onKeyDown={onSheetKey}
          onAnimationEnd={evt => {
            if (closing && evt.target === evt.currentTarget) finishClose()
          }}
          className={`nav-sheet${closing ? ' nav-sheet--closing' : ''}`}
        >
          <span aria-hidden="true" className="nav-sheet__handle" />
          {sheetBody}
        </div>
      )}
      <nav aria-label="Sections" className="nav-tabs">
        {tabs.map(s => {
          const single = s.pages.length === 1 ? s.pages[0].path : undefined
          const on = lit === s.id
          return (
            <button
              key={s.id}
              type="button"
              onClick={evt => onTab(s.id, evt, single)}
              aria-current={single && on ? 'page' : undefined}
              aria-haspopup={single ? undefined : 'dialog'}
              aria-expanded={single ? undefined : sheet === s.id && !closing}
              className={on ? 'nav-tab-active' : 'nav-tab'}
            >
              <TabIcon name={s.icon} on={on} />
              <span className="nav-tab__label">{s.name}</span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={onMore}
          aria-haspopup={moreOpens ? 'dialog' : undefined}
          aria-expanded={moreOpens ? sheet === MORE && !closing : undefined}
          className={lit === MORE ? 'nav-tab-active' : 'nav-tab'}
        >
          <TabIcon name={moreOpens ? 'layout-grid' : 'settings'} on={lit === MORE} />
          <span className="nav-tab__label">{moreOpens ? 'More' : 'Settings'}</span>
        </button>
      </nav>
    </>
  )
}

function TabIcon({ name, on }: { name: string; on: boolean }) {
  return (
    <span className={`flex h-7 w-13 items-center justify-center rounded-full ${on ? 'bg-interactive-accent text-on-accent' : ''}`}>
      <Icon name={name} className="flex" />
    </span>
  )
}

/** One section's pages in a sheet: two columns, the current page and the last one open marked. */
function SheetSection({
  section,
  pathname,
  lastOpen,
  onPick,
}: {
  section: ResolvedSection
  pathname: string
  lastOpen: string | undefined
  onPick: () => void
}) {
  const link = useRouteLink()
  const owner = ownerPath(pathname, [section])
  return (
    <section className="nav-sheet__section">
      <h2 className="nav-sheet__title">{section.name}</h2>
      <div className="nav-sheet__grid">
        {section.pages.map(d => {
          const { onClick, ...rest } = link(d.path)
          const here = owner === d.path
          const last = !here && lastOpen === d.path
          return (
            <button
              key={d.path}
              type="button"
              {...rest}
              onClick={evt => {
                onPick()
                onClick(evt)
              }}
              aria-current={here ? 'page' : undefined}
              className={`nav-sheet__item${here ? ' nav-sheet__item--here' : ''}${last ? ' nav-sheet__item--last' : ''}`}
            >
              <span>{d.label}</span>
              {last ? <span className="nav-sheet__last">last open</span> : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}
