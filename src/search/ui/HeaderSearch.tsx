// B · the bar's box (MYDND-334): the same search on every page but Home,
// its results in a popover that hangs from the bar.

import { useCallback, useEffect, useId, useRef, useState, type FocusEvent } from 'react'

import { Icon, useSearchRequest } from '../../platform/host'
import { SearchChips, SearchField, SearchFooter, SearchPreview, SearchResults } from './SearchParts'
import { useSearchAct } from './SpotlightSearch'
import { useVaultSearch } from './useVaultSearch'

/**
 * Board B of the canvas. The box sits in the bar, 420px at most beside the
 * nav (the canvas's 560 had the bar to itself), with `/` to reach it from
 * anywhere in the pane. A query opens the popover under it, over the page
 * dimmed by `onOpenChange`'s scrim; a row's preview widens it to 1100px, or
 * to the pane less a margin.
 *
 * `narrow` (760px and under, the nav along the bottom): a search button, and
 * the box covers the bar while it is open, its results the pane's width.
 *
 * **It closes when focus leaves it** (`frame.md`, MYDND-166), keeping its
 * query: a click on the page under it, or Tab past the preview's buttons.
 */
export function HeaderSearch({
  narrow,
  builderKinds,
  onOpenChange,
}: {
  narrow: boolean
  builderKinds: readonly string[]
  onOpenChange?: (open: boolean) => void
}) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const id = useId()
  const listId = `${id}-results`
  const [focused, setFocused] = useState(false)
  // Narrow only: the box is out, covering the bar.
  const [out, setOut] = useState(false)
  // The control on the page that asked for a query (MYDND-480): Esc goes back to it.
  const askedBy = useRef<HTMLElement | null>(null)

  const done = useCallback(() => {
    setFocused(false)
    setOut(false)
    inputRef.current?.blur()
  }, [])
  const act = useSearchAct(undefined, done)
  const search = useVaultSearch({
    builderKinds,
    act: (entry, via) => {
      search.clear()
      act(entry, via)
    },
    onEscape: () => {
      search.clear()
      if (narrow) setOut(false)
      const back = askedBy.current?.isConnected ? askedBy.current : narrow ? openerRef.current : null
      askedBy.current = null
      back?.focus()
    },
  })

  const showBox = !narrow || out
  const popOpen = showBox && focused && search.typed
  const open = popOpen && search.preview ? search.selected : null

  useEffect(() => {
    onOpenChange?.(popOpen)
  }, [popOpen, onOpenChange])

  // Taken out on a narrow pane, the box has focus at once.
  useEffect(() => {
    if (narrow && out) inputRef.current?.focus()
  }, [narrow, out])

  // `/` from anywhere in this pane, outside a field, goes to the box: the
  // pane's root listens, never the window, so another pane keeps its `/`.
  useEffect(() => {
    const pane = rootRef.current?.closest('.my-dnd-vault')
    if (!pane) return
    const onKey = (evt: Event) => {
      const e = evt as KeyboardEvent
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      e.preventDefault()
      if (narrow) setOut(true)
      else inputRef.current?.focus()
    }
    pane.addEventListener('keydown', onKey)
    return () => pane.removeEventListener('keydown', onKey)
  }, [narrow])

  // Ctrl/Cmd+K and the "Search the vault" command (MYDND-311): on a narrow
  // pane the box comes out first, and focuses itself as it does. A page may
  // ask with a query of its own (`searchFor`).
  useSearchRequest(rootRef, query => {
    if (query) {
      askedBy.current = (rootRef.current?.ownerDocument.activeElement ?? null) as HTMLElement | null
      search.setQuery(query)
    }
    if (narrow && !out) setOut(true)
    else inputRef.current?.focus()
  })

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (rootRef.current?.contains(e.relatedTarget)) return
    setFocused(false)
    askedBy.current = null
    if (narrow && !search.query) setOut(false)
  }

  return (
    <div
      ref={rootRef}
      className={narrow ? (out ? 'vs vs-bar vs-bar--cover' : 'vs') : 'vs vs-bar'}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
    >
      {showBox ? (
        <>
          <SearchField
            search={search}
            id={`${id}-box`}
            listId={listId}
            label="Search the vault"
            placeholder="Search the vault…"
            bar
            expanded={popOpen}
            inputRef={inputRef}
            trailing={
              narrow ? null : (
                <kbd aria-hidden="true" className="vs-kbd">
                  /
                </kbd>
              )
            }
          />
          {narrow ? (
            <button
              type="button"
              aria-label="Close search"
              onClick={() => {
                search.clear()
                setOut(false)
                openerRef.current?.focus()
              }}
              className="vs-btn vs-close"
            >
              <Icon name="x" />
            </button>
          ) : null}
        </>
      ) : (
        <button ref={openerRef} type="button" aria-label="Search the vault" onClick={() => setOut(true)} className="vs-btn vs-bar-open">
          <Icon name="search" />
        </button>
      )}

      {popOpen ? (
        <div
          role="dialog"
          aria-label="Search results"
          className={`vs-pop vs-in-pop${open ? ' vs-pop--wide' : ''}${narrow ? ' vs-pop--narrow' : ''}`}
        >
          <SearchChips search={search} />
          <div className="vs-pop-body">
            <SearchResults search={search} listId={listId} bar />
            <div className={open ? 'vs-side vs-side--open' : 'vs-side'}>
              {open ? (
                <SearchPreview
                  key={open.key}
                  entry={open}
                  onClose={() => {
                    search.closePreview()
                    inputRef.current?.focus()
                  }}
                  onAct={via => {
                    search.clear()
                    act(open, via)
                  }}
                />
              ) : null}
            </div>
          </div>
          <SearchFooter search={search} escHint={open ? 'close preview' : 'close'} bar />
        </div>
      ) : null}
    </div>
  )
}
