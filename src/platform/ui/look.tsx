// The look in React (MYDND-357): the provider over the host's store, the scope
// that puts it on the page, and the hooks pages read their own settings with.
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'

import {
  DEFAULT_LOOK,
  LOOK_CLASSES,
  lookClasses,
  lookVars,
  patchPage,
  type ColorScheme,
  type LookSettings,
  type PageSettings,
  type PagesSettings,
} from '../model/look'
import { resolveMenu, type MenuSettings, type ResolvedSection } from '../model/menu'
import { useDestinations } from './hostPages'

/** The look and every page's settings, as the host holds them. */
export interface LookState {
  look: LookSettings
  pages: PagesSettings
  /**
   * The user's menu (MYDND-337), or absent for the default one. Beside the
   * look because it is kept the same way: `data.json`, or a player's browser.
   */
  menu?: MenuSettings
}

/**
 * Where the look is kept, which the host chooses: the plugin's `data.json`,
 * or a browser's `localStorage` on the web build, where each player has their
 * own. The store is the host's, so every open tab reads one copy and hears
 * every change, the Obsidian settings tab's included.
 */
// Function properties, not methods: `useSyncExternalStore(host.subscribe,
// host.get)` passes them unbound, which the directory's typed lint refuses
// for a method (`unbound-method`).
export interface LookHost {
  get: () => LookState
  subscribe: (listener: () => void) => () => void
  setLook: (patch: Partial<LookSettings>) => void
  setPage: (route: string, patch: Partial<PageSettings>) => void
  /** The menu the user built, or `undefined` to go back to the default (MYDND-337). */
  setMenu: (menu: MenuSettings | undefined) => void
  /** The whole look and pages at once: an import, or Reset. A state without `menu` keeps the menu. */
  replace: (state: LookState) => void
  /** Picks an image in the vault for an icon, by path; the plugin's only. */
  pickImage?: (title: string) => Promise<string | null>
}

/** A look kept in memory: the test harness's, and any mount whose host has none. */
export function memoryLookHost(initial: Partial<LookState> = {}): LookHost {
  let state: LookState = { look: initial.look ?? DEFAULT_LOOK, pages: initial.pages ?? {}, menu: initial.menu }
  const listeners = new Set<() => void>()
  const set = (next: LookState) => {
    state = next
    for (const l of listeners) l()
  }
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setLook: patch => set({ ...state, look: { ...state.look, ...patch } }),
    setPage: (route, patch) => set({ ...state, pages: withPage(state.pages, route, patch) }),
    setMenu: menu => set({ ...state, menu }),
    replace: next => set({ ...next, menu: 'menu' in next ? next.menu : state.menu }),
  }
}

/** `pages` with one page patched, and dropped when nothing is left on it. */
export function withPage(pages: PagesSettings, route: string, patch: Partial<PageSettings>): PagesSettings {
  const page = patchPage(pages[route], patch)
  const next = { ...pages }
  if (Object.keys(page).length) next[route] = page
  else delete next[route]
  return next
}

const LookContext = createContext<LookHost | null>(null)
const fallbackHost = memoryLookHost()

export function LookProvider({ host, children }: { host?: LookHost; children: ReactNode }) {
  return <LookContext.Provider value={host ?? fallbackHost}>{children}</LookContext.Provider>
}

/** The look, every page's settings, and the host that changes them. Re-renders on every change. */
export function useLook(): LookState & { host: LookHost } {
  const host = useContext(LookContext) ?? fallbackHost
  const state = useSyncExternalStore(host.subscribe, host.get)
  return { ...state, host }
}

/**
 * The menu every nav draws (MYDND-337): the user's, or the default, resolved
 * against the pages this host has. A new array only when the stored menu changes.
 */
export function useMenu(): ResolvedSection[] {
  const { menu } = useLook()
  const destinations = useDestinations()
  return useMemo(() => resolveMenu(menu, { destinations }), [menu, destinations])
}

/**
 * Light or dark, as the `body` of `doc` says, followed live: Obsidian's, a
 * popout window's, or the web build's, whose `theme.css` puts the same classes
 * on its `body`. Dark before the box is mounted, and with no class at all.
 */
