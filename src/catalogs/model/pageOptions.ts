// What each catalog page's own settings sheet offers (MYDND-357), and the sorts
// they apply. Pure, so the settings modal and the pages read one list.
import type { CatalogRow, PageLayout, PageSettings } from '../../platform'

export interface PageOption {
  key: string
  label: string
}

/**
 * What a page's sheet offers. Every catalog has the sorts, remembering its
 * filters and an accent; a page offers a layout only where it draws both, and
 * card fields only where its card has them to hide. **To give another page
 * a sheet option, add it here and read it on the page** through
 * `usePageView`; the sheet and the modal's Pages list draw from this.
 */
export interface PageOptions {
  layouts?: readonly PageLayout[]
  show?: readonly PageOption[]
  sorts: readonly PageOption[]
}

const SORTS: readonly PageOption[] = [
  { key: 'name', label: 'Name, A to Z' },
  { key: 'name-desc', label: 'Name, Z to A' },
  { key: 'source', label: 'Book, then name' },
]

const LAYOUTS: readonly PageLayout[] = ['adaptive', 'cards', 'compact']

export const PAGE_OPTIONS: Readonly<Record<string, PageOptions>> = {
  '/spells': {
    layouts: LAYOUTS,
    show: [
      { key: 'school', label: 'School icon' },
      { key: 'kind', label: 'Level and school line' },
      { key: 'facts', label: 'Casting time, range and duration' },
      { key: 'classes', label: 'Classes' },
      { key: 'components', label: 'Components (V S M)' },
    ],
    sorts: SORTS,
  },
  '/monsters': { layouts: LAYOUTS, sorts: SORTS },
  '/feats': { layouts: LAYOUTS, sorts: SORTS },
  '/items': { layouts: LAYOUTS, sorts: SORTS },
  '/magic-items': { layouts: LAYOUTS, sorts: SORTS },
  '/classes': { sorts: SORTS },
  '/species': { layouts: LAYOUTS, sorts: SORTS },
  '/backgrounds': { layouts: LAYOUTS, sorts: SORTS },
  '/conditions': { layouts: LAYOUTS, sorts: SORTS },
  '/optional-features': { layouts: LAYOUTS, sorts: SORTS },
  '/languages': { layouts: LAYOUTS, sorts: SORTS },
}

export const LAYOUT_LABELS: Record<PageLayout, string> = {
  adaptive: 'Adaptive',
  cards: 'Cards',
  compact: 'Compact rows',
}

/**
 * Rows in the page's chosen order, or as they came when it has none. Applied
 * within a shelf, after the page shelves them: the shelves themselves (spell
 * levels, feat kinds) are the page's own and stay in their order.
 */
export function sortRows<R extends CatalogRow>(rows: readonly R[], sort: string | undefined): R[] {
  const byName = (a: R, b: R) => a.name.localeCompare(b.name)
  switch (sort) {
    case 'name':
      return [...rows].sort(byName)
    case 'name-desc':
      return [...rows].sort((a, b) => byName(b, a))
    case 'source':
      return [...rows].sort((a, b) => (a.source ?? '').localeCompare(b.source ?? '') || byName(a, b))
    default:
      return [...rows]
  }
}

/** Whether a card shows `key`: every field does until the sheet turns one off. */
export const showsField = (page: PageSettings | undefined, key: string): boolean => !page?.show || page.show.includes(key)
