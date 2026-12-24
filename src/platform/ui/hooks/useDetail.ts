import { useEffect, useState } from 'react'

import type { Catalog, CatalogRow, Detail } from '../../model/catalog'
import { reasonOf, reported } from '../../model/reported'
import { useVaultGeneration } from './useVaultGeneration'

/**
 * The second tier, on demand: one note's prose and its parsed fence.
 *
 * This is the only asynchronous read in the plugin. A list costs nothing because
 * Obsidian already parsed the frontmatter, but a detail means `cachedRead` of one
 * file and a `parseYaml` of its fence — so it is loaded when something is opened
 * and never before. 1785 spells, one file read.
 *
 * `loading` is **derived from which id the stored response belongs to**, not held
 * as its own flag. A separate boolean has to be set true, set false, and reset on
 * every path out — and the one that gets forgotten leaves a spinner over the
 * previous spell's text. Here, "the response in hand is for a different spell"
 * and "still loading" are the same statement, so they cannot disagree.
 *
 * **A failed read is `error`, and stays `loading`** (MYDND-459). A page asks
 * `error` first and says it. A save that waits on `loading` needs to know
 * nothing: "could not be read" must never pass for "the note says nothing".
 *
 * The note is read again when it changes, and only then. What it said stays up
 * until the new text is in, so an edit does not blink the pane.
 */
export interface DetailState<F> {
  detail: Detail<F> | null
  /** No answer in hand: not read yet, or not readable (`error`). */
  loading: boolean
  /** Why the note could not be read, with its report code. */
  error: string | null
}

/**
 * Whether a changed path is one of these notes. By file name, which is what a
 * row's id is, so a note being deleted or created counts as well as an edit.
 */
export function changesNote(catalog: Pick<Catalog<CatalogRow, unknown>, 'watchesPath'>, ids: readonly string[], path: string): boolean {
  if (catalog.watchesPath?.(path) === false) return false
  const file = path.slice(path.lastIndexOf('/') + 1)
  return ids.some(id => file === `${id}.md`)
}

export function useDetail<R extends CatalogRow, F>(
  catalog: Catalog<R, F>,
  id: string | null,
): DetailState<F> {
  const generation = useVaultGeneration({ match: path => id !== null && changesNote(catalog, [id], path) })
  const [loaded, setLoaded] = useState<{ key: string; value: Detail<F> | null; error: string | null } | null>(null)

  useEffect(() => {
    if (id === null) return
    const noteId = id
    let cancelled = false
    // Wrapped in a local async function rather than making the effect itself
    // async: an effect must return its cleanup, and an async one returns a
    // promise, which React cannot call.
    async function run() {
      try {
        const value = await catalog.detail(noteId)
        // Clicking down a list faster than the disk answers would otherwise let an
        // earlier read land on top of a later one.
        if (!cancelled) setLoaded({ key: noteId, value, error: null })
      } catch (err) {
        if (cancelled) return
        const what = catalog.byId(noteId)?.path ?? noteId
        setLoaded({ key: noteId, value: null, error: reported('ZPTUR6', `Could not read ${what}: ${reasonOf(err)}`, err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [catalog, id, generation])

  const answered = id !== null && loaded?.key === id
  const error = answered ? loaded.error : null
  return {
    detail: answered ? loaded.value : null,
    loading: id !== null && (!answered || error !== null),
    error,
  }
}
