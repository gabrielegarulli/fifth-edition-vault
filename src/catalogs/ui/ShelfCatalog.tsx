// The frame shared by the three prose-first catalogs: Species, Backgrounds, Conditions.

import { useCallback, useRef, useState, type ReactNode } from 'react'

import type { CatalogRow, HiddenNote } from '../../platform'
import { useElementWidth } from '../../platform/host'
import { previewCount, shelfColumns } from '../model/featShelves'
import type { LoreShelf } from '../model/loreShelves'
import type { CatalogPageState } from './hooks/useCatalogPage'
import { ActiveFilters, FilterGroup, FilterMenu, type ActiveFilter } from './RailFilters'
import { HiddenNotes } from './HiddenNotes'
import { NewNoteButton } from './NewNoteButton'
import { PageSheetButton, usePageView } from './PageSheet'

/**
 * Species, Backgrounds and Conditions, drawn one way (MYDND-306).
 *
 * **This is a frame, and the lessons say the catalogs have none** — that is
 * about the six pages with a design canvas each, which left `CatalogShell` one
 * by one because each drew itself differently. These three have no canvas:
 * their substance is the note's prose, so a card is a name and a line, and the
 * open row is chips over the prose. Three copies of the Feats page's layout
 * would drift on exactly the parts that took a ticket each (the widths, the
 * overlay, the jump links), so they share this one. A page that gets a canvas
 * of its own leaves it, as the six left theirs.
 *
 * The layout is the Feats page's: a 320px rail (search first, then Sources and
 * the page's filters, then a jump link per shelf) beside shelves of cards that
 * show two rows until "Show all", and the open row beside them at
 * `DETAIL_BESIDE_WIDTH` or over them below it. Below `WIDE_WIDTH` it is one
 * column of rows grouped by shelf. Both widths are measured on the pane.
 *
 * **A lone shelf starts open.** With nothing beside it, "Show all 76" is a
 * click that buys nothing: Lore's backgrounds are all 2024 rules.
 */

/** Below this the rail and a shelf grid do not fit side by side. */
export const WIDE_WIDTH = 920
/** And below this the open row covers the shelves instead of sitting beside them. */
export const DETAIL_BESIDE_WIDTH = 1200

export interface ShelfCatalogProps<R extends CatalogRow> {
  /** The page's heading: `Species`. */
  title: string
  /** For the count and the empty filter state: `species`, `backgrounds`. */
  plural: string
  /** One note's noun, for `HiddenNotes`: `species`, `background`. */
  noun: string
  rows: readonly R[]
  hidden: readonly HiddenNote[]
  catalog: CatalogPageState<R>
  /** The filtered rows on their shelves, empty shelves included. */
  shelves: ReadonlyArray<{ shelf: LoreShelf; rows: R[] }>
  /** The rail's heading over the jump links: `Size`, `Rules`. */
  shelfNav: string
  activeFilters: readonly ActiveFilter[]
  /** The search's placeholder on a wide pane: `Search name or size`. */
  placeholder: string
  /** Sources and the page's own filters, under the search. */
  rail: ReactNode
  /** The narrow pane's filters, under its search. */
  narrowFilters?: ReactNode
  /** What to say when the vault has none at all. */
  empty: ReactNode
  /** A card's line under the name, and a narrow row's. */
  line: (row: R) => string
  /** Chips at the foot of a card. */
  tags?: (row: R) => readonly string[]
  /** A mark before a card's name, a narrow row's too: a condition's art (MYDND-357). */
  mark?: (row: R) => ReactNode
  detail: (row: R, onClose: () => void) => ReactNode
  /** A homebrew builder for this kind, if there is one. */
  newNote?: { kind: string; label: string }
}

