import { useState, type KeyboardEvent, type MouseEvent } from 'react'

import { containTab, focusFirstButton, Icon, useFocusReturn, useOpenSettings, usePopup, useRouteLink } from '../../platform/host'
import { ownerPath, type ResolvedSection } from '../../platform'
import { useRail } from './railState'

/** The settings modal's section for the menu builder (MYDND-337). */
export const MENU_SETTINGS_SECTION = 'look:menu'

/** A flyout with more pages than this lays them out in two columns, as the More sheet does. */
const FLYOUT_COLUMNS_FROM = 7

/**
 * The menu down the left of the pane (MYDND-337), over 760px. It replaced
 * `MainNav`, the one-line row whose pages went under More, so every page is
 * one click away at every width.
 *
 * - **Expanded**: each section a heading that folds, its pages under it with
 *   their icons; a section of one page is that page's link.
 * - **Slim**: an icon per section. A section of one page is its link; any other
 *   opens a flyout of its pages, a disclosure built on `usePopup` (MYDND-166),
 *   never an ARIA menu.
 *
 * Settings is in the footer, never a section, so no menu can lose it; Edit menu
 * opens the builder. `onLeave` runs before a link or the footer acts: the
 * drawer closes itself with it.
 */
export function NavRail({
  sections,
  pathname,
  mode,
  placement,
  onLeave,
}: {
  sections: readonly ResolvedSection[]
  pathname: string
  mode: 'expanded' | 'slim'
  /** Docked beside `<main>`, or in the drawer over it: the Vault look puts only the docked one on its chrome. */
  placement: 'docked' | 'drawer'
  onLeave?: () => void
}) {
  const openSettings = useOpenSettings()
  const current = ownerPath(pathname, sections)
  const settings = (section?: string) => () => {
    onLeave?.()
    openSettings?.(section)
  }

  return (
    <nav aria-label="Menu" className={`nav-rail nav-rail--${mode} nav-rail--${placement}`}>
      <div className="nav-rail__body">
        {sections.map(section =>
          mode === 'slim' ? (
            <SlimSection key={section.id} section={section} current={current} />
          ) : (
            <ExpandedSection key={section.id} section={section} current={current} onLeave={onLeave} />
          ),
        )}
      </div>
      <div className="nav-rail__foot">
        <button
          type="button"
          className="nav-rail__item"
          aria-label={mode === 'slim' ? 'Settings' : undefined}
          title={mode === 'slim' ? 'Settings' : undefined}
          onClick={settings()}
        >
          <Icon name="settings" className="nav-rail__icon" />
          {mode === 'expanded' ? <span className="nav-rail__label">Settings</span> : null}
        </button>
        {mode === 'expanded' ? (
          <button type="button" className="nav-rail__item nav-rail__item--quiet" onClick={settings(MENU_SETTINGS_SECTION)}>
            <Icon name="list-plus" className="nav-rail__icon" />
            <span className="nav-rail__label">Edit menu</span>
          </button>
        ) : null}
      </div>
    </nav>
  )
}

/** A page's link: the pane's own navigation, so a pinned tab and a modified click open elsewhere. */
function PageLink({
  path,
  label,
  icon,
  current,
  className = 'nav-rail__item',
  iconOnly = false,
  onLeave,
}: {
  path: string
  label: string
  icon: string
  current: string | undefined
  className?: string
  iconOnly?: boolean
  onLeave?: () => void
}) {
  const link = useRouteLink()
  const { onClick, ...rest } = link(path)
  return (
    <button
      type="button"
      {...rest}
      onClick={(evt: MouseEvent) => {
        onLeave?.()
        onClick(evt)
      }}
      aria-current={current === path ? 'page' : undefined}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      className={className}
    >
      <Icon name={icon} className="nav-rail__icon" />
      {iconOnly ? null : <span className="nav-rail__label">{label}</span>}
    </button>
  )
}

function ExpandedSection({ section, current, onLeave }: { section: ResolvedSection; current: string | undefined; onLeave?: () => void }) {
  const { folded, toggleFold } = useRail()
  if (section.pages.length === 1) {
    const [only] = section.pages
    return <PageLink path={only.path} label={only.label} icon={section.icon} current={current} onLeave={onLeave} />
  }
  const open = !folded.has(section.id)
  return (
    <div className="nav-rail__section">
      <button type="button" className="nav-rail__head" aria-expanded={open} onClick={() => toggleFold(section.id)}>
        <Icon name={section.icon} className="nav-rail__icon" />
        <span className="nav-rail__label">{section.name}</span>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} className="nav-rail__chevron" />
      </button>
      {open
        ? section.pages.map(d => (
            <PageLink key={d.path} path={d.path} label={d.label} icon={d.icon} current={current} className="nav-rail__item nav-rail__item--page" onLeave={onLeave} />
          ))
        : null}
    </div>
  )
}

