import { useEffect, useState } from 'react'

import type { Catalog, CatalogRow, Detail } from '../../model/catalog'
import { reasonOf, reported } from '../../model/reported'
import { changesNote } from './useDetail'
import { useVaultGeneration } from './useVaultGeneration'

/**
 * `useDetail` for several notes at once — the builder's every class, every
 * picked feat, every weapon a mastery may name (MYDND-29).
 *
 * A hook per id cannot do this: the number of classes changes as a player
 * multiclasses, and hooks may not be called a varying number of times. So the
 * ids are one key, and — as in `useDetail` — `loading` is **derived** from
 * whether the stored response belongs to that key, never held as a flag.
 *
 * Reads are sequential, not `Promise.all`: a detail is one `cachedRead`, and a
 * burst of a hundred concurrent reads buys nothing over a loop on a local disk.
 *
 * One note that cannot be read does not lose the others: they are in `details`,
 * it is not, and `error` names it. `loading` stays true with it, for the reason
 * `useDetail` gives. All are read again when one of them changes.
 */
export interface DetailsState<F> {
  /** id → detail; an id with no note maps to null, one that could not be read is absent. Empty until the first read. */
  details: ReadonlyMap<string, Detail<F> | null>
  /** Not every note is in hand: not read yet, or one could not be (`error`). */
  loading: boolean
  /** Which notes could not be read and why, with a report code. */
  error: string | null
}

const EMPTY = new Map<string, never>()

export function useDetails<R extends CatalogRow, F>(catalog: Catalog<R, F>, ids: readonly string[]): DetailsState<F> {
  const key = [...new Set(ids)].sort().join('\u0001')
  const generation = useVaultGeneration({ match: path => changesNote(catalog, ids, path) })
  const [loaded, setLoaded] = useState<{ key: string; value: Map<string, Detail<F> | null>; error: string | null } | null>(null)

  useEffect(() => {
    if (key === '') return
    let cancelled = false
    async function run() {
      const value = new Map<string, Detail<F> | null>()
      const failed: string[] = []
      let cause: unknown = null
      for (const id of key.split('\u0001')) {
        try {
          value.set(id, await catalog.detail(id))
        } catch (err) {
          if (failed.length === 0) cause = err
          failed.push(catalog.byId(id)?.path ?? id)
        }
      }
      if (cancelled) return
      const error = failed.length > 0 ? reported('EWS27Y', `Could not read ${failed.join(', ')}: ${reasonOf(cause)}`, cause) : null
      setLoaded({ key, value, error })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [catalog, key, generation])

  if (key === '') return { details: EMPTY, loading: false, error: null }
  const answered = loaded?.key === key
  const error = answered ? loaded.error : null
  return { details: answered ? loaded.value : EMPTY, loading: !answered || error !== null, error }
}