export function ShelfCatalog<R extends CatalogRow>(props: ShelfCatalogProps<R>) {
  const { title, plural, noun, rows, hidden, catalog, shelfNav, activeFilters, rail, narrowFilters, empty, line, tags, mark, detail, newNote } = props
  // The page's own sheet (MYDND-357): its sort, within each shelf, and its layout.
  const view = usePageView()
  const shelves = props.shelves.map(s => ({ ...s, rows: view.sort(s.rows) }))

  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  // Unmeasured (0) reads as wide, so the first paint does not flash the narrow form.
  const wide = width === 0 || width >= WIDE_WIDTH
  const beside = width === 0 || width >= DETAIL_BESIDE_WIDTH

  const scroller = useRef<HTMLDivElement | null>(null)
  const [measureShelves, shelvesWidth] = useElementWidth<HTMLDivElement>()
  const scrollerRef = useCallback(
    (el: HTMLDivElement | null) => {
      scroller.current = el
      return measureShelves(el)
    },
    [measureShelves],
  )
  /** Scrolls the shelves' own box — never the window, never `scrollIntoView`. */
  const jumpTo = (id: string) => {
    const box = scroller.current
    const target = box?.querySelector<HTMLElement>(`[data-shelf="${id}"]`)
    if (!box || !target) return
    box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top
  }

  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const toggleShelf = (id: string) =>
    setOpen(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const filled = shelves.filter(s => s.rows.length > 0)
  const lone = filled.length === 1
  const columns = shelfColumns(shelvesWidth)
  const selected = rows.find(r => r.id === catalog.selectedId) ?? null
  // `aria-labelledby` is a space-separated list of ids, so a plural with a
  // space ("optional features", MYDND-330) would name two ids that do not
  // exist, and every shelf would lose its name.
  const id = (shelf: LoreShelf) => `shelf-${plural.replace(/\s+/g, '-')}-${shelf.id}`

  const search = (
    <input
      type="search"
      aria-label={`Search ${plural}`}
      value={catalog.searchInput}
      onChange={e => catalog.setSearchInput(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Escape') catalog.clearSearch()
      }}
      placeholder={wide ? props.placeholder : `Search ${plural}`}
      className="bst-search"
    />
  )
  const clear = catalog.hasActiveFilters ? (
    <button type="button" className="bst-plain bst-btn-ghost" onClick={catalog.clearFilters}>
      Clear filters
    </button>
  ) : null

  const body =
    rows.length === 0 ? (
      <div className="bst-empty">{empty}</div>
    ) : filled.length === 0 ? (
      <p className="bst-empty">
        <strong>{`No ${plural} match these filters`}</strong>
      </p>
    ) : null

  // Back sits where the eye is: over the open row (which covers the page below
  // `DETAIL_BESIDE_WIDTH`), or in the header with none open. Never both.
  const back = catalog.back ? <BackButton label={catalog.back.label} onBack={catalog.back.go} /> : null
  const opened = selected ? (
    <>
      {back ? <div className="bst-back-bar">{back}</div> : null}
      {detail(selected, () => catalog.select(null))}
    </>
  ) : null
  const headerBack = !selected && back ? <div className="bst-back-row">{back}</div> : null
  const newButton = (
    <>
      {newNote ? <NewNoteButton kind={newNote.kind} label={newNote.label} /> : null}
      <PageSheetButton label={title} />
    </>
  )

  return (
    <div ref={paneRef} className={view.layout === 'compact' ? 'bst bst--compact' : 'bst'}>
      {wide ? (
        <>
          <header className="bst-header">
            {headerBack}
            <div className="bst-titles">
              <h1 className="bst-title">{title}</h1>
              <span className="bst-count">{countLabel(catalog.filtered.length, rows.length, plural)}</span>
              {newButton}
            </div>
            <ActiveFilters filters={activeFilters} onClear={catalog.hasActiveFilters ? catalog.clearFilters : null} />
          </header>

          <div className="bst-body">
            <aside aria-label="Filters" className="my-dnd-vault__scroll bst-rail bst-rail--filters">
              {search}
              {rail}
              {props.shelves.length > 1 && (
                <FilterGroup title={shelfNav} className="bst-group--tight bst-group--levels">
                  <nav aria-label={shelfNav} className="bst-group bst-group--tight bst-group--levels">
                    {props.shelves.map(({ shelf, rows: onShelf }) => {
                      if (shelf.tone === 'none' && onShelf.length === 0) return null
                      return (
                        <button
                          key={shelf.id}
                          type="button"
                          disabled={onShelf.length === 0}
                          onClick={() => jumpTo(shelf.id)}
                          className="bst-plain bst-tier bst-tier--level"
                        >
                          <Dot shelf={shelf} />
                          <span className="bst-spacer">{shelf.label}</span>
                          <span className="bst-tier-count">{onShelf.length}</span>
                        </button>
                      )
                    })}
                  </nav>
                </FilterGroup>
              )}
            </aside>

            <div ref={scrollerRef} className="my-dnd-vault__scroll bst-shelves">
              <HiddenNotes hidden={hidden} noun={noun} />
              {body ??
                filled.map(({ shelf, rows: onShelf }) => {
                  const limit = previewCount(columns)
                  const isOpen = lone || open.has(shelf.id)
                  const shown = isOpen ? onShelf : onShelf.slice(0, limit)
                  return (
                    <section key={shelf.id} data-shelf={shelf.id} aria-labelledby={id(shelf)} className="bst-shelf">
                      <div className="bst-shelf-head">
                        <Dot shelf={shelf} large />
                        <h2 id={id(shelf)} className="bst-shelf-title">
                          {shelf.label}
                        </h2>
                        <span className="bst-shelf-when">{shelf.when}</span>
                        <span className="bst-spacer" />
                        {!lone && onShelf.length > limit && (
                          <button type="button" className="bst-plain bst-link" onClick={() => toggleShelf(shelf.id)}>
                            {isOpen ? 'Show fewer' : `Show all ${onShelf.length} →`}
                          </button>
                        )}
                      </div>
                      <div className="bst-cards" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                        {shown.map(row => (
                          <button
                            key={row.id}
                            type="button"
                            aria-pressed={row.id === catalog.selectedId}
                            onClick={() => catalog.select(row.id)}
                            className="bst-plain bst-card"
                          >
                            <span className="lk-card-head">
                              {mark?.(row)}
                              <span className="bst-card-name">{row.name}</span>
                            </span>
                            <span className="bst-feat-prereq">{line(row)}</span>
                            <CardTags tags={tags?.(row) ?? []} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )
                })}
            </div>

            {opened && beside && (
              <aside aria-label={selected?.name} className="bst-detail">
                {opened}
              </aside>
            )}
          </div>
        </>
      ) : (
        <>
          <header className="bst-header bst-header--narrow">
            {headerBack}
            <div className="bst-titles">
              <h1 className="bst-title">{title}</h1>
              <span className="bst-count">{catalog.filtered.length.toLocaleString('en-US')}</span>
              {newButton}
              <span className="bst-spacer" />
              {clear}
            </div>
            {rail || narrowFilters ? (
              <FilterMenu
                search={search}
                activeCount={activeFilters.length}
                activeFilters={activeFilters}
                onClear={catalog.hasActiveFilters ? catalog.clearFilters : null}
              >
                {rail}
                {narrowFilters}
              </FilterMenu>
            ) : (
              search
            )}
            {filled.length > 1 && (
              <nav aria-label={shelfNav} className="bst-chipnav">
                {filled.map(({ shelf }) => (
                  <button key={shelf.id} type="button" className="bst-plain bst-navchip" onClick={() => jumpTo(shelf.id)}>
                    <Dot shelf={shelf} small />
                    {shelf.label}
                  </button>
                ))}
              </nav>
            )}
          </header>

          <div ref={scrollerRef} className={view.layout === 'cards' ? 'my-dnd-vault__scroll bst-shelves bst-shelves--narrow' : 'my-dnd-vault__scroll'}>
            <HiddenNotes hidden={hidden} noun={noun} />
            {body ??
              (view.layout === 'cards'
                ? filled.map(({ shelf, rows: onShelf }) => (
                    <section key={shelf.id} data-shelf={shelf.id} aria-labelledby={id(shelf)} className="bst-shelf">
                      <div className="bst-shelf-head">
                        <Dot shelf={shelf} large />
                        <h2 id={id(shelf)} className="bst-shelf-title">
                          {shelf.label}
                        </h2>
                        <span className="bst-shelf-when">{shelf.when}</span>
                      </div>
                      <div className="bst-cards" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                        {onShelf.map(row => (
                          <button
                            key={row.id}
                            type="button"
                            aria-pressed={row.id === catalog.selectedId}
                            onClick={() => catalog.select(row.id)}
                            className="bst-plain bst-card"
                          >
                            <span className="lk-card-head">
                              {mark?.(row)}
                              <span className="bst-card-name">{row.name}</span>
                            </span>
                            <span className="bst-feat-prereq">{line(row)}</span>
                            <CardTags tags={tags?.(row) ?? []} />
                          </button>
                        ))}
                      </div>
                    </section>
                  ))
                : filled.map(({ shelf, rows: onShelf }) => (
                    <section key={shelf.id} data-shelf={shelf.id} aria-labelledby={id(shelf)}>
                      <h2 id={id(shelf)} className="bst-group-head">
                        <Dot shelf={shelf} />
                        {shelf.label}
                        <span className="bst-group-count">{onShelf.length}</span>
                      </h2>
                      {onShelf.map(row => (
                        <button
                          key={row.id}
                          type="button"
                          aria-pressed={row.id === catalog.selectedId}
                          onClick={() => catalog.select(row.id)}
                          className="bst-plain bst-row"
                        >
                          {mark?.(row)}
                          <span className="bst-row-main">
                            <span className="bst-row-name">{row.name}</span>
                            <span className="bst-row-kind">{line(row)}</span>
                          </span>
                          <Chevron />
                        </button>
                      ))}
                    </section>
                  )))}
          </div>
        </>
      )}

      {/* The open row over the list when there is no room beside it. */}
      {opened && !(wide && beside) && (
        <div className="bst-overlay">
          <div className="bst-detail">{opened}</div>
        </div>
      )}
    </div>
  )
}

/** A card's foot: a flag per tag, or nothing. */
function CardTags({ tags }: { tags: readonly string[] }) {
  if (tags.length === 0) return null
  return (
    <span className="bst-feat-foot">
      <span className="bst-chips">
        {tags.map(tag => (
          <span key={tag} className="bst-flag bst-flag--neutral">
            {tag}
          </span>
        ))}
      </span>
    </span>
  )
}

function Dot({ shelf, large = false, small = false }: { shelf: LoreShelf; large?: boolean; small?: boolean }) {
  const size = large ? ' bst-dot--lg' : small ? ' bst-dot--sm' : ''
  return <span aria-hidden="true" className={`bst-dot${size} bst-dot--${shelf.tone}`} />
}

function Chevron() {
  return (
    <svg
      className="bst-chevron"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

const countLabel = (shown: number, total: number, plural: string): string =>
  shown === total
    ? `${total.toLocaleString('en-US')} ${plural}`
    : `${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${plural}`

/** The detail pane's close button, as every catalog draws it. */
/** "Back to Ash": one step back, to the page whose link opened this one (MYDND-321). */
function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" className="bst-plain bst-link bst-back" onClick={onBack}>
      <span aria-hidden="true">← </span>Back to {label}
    </button>
  )
}

export function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" aria-label="Close" className="bst-plain bst-close" onClick={onClose}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  )
}
