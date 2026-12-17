import { useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useRouteLink, Icon, focusFirstButton, useOpenSettings, usePopup } from '../../platform/host'
import { PLUGIN_TITLE } from '../../platform'
import { HeaderSearch } from '../../search/host'
import { RailToggle } from './NavRail'
import { useBuilderKinds } from './context'
import { VaultMark } from './VaultMark'
import type { AccountHost } from '../../platform/host'

/**
 * What the bar's menu can do about the web build is `AccountHost`
 * (`platform/ui/accountHost.ts`, MYDND-131). The plugin supplies it from its
 * `WebSyncAccount`; a host without one — the page tests — gets a bar with no
 * menu button. `email` is read when the menu opens, never on a timer: it comes
 * out of `SecretStorage`, so reading it costs no request (ADR 0009).
 */
export type { AccountHost }

/**
 * The plugin's bar (MYDND-131): the web build's (`web/WebBar.tsx`) brought into
 * the pane. ≡ folds the nav rail or opens it as a drawer (MYDND-337), the mark
 * and the name are one link to Home, and the menu holds the plugin's side of
 * web sync — who is signed in, Sync, Settings, Sign out. The pages are in the
 * rail, not the bar, since MYDND-337 retired the bar's nav row.
 *
 * It is not `WebBar`, and the two share only the mark. `WebBar` lives outside
 * `.my-dnd-vault`, is styled by `theme.css` and counts the change log, which
 * the plugin does not have. This one is inside the root, so its look is
 * `styles/frame.css`'s `.app-bar` block, which copies `theme.css`'s numbers.
 *
 * The vault search sits between the name and the menu on every page but Home
 * (MYDND-334), a search button at 760px and under.
 *
 * `narrow` comes from the frame, which measures the row under the bar: the
 * bar spans the same width, so the two agree on which side of the line they are.
 */
export function AppBar({
  narrow,
  account,
  onSearchOpen,
}: {
  narrow: boolean
  account?: AccountHost
  /** The bar's search opened or closed its results: the frame dims the page under them. */
  onSearchOpen?: (open: boolean) => void
}) {
  const link = useRouteLink()
  const { pathname } = useLocation()
  const builderKinds = useBuilderKinds()
  const [email, setEmail] = useState<string | null>(null)
  const { open, toggle, close, rootRef, triggerRef } = usePopup()

  const onMenuButton = () => {
    // Read here rather than in an effect: a sign-in in the settings tab shows
    // the next time the menu opens.
    if (!open) setEmail(account?.email() ?? null)
    toggle()
  }

  const openSettings = useOpenSettings()
  const act = (run: () => void) => () => {
    close()
    run()
  }

  return (
    <header className="app-bar">
      <RailToggle className="app-bar__button" />
      <button type="button" className="app-bar__home" {...link('/')}>
        <VaultMark className="app-bar__mark" />
        <span className="app-bar__name">{PLUGIN_TITLE}</span>
      </button>
      {/* The space that pushes the search and the menu right. */}
      <div className="app-bar__nav" />
      {/* Board B of the search canvas (MYDND-334), on every page but Home, which is the search. */}
      {pathname === '/' ? null : <HeaderSearch narrow={narrow} builderKinds={builderKinds} onOpenChange={onSearchOpen} />}

      {account && (
        <div ref={rootRef} className="app-bar__menu-slot">
          <button
            ref={triggerRef}
            type="button"
            className="app-bar__button"
            aria-expanded={open}
            aria-label="Web sync and account"
            onClick={onMenuButton}
          >
            <Icon name="cloud" className="app-bar__icon" />
          </button>

          {open && (
            <div ref={focusFirstButton} role="group" aria-label="Web sync and account" className="app-menu">
              <div className="app-menu__who">
                {email ? (
                  <>
                    <span>Signed in to the web as</span>
                    <span>{email}</span>
                  </>
                ) : (
                  <>
                    <span>Not signed in to the web</span>
                    <span>Sign in under Settings to sync.</span>
                  </>
                )}
              </div>
              <hr />
              {email && (
                <button type="button" className="app-menu__item" onClick={act(account.sync)}>
                  <Icon name="refresh-cw" className="app-bar__icon" />
                  Sync with the web
                </button>
              )}
              {/* Sync & web in the settings modal (MYDND-357): the same rows as Obsidian's tab. */}
              <button
                type="button"
                className="app-menu__item"
                onClick={act(openSettings ? () => openSettings('connections:sync') : account.openSettings)}
              >
                <Icon name="settings" className="app-bar__icon" />
                Settings
              </button>
              {email && (
                <>
                  <hr />
                  <button
                    type="button"
                    className="app-menu__item app-menu__item--danger"
                    onClick={act(account.signOut)}
                  >
                    <Icon name="log-out" className="app-bar__icon" />
                    Sign out
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </header>
  )
}
