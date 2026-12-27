// "Take me to the search" from outside React (MYDND-311): the view's Ctrl/Cmd+K
// and the "Search the vault" command ask; whichever search box the page draws
// answers. A DOM event on the pane's `.my-dnd-vault` root, so nothing here
// imports `obsidian` and the ask reaches this tab's box and no other.

import { useEffect, useRef, type RefObject } from 'react'

const EVENT = 'my-dnd-vault:search'
/**
 * Set until a box takes the ask: a tab opened by the command has no box yet.
 * Its value is the query to put in the box, empty to keep what is there.
 */
const PENDING = 'data-search-requested'

/** Ask the search box under `root`, now or as soon as one mounts, to take focus. */
export function requestSearch(root: HTMLElement): void {
  root.setAttribute(PENDING, '')
  root.dispatchEvent(new CustomEvent(EVENT))
}

/**
 * Ask this pane's search box to look `query` up, from a control on a page
 * (MYDND-480: what a harvested part makes). `false` when no box is there to
 * take it, as in the web build, whose bar has none: the page then answers the
 * question itself, and the ask is not left for the next box to find.
 */
export function searchFor(from: Element, query: string): boolean {
  const pane = from.closest('.my-dnd-vault')
  if (!pane) return false
  pane.setAttribute(PENDING, query)
  pane.dispatchEvent(new CustomEvent(EVENT))
  const taken = !pane.hasAttribute(PENDING)
  pane.removeAttribute(PENDING)
  return taken
}

/**
 * Answer the ask: `reach` runs when it arrives, or on mount if it came first,
 * with the query it carries ('' for none).
 * `rootRef` is any element inside the pane; the ask is heard on its
 * `.my-dnd-vault` ancestor. Only one box is mounted at a time (Home's, or the
 * bar's), so the first to answer clears it.
 */
export function useSearchRequest(rootRef: RefObject<HTMLElement | null>, reach: (query: string) => void): void {
  const reachRef = useRef(reach)
  useEffect(() => {
    reachRef.current = reach
  })
  useEffect(() => {
    const pane = rootRef.current?.closest('.my-dnd-vault')
    if (!pane) return
    const take = () => {
      const query = pane.getAttribute(PENDING)
      if (query === null) return
      pane.removeAttribute(PENDING)
      reachRef.current(query)
    }
    pane.addEventListener(EVENT, take)
    take()
    return () => pane.removeEventListener(EVENT, take)
  }, [rootRef])
}
