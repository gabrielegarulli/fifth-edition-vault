// The menu (MYDND-337): the sections every nav draws, which the user builds in
// Settings › Menu. Pure: the rail, the phone's tabs and the builder all read it.
import {
  CHARACTER_SHEET_PREFIX,
  DESTINATIONS,
  NAV_GROUP_LABELS,
  NOTE_BUILDER_PREFIX,
  NOTE_EDIT_PREFIX,
  destinationFor,
  type Destination,
  type NavGroup,
} from './routes'

/**
 * One section as `data.json` keeps it: a name, a Lucide icon and the paths of
 * its pages, in order. The id is only what the builder keys a section by; a
 * section is found by what it holds.
 */
export interface MenuSection {
  id: string
  name: string
  icon: string
  pages: string[]
}

/** The menu as stored. Absent means the default, which follows the edition. */
export type MenuSettings = MenuSection[]

/** A section with its pages looked up: what a nav draws. */
export interface ResolvedSection {
  id: string
  name: string
  icon: string
  pages: Destination[]
}

/**
 * Settings is never in the menu. It sits in the rail's footer and under the
 * phone's More, so no menu a user builds can lose the page that edits it.
 */
export const SETTINGS_PATH = '/settings'

/** The icons a section can take, in the order the builder cycles through them. */
export const MENU_ICONS: readonly string[] = [
  'home',
  'book-open',
  'users',
  'swords',
  'hammer',
  'star',
  'bookmark',
  'flag',
  'map',
  'scroll',
  'shield',
  'sparkles',
  'compass',
  'folder',
]

const GROUP_ICONS: Record<NavGroup, string> = {
  home: 'home',
  library: 'book-open',
  heroes: 'users',
  table: 'swords',
  workshop: 'hammer',
  world: 'map',
  vault: 'settings',
}

/** The groups the default menu is made of, in order. Vault is Settings, which is no section. */
const DEFAULT_GROUPS: readonly NavGroup[] = ['home', 'library', 'heroes', 'table', 'workshop', 'world']

/** Where a page the menu does not place goes: a section of its own, last. */
export const UNPLACED_ID = 'unplaced'
const UNPLACED_NAME = 'More pages'
const UNPLACED_ICON = 'layout-grid'

/** The section name a blank one is drawn with. */
export const UNTITLED = 'Untitled'

/** The longest a stored name is kept; the builder's field says the same. */
export const MENU_NAME_MAX = 40
/** The most sections a stored menu is read with. */
const MENU_SECTIONS_MAX = 24

/**
 * Today's groups as a menu (MYDND-122): Home, Library, Heroes, Table, Workshop,
 * World. A group with no page is left out, so the SRD edition has no Workshop
 * and only a host with a page for it has World.
 */
export function defaultMenu(destinations: readonly Destination[] = DESTINATIONS): MenuSettings {
  return DEFAULT_GROUPS.map(group => ({
    id: group,
    name: NAV_GROUP_LABELS[group],
    icon: GROUP_ICONS[group],
    pages: destinations.filter(d => d.group === group).map(d => d.path),
  })).filter(s => s.pages.length > 0)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The menu `data.json` (or a browser) holds, made safe to draw. Anything that
 * is not a list of sections is no menu, so the default. A section that is not
 * an object is dropped; a page path is kept once, in its first section. Paths
 * no destination has are kept: the SRD edition reads a full edition's menu, and
 * a page added back later should land where it was put.
 */
export function mergeMenu(stored: unknown): MenuSettings | undefined {
  if (!Array.isArray(stored)) return undefined
  const seenIds = new Set<string>()
  const seenPages = new Set<string>()
  const menu: MenuSettings = []
  for (const raw of stored.slice(0, MENU_SECTIONS_MAX)) {
    if (!isRecord(raw)) continue
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : nextSectionId(menu)
    if (seenIds.has(id)) id = nextSectionId(menu)
    seenIds.add(id)
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, MENU_NAME_MAX) : ''
    const icon = typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : 'star'
    const pages: string[] = []
    for (const p of Array.isArray(raw.pages) ? raw.pages : []) {
      if (typeof p !== 'string' || !p.startsWith('/') || p === SETTINGS_PATH || seenPages.has(p)) continue
      seenPages.add(p)
      pages.push(p)
    }
    menu.push({ id, name, icon, pages })
  }
  return menu
}

/**
 * The sections a nav draws. Each path becomes its destination, and one this
 * edition lacks is skipped. **Every page is reachable**: one the menu does not
 * place goes in "More pages", last, so a page added in a later version shows up
 * in a menu built before it. An empty section is not drawn unless `keepEmpty`,
 * which is the builder's view, where an empty section is where pages go next.
 */
export function resolveMenu(
  menu: MenuSettings | undefined,
  { destinations = DESTINATIONS, keepEmpty = false }: { destinations?: readonly Destination[]; keepEmpty?: boolean } = {},
): ResolvedSection[] {
  const byPath = new Map(destinations.map(d => [d.path, d]))
  const placed = new Set<string>()
  const sections: ResolvedSection[] = (menu ?? defaultMenu(destinations)).map(s => {
    const pages: Destination[] = []
    for (const path of s.pages) {
      const d = byPath.get(path)
      if (!d || placed.has(path)) continue
      placed.add(path)
      pages.push(d)
    }
    return { id: s.id, name: s.name.trim() || UNTITLED, icon: s.icon, pages }
  })
  const unplaced = destinations.filter(d => d.path !== SETTINGS_PATH && !placed.has(d.path))
  if (unplaced.length) {
    const home = sections.find(s => s.id === UNPLACED_ID)
    if (home) home.pages.push(...unplaced)
    else sections.push({ id: UNPLACED_ID, name: UNPLACED_NAME, icon: UNPLACED_ICON, pages: unplaced })
  }
  return keepEmpty ? sections : sections.filter(s => s.pages.length > 0)
}