function SlimSection({ section, current }: { section: ResolvedSection; current: string | undefined }) {
  const { open, toggle, close, rootRef, triggerRef } = usePopup()
  // Beside its icon: the icon's offset in the rail, read as it opens, since the
  // flyout is placed against the rail and the rail's body may have scrolled.
  const [top, setTop] = useState(0)
  if (section.pages.length === 1) {
    const [only] = section.pages
    return <PageLink path={only.path} label={only.label} icon={section.icon} current={current} iconOnly />
  }
  const here = section.pages.some(d => d.path === current)
  return (
    <div ref={rootRef} className="nav-rail__slot">
      <button
        ref={triggerRef}
        type="button"
        className={`nav-rail__item${here ? ' nav-rail__item--here' : ''}`}
        aria-expanded={open}
        aria-label={section.name}
        title={section.name}
        onClick={evt => {
          const icon = evt.currentTarget.getBoundingClientRect()
          const rail = evt.currentTarget.closest('.nav-rail')?.getBoundingClientRect()
          setTop(rail ? Math.max(0, icon.top - rail.top - 8) : 0)
          toggle()
        }}
      >
        <Icon name={section.icon} className="nav-rail__icon" />
      </button>
      {open ? (
        <div
          ref={focusFirstButton}
          role="group"
          aria-label={section.name}
          className={`nav-flyout${section.pages.length >= FLYOUT_COLUMNS_FROM ? ' nav-flyout--wide' : ''}`}
          // Where the icon is, a runtime offset; it scrolls rather than run
          // past the foot of the rail, which the root clips.
          style={{ top, maxHeight: `calc(100% - ${top + 8}px)` }}
        >
          <p className="nav-flyout__title" aria-hidden="true">
            {section.name}
          </p>
          <div className="nav-flyout__grid">
            {section.pages.map(d => (
              <PageLink key={d.path} path={d.path} label={d.label} icon={d.icon} current={current} className="nav-flyout__item" onLeave={close} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * The expanded rail over the page, from ≡ on a slim pane. Modal, and not a
 * native `<dialog>`: `showModal()` would put it in the top layer against the
 * window and make all of Obsidian inert (frame invariant 4). The scrim and the
 * drawer are `absolute` against `.my-dnd-vault`; Tab is held by `containTab`,
 * as the More sheet holds it, and focus goes back to ≡ on closing.
 */
export function RailDrawer({ sections, pathname }: { sections: readonly ResolvedSection[]; pathname: string }) {
  const { drawer, closeDrawer, toggleRef } = useRail()
  useFocusReturn(drawer, toggleRef)
  if (!drawer) return null

  const onKey = (evt: KeyboardEvent<HTMLElement>) => {
    if (evt.key === 'Escape') closeDrawer()
    containTab(evt)
  }

  return (
    <>
      <div aria-hidden="true" className="nav-scrim" onClick={closeDrawer} />
      <div
        ref={focusFirstButton}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        // A press on its background keeps focus here, so Escape and Tab still reach it.
        tabIndex={-1}
        onKeyDown={onKey}
        className="nav-drawer"
      >
        <div className="nav-drawer__head">
          <button type="button" className="nav-rail__item" aria-label="Close the menu" onClick={closeDrawer}>
            <Icon name="x" className="nav-rail__icon" />
          </button>
        </div>
        <NavRail sections={sections} pathname={pathname} mode="expanded" placement="drawer" onLeave={closeDrawer} />
      </div>
    </>
  )
}

/**
 * The ≡ button, in the plugin's bar and in the web build's. On a wide pane it
 * folds the rail to slim and back, remembered on this device; on a slim pane it
 * opens the expanded rail as a drawer. A phone has the tab bar, so no button.
 */
export function RailToggle({ className, iconClassName = 'app-bar__icon' }: { className: string; iconClassName?: string }) {
  const { band, collapsed, drawer, toggle, toggleRef } = useRail()
  if (band === 'phone') return null
  const wide = band === 'wide'
  return (
    <button
      ref={toggleRef}
      type="button"
      className={className}
      aria-label={wide ? (collapsed ? 'Expand the menu' : 'Collapse the menu') : 'Open the menu'}
      aria-expanded={wide ? !collapsed : drawer}
      aria-haspopup={wide ? undefined : 'dialog'}
      onClick={toggle}
    >
      <Icon name="menu" className={iconClassName} />
    </button>
  )
}
