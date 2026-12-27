// A `<select>` that acts on what is picked, made safe for the keyboard.

import { type KeyboardEvent, type RefObject, useEffect, useRef } from 'react'

export interface ActingSelect {
  ref: RefObject<HTMLSelectElement | null>
  onKeyDown: (e: KeyboardEvent<HTMLSelectElement>) => void
  /** Call it as the pick is acted on, so the focus comes back after the write. */
  acted: () => void
}

/**
 * For a native select whose `change` writes to the note: the encounter's "Swap
 * initiative with…" (MYDND-404) and "+ Condition" (MYDND-501).
 *
 * A key that would change it **opens the list instead**: on Windows an arrow on
 * a closed select picks the next option at once, so Down would act on the first
 * one and the others could not be reached.
 * **Focus comes back to it after the write**: it is disabled while the note is
 * written, and a row can move in the list, and either one drops the focus to
 * the page, which would send a keyboard user back to the top. It takes the
 * focus back only from there: someone already typing in another box keeps it.
 */
export function useActingSelect(busy: boolean): ActingSelect {
  const ref = useRef<HTMLSelectElement>(null)
  const acting = useRef(false)

  // On `busy` alone: a render before the write starts is not the end of it.
  useEffect(() => {
    if (busy || !acting.current) return
    acting.current = false
    const control = ref.current
    // The control's own document: in a popout window it is not `document`.
    if (control && control.ownerDocument.activeElement === control.ownerDocument.body) control.focus()
  }, [busy])

  return {
    ref,
    onKeyDown: e => {
      const changes = /^(Arrow|Page|Home$|End$)/.test(e.key) || (e.key.length === 1 && e.key !== ' ')
      // `showPicker` is missing from older browsers, and from jsdom.
      if (!changes || e.altKey || e.ctrlKey || e.metaKey || !('showPicker' in e.currentTarget)) return
      e.preventDefault()
      e.currentTarget.showPicker()
    },
    acted: () => {
      acting.current = true
    },
  }
}