function useBodyScheme(doc: Document | null): ColorScheme {
  const read = useCallback((): ColorScheme => (doc?.body.classList.contains('theme-light') ? 'light' : 'dark'), [doc])
  const subscribe = useCallback(
    (listener: () => void) => {
      const body = doc?.body
      if (!body) return () => {}
      const observer = new MutationObserver(listener)
      observer.observe(body, { attributes: true, attributeFilter: ['class'] })
      return () => observer.disconnect()
    },
    [doc],
  )
  return useSyncExternalStore(subscribe, read)
}

const SchemeContext = createContext<ColorScheme>('dark')

/** Light or dark, inside a `LookScope`: what the settings measure a colour in. */
export const useColorScheme = (): ColorScheme => useContext(SchemeContext)

/** The route the scope is drawing: what a page's own settings are keyed by. */
const RouteContext = createContext<string | null>(null)

/** This page's settings and their setter, or `null` outside a `LookScope` (a page mounted on its own in a test). */
export function usePageSettings(): { route: string; page: PageSettings; set: (patch: Partial<PageSettings>) => void } | null {
  const route = useContext(RouteContext)
  const { pages, host } = useLook()
  const set = useCallback((patch: Partial<PageSettings>) => route && host.setPage(route, patch), [host, route])
  return route ? { route, page: pages[route] ?? {}, set } : null
}

/**
 * Puts the look on the page (MYDND-357): its classes on the plugin's root, so
 * the theme reaches the frame and the bar as the Vault look always did, and
 * its colours as custom properties on a box around everything, which the
 * stylesheet reads through `var(--look-…, <built-in>)` where each is drawn.
 *
 * The box is `display: contents`, so it lays nothing out: the frame's flex
 * column still sees the bar and `<main>` as its own children. The classes are
 * set in a layout effect, before paint, and taken off on unmount.
 */
export function LookScope({ route, children }: { route: string; children: ReactNode }) {
  const { look, pages } = useLook()
  // State, not a ref: the scheme follows the document the box lands in.
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const scheme = useBodyScheme(box?.ownerDocument ?? null)
  const classes = lookClasses(look)
  const classKey = classes.join(' ')

  useLayoutEffect(() => {
    const root = box?.closest('.my-dnd-vault')
    if (!root) return
    root.classList.remove(...LOOK_CLASSES)
    if (classKey) root.classList.add(...classKey.split(' '))
    return () => root.classList.remove(...LOOK_CLASSES)
  }, [box, classKey])

  const vars = useMemo(() => lookVars(look, scheme, pages[route]?.accent), [look, scheme, pages, route])
  return (
    <RouteContext.Provider value={route}>
      <SchemeContext.Provider value={scheme}>
        <div ref={setBox} className="my-dnd-vault__look" style={vars}>
          {children}
        </div>
      </SchemeContext.Provider>
    </RouteContext.Provider>
  )
}

/**
 * Remembers a facet's ticked values on its page while "Remember filters" is
 * on (MYDND-357): what `useFacetSet(id)` reads its first selection from and
 * writes each change to. `null` outside a scope, or with remembering off.
 */
export function useRememberedFilter(id: string | undefined): { initial: readonly string[]; save: (values: string[]) => void } | null {
  const { host } = useLook()
  const settings = usePageSettings()
  const route = settings?.route
  const remember = !!id && !!settings?.page.rememberFilters
  const filters = settings?.page.filters
  // What was remembered when the page opened: the first selection only.
  const [initial] = useState<readonly string[]>(() => (remember && id ? (filters?.[id] ?? []) : []))
  return useMemo(
    () =>
      remember && id && route
        ? {
            initial,
            // The host's filters as they are now, not as last drawn: "Clear
            // filters" clears every facet in one click, with no render between
            // two saves, and each would put the others back (MYDND-460).
            save: (values: string[]) =>
              host.setPage(route, { filters: { ...host.get().pages[route]?.filters, [id]: values } }),
          }
        : null,
    [remember, id, route, host, initial],
  )
}