/** A resolved menu back in the stored shape: what the builder saves after an edit. */
export const toMenuSettings = (sections: readonly ResolvedSection[]): MenuSettings =>
  sections.map(s => ({ id: s.id, name: s.name, icon: s.icon, pages: s.pages.map(d => d.path) }))

/**
 * The page a route is filed under. A sheet, the builder and a conversion are
 * the roster's; a note builder is the Library's, filed with Spells (as
 * the groups filed it). A page only the host has is in `sections` and in no
 * list here. `undefined` is a route nothing claims.
 */
export function ownerPath(pathname: string, sections: readonly ResolvedSection[] = []): string | undefined {
  if (destinationFor(pathname) || sections.some(s => s.pages.some(d => d.path === pathname))) return pathname
  if (pathname.startsWith(CHARACTER_SHEET_PREFIX)) return '/characters'
  if (pathname.startsWith(NOTE_BUILDER_PREFIX) || pathname.startsWith(NOTE_EDIT_PREFIX)) return '/spells'
  return undefined
}

/** The section a route is in, or `undefined` when no section holds it (Settings, a path nothing claims). */
export function sectionOf(sections: readonly ResolvedSection[], pathname: string): ResolvedSection | undefined {
  const owner = ownerPath(pathname, sections)
  return owner ? sections.find(s => s.pages.some(d => d.path === owner)) : undefined
}

/** How many sections are the phone's tabs; More is the fifth. */
export const PHONE_TABS = 4

/** An id no section of `menu` has: `section-1`, `section-2`, … */
export function nextSectionId(menu: readonly { id: string }[]): string {
  const ids = new Set(menu.map(s => s.id))
  let n = 1
  while (ids.has(`section-${n}`)) n++
  return `section-${n}`
}

/** A new, empty section at the end. */
export function addSection(menu: MenuSettings): MenuSettings {
  const added = { id: nextSectionId(menu), name: 'New section', icon: 'star', pages: [] }
  // More pages, the catch-all, stays last: a new section goes above it.
  const at = menu.at(-1)?.id === UNPLACED_ID ? menu.length - 1 : menu.length
  return [...menu.slice(0, at), added, ...menu.slice(at)]
}

/** One section changed in place. */
export function updateSection(menu: MenuSettings, id: string, patch: Partial<Pick<MenuSection, 'name' | 'icon'>>): MenuSettings {
  return menu.map(s => (s.id === id ? { ...s, ...patch, name: (patch.name ?? s.name).slice(0, MENU_NAME_MAX) } : s))
}

/** The icon after this one in `MENU_ICONS`, for the builder's icon button. */
export function nextIcon(icon: string): string {
  const at = MENU_ICONS.indexOf(icon)
  return MENU_ICONS[(at + 1) % MENU_ICONS.length]
}

/** A section moved to `to`, clamped to the list. */
export function moveSection(menu: MenuSettings, id: string, to: number): MenuSettings {
  const from = menu.findIndex(s => s.id === id)
  if (from < 0) return menu
  const next = menu.filter(s => s.id !== id)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, menu[from])
  return next
}

/**
 * A section deleted. Its pages go to the first section left, so deleting never
 * hides a page; the last section cannot be deleted.
 */
export function removeSection(menu: MenuSettings, id: string): MenuSettings {
  const gone = menu.find(s => s.id === id)
  const rest = menu.filter(s => s.id !== id)
  if (!gone || rest.length === 0) return menu
  return rest.map((s, i) => (i === 0 ? { ...s, pages: [...s.pages, ...gone.pages] } : s))
}

/**
 * A page moved into section `to`, before `before`, or at the end when `before`
 * is null or not in that section. Moving a page onto itself changes nothing.
 */
export function movePage(menu: MenuSettings, path: string, to: string, before: string | null = null): MenuSettings {
  if (path === before || !menu.some(s => s.id === to)) return menu
  return menu.map(s => {
    const pages = s.pages.filter(p => p !== path)
    if (s.id !== to) return { ...s, pages }
    const at = before ? pages.indexOf(before) : -1
    if (at < 0) pages.push(path)
    else pages.splice(at, 0, path)
    return { ...s, pages }
  })
}

/** A page one step up or down inside its section. */
export function nudgePage(menu: MenuSettings, path: string, by: -1 | 1): MenuSettings {
  return menu.map(s => {
    const at = s.pages.indexOf(path)
    const to = at + by
    if (at < 0 || to < 0 || to >= s.pages.length) return s
    const pages = s.pages.slice()
    ;[pages[at], pages[to]] = [pages[to], pages[at]]
    return { ...s, pages }
  })
}

/** A page moved to the end of the section before or after its own. */
export function shiftPage(menu: MenuSettings, path: string, by: -1 | 1): MenuSettings {
  const from = menu.findIndex(s => s.pages.includes(path))
  const to = menu[from + by]
  return from < 0 || !to ? menu : movePage(menu, path, to.id)
}
