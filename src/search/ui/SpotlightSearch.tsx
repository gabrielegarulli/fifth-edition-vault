// A · the spotlight (MYDND-334): Home's search, the box alone until a query.

import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react'

import { openNote, useElementWidth, useGo, useObsidian, useOpenInTab, useSearchRequest } from '../../platform/host'
import { noteToOpen, type SearchEntry } from '../model/search'
import { SearchChips, SearchField, SearchFooter, SearchPreview, SearchResults } from './SearchParts'
import { type ActVia, useVaultSearch } from './useVaultSearch'

/** Below this the preview covers the list instead of sitting beside it. */
const BESIDE_WIDTH = 760

/**
 * Takes an entry's main action: a session note or a rule opens in Obsidian,
 * anything else is a route, in this pane unless `via` asks for another. `back` names
 * where the page's Back returns; another tab has nothing to go back to.
 */
export function useSearchAct(back?: string, after?: () => void): (entry: SearchEntry, via?: ActVia) => void {
  const app = useObsidian()
  const go = useGo()
  const openInTab = useOpenInTab()
  return useCallback(
    (entry: SearchEntry, via: ActVia = null) => {
      const note = noteToOpen(entry)
      if (note) openNote(app, note)
      else if (via === 'tab') openInTab(entry.route)
      else go(entry.route, via, back ? { back } : undefined)
      after?.()
    },
    [app, go, openInTab, back, after],
  )
}

/**
 * Board A of the canvas. Empty, it is the box, centred, breathing in the
 * accent while it has focus; `children` sit under it (the SRD edition's
 * first-run card). Typing lifts the box to the top and brings in the chips,
 * the results and the keys; a row opens its preview on the right, and the
 * grid's columns slide to make room.
 */
export function SpotlightSearch({ builderKinds, children }: { builderKinds: readonly string[]; children?: ReactNode }) {
  const act = useSearchAct('Home')
  const search = useVaultSearch({ builderKinds, act })
  const [rootRef, width] = useElementWidth<HTMLDivElement>()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const id = useId()
  const listId = `${id}-results`
  const narrow = width > 0 && width < BESIDE_WIDTH
  const open = search.preview && search.selected

  // The box takes focus when Home opens, unless something else in the window
  // has it: a pane restored beside a note must not take the note's caret.
  useEffect(() => {
    const input = inputRef.current
    const active = input?.ownerDocument.activeElement
    if (input && (!active || active === input.ownerDocument.body)) input.focus({ preventScroll: true })
  }, [])

  // Ctrl/Cmd+K and the "Search the vault" command (MYDND-311), or a page's own query (MYDND-480).
  useSearchRequest(inputRef, query => {
    if (query) search.setQuery(query)
    inputRef.current?.focus({ preventScroll: true })
  })

  return (
    <div ref={rootRef} className={search.typed ? 'vs vs-spot vs-spot--typed' : 'vs vs-spot'}>
      <div className="vs-hero">
        <SearchField
          search={search}
          id={`${id}-box`}
          listId={listId}
          label="Search everything in the vault"
          placeholder="Search spells, monsters, items, pages, characters…"
          expanded={search.typed}
          inputRef={inputRef}
          trailing={
            search.typed ? (
              <button
                type="button"
                // Starts with the text it shows, or "click Esc" by voice finds nothing (2.5.3, MYDND-426).
                aria-label="Esc, clear search"
                onClick={() => {
                  search.clear()
                  inputRef.current?.focus()
                }}
                className="vs-btn vs-esc vs-in-esc"
              >
                Esc
              </button>
            ) : null
          }
        />
        {!search.typed && children ? <div className="vs-hero-extra vs-in-late">{children}</div> : null}
      </div>

      {search.typed ? (
        <div className="vs-spot-body">
          <SearchChips search={search} />
          <div className={`vs-split vs-in-rise${open ? ' vs-split--open' : ''}${narrow ? ' vs-split--narrow' : ''}`}>
            <SearchResults search={search} listId={listId} />
            <div className={open ? 'vs-side vs-side--open' : 'vs-side'}>
              {open ? (
                <SearchPreview
                  key={open.key}
                  entry={open}
                  onClose={() => {
                    search.closePreview()
                    inputRef.current?.focus()
                  }}
                  onAct={via => act(open, via)}
                />
              ) : null}
            </div>
          </div>
          <SearchFooter search={search} escHint={open ? 'close preview' : 'back to Home'} />
        </div>
      ) : null}
    </div>
  )
}
