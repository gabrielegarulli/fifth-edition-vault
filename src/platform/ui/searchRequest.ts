// "Take me to the search" from outside React (MYDND-311): the view's Ctrl/Cmd+K
// and the "Search the vault" command ask; whichever search box the page draws
// answers. A DOM event on the pane's `.my-dnd-vault` root, so nothing here
// imports `obsidian` and the ask reaches this tab's box and no other.

import { useEffect, useRef, type RefObject } from 'react'

const EVENT = 'my-dnd-vault:search'
/** Set until a box takes the ask: a tab opened by the command has no box yet. */
const PENDING = 'data-search-requested'

/** Ask the search box under `root`, now or as soon as one mounts, to take focus. */
export function requestSearch(root: HTMLElement): void {
  root.setAttribute(PENDING, '')
  root.dispatchEvent(new CustomEvent(EVENT))
}

/**
 * Answer the ask: `reach` runs when it arrives, or on mount if it came first.
 * `rootRef` is any element inside the pane; the ask is heard on its
 * `.my-dnd-vault` ancestor. Only one box is mounted at a time (Home's, or the
 * bar's), so the first to answer clears it.
 */
export function useSearchRequest(rootRef: RefObject<HTMLElement | null>, reach: () => void): void {
  const reachRef = useRef(reach)
  useEffect(() => {
    reachRef.current = reach
  })
  useEffect(() => {
    const pane = rootRef.current?.closest('.my-dnd-vault')
    if (!pane) return
    const take = () => {
      if (!pane.hasAttribute(PENDING)) return
      pane.removeAttribute(PENDING)
      reachRef.current()
    }
    pane.addEventListener(EVENT, take)
    take()
    return () => pane.removeEventListener(EVENT, take)
  }, [rootRef])
}
