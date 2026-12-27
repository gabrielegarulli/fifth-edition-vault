import { useEffect, useMemo, useRef, useState } from 'react'
import type { App } from 'obsidian'

import { useObsidian } from '../../obsidian/ObsidianContext'
import { vaultJournal } from '../../obsidian/vaultJournal'
import { LOG_FOLDER } from '../../model/folders'

/** Options narrowing which vault edits bump a hook's generation. */
export interface VaultGenerationOptions {
  /**
   * Also bump when every file in the coalesced batch sits under `log/`.
   * Off by default: every settled roll appends to `log/<campaign>/<date>.md`,
   * and only the GM activity log reads that folder.
   */
  includeLog?: boolean
  /**
   * Only bump on path-addressed edits when at least one changed path satisfies
   * this predicate. Wildcard events (folder-setting bumps, bare triggers with no
   * file path, and `resolved` until the app has settled once) always bump.
   */
  match?: (path: string) => boolean
}

type WatcherListener = (all: boolean, paths: ReadonlySet<string>) => void

interface VaultWatcher {
  readonly listeners: Set<WatcherListener>
  detach(): void
}

const EMPTY_PATHS: ReadonlySet<string> = new Set()
const WATCHERS = new WeakMap<App, VaultWatcher>()

const isLogPath = (path: string): boolean => path === LOG_FOLDER || path.startsWith(`${LOG_FOLDER}/`)

/**
 * One shared per-`App` re-render signal, coalesced over 250ms, over the
 * `App`'s vault journal (`platform/obsidian/vaultJournal.ts`, MYDND-374).
 *
 * The journal holds the Obsidian listeners, and with them MYDND-370's rule for
 * `resolved`; it records every change at once, for the catalogs' caches. This
 * only batches them for React: a single character sheet mounts 15+
 * `useCatalogRows`/`useVaultGeneration` hooks, and sharing one subscription
 * avoids running 15+ timers in lockstep. Unsubscribes when the last hook
 * unmounts; the journal stays.
 */
function subscribeAppVault(app: App, listener: WatcherListener): () => void {
  let watcher = WATCHERS.get(app)
  if (!watcher) {
    const listeners = new Set<WatcherListener>()
    let timer: number | null = null
    let pendingAll = false
    const pendingPaths = new Set<string>()

    const notify = (all: boolean, paths: ReadonlySet<string>): void => {
      for (const fn of [...listeners]) fn(all, paths)
    }

    const flush = (): void => {
      timer = null
      const all = pendingAll
      const paths = new Set(pendingPaths)
      pendingAll = false
      pendingPaths.clear()
      notify(all, paths)
    }

    const clear = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      pendingAll = false
      pendingPaths.clear()
    }

    const journal = vaultJournal(app)
    const unsubscribe = journal
      ? journal.subscribe((paths, immediate) => {
          // A changed folder setting moves no file and fires once, so there is
          // no burst to coalesce: say it at once (MYDND-184).
          if (immediate) {
            clear()
            notify(true, EMPTY_PATHS)
            return
          }
          if (paths === null) pendingAll = true
          else for (const p of paths) pendingPaths.add(p)
          if (timer !== null) window.clearTimeout(timer)
          timer = window.setTimeout(flush, 250)
        })
      : () => {}

    watcher = {
      listeners,
      detach() {
        unsubscribe()
        clear()
      },
    }
    WATCHERS.set(app, watcher)
  }

  watcher.listeners.add(listener)
  return () => {
    const active = WATCHERS.get(app)
    if (!active) return
    active.listeners.delete(listener)
    if (active.listeners.size === 0) {
      active.detach()
      WATCHERS.delete(app)
    }
  }
}

/**
 * A counter that increments when the vault's content changes.
 *
 * What makes a page **re-render** when the vault changes. It is not what
 * keeps a catalog cheap: since MYDND-374 `createCatalog` keeps its own rows
 * against the vault journal and walks its folders again only when a note
 * under them changed, so a `list()` or `byId` with nothing new is a lookup.
 *
 * Coalesced over 250ms because `changed` fires per file, and Obsidian re-indexes
 * in bursts — opening the vault would otherwise rebuild every list hundreds of
 * times in a second. Edits confined to `log/` are skipped unless `includeLog`
 * is set: every dice roll appends to `log/<campaign>/<date>.md`, and waking a
 * mounted sheet's catalogs and roster on every roll stalls animations right as
 * each result lands.
 */
export function useVaultGeneration(options?: VaultGenerationOptions): number {
  const app = useObsidian()
  const includeLog = options?.includeLog === true
  const matchRef = useRef(options?.match)
  // Keep latest match closure in a ref so callers can pass inline predicates
  // without tearing down and re-subscribing on every render.
  useEffect(() => {
    matchRef.current = options?.match
  })
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    return subscribeAppVault(app, (all, paths) => {
      if (!all && paths.size > 0) {
        const match = matchRef.current
        let relevant = false
        for (const p of paths) {
          if (match ? match(p) : includeLog || !isLogPath(p)) {
            relevant = true
            break
          }
        }
        if (!relevant) return
      }
      setGeneration(g => g + 1)
    })
  }, [app, includeLog])

  return generation
}

/** Something `useCatalogRows` can narrow vault invalidations against. */
export type VaultWatch = { watchesPath?: (path: string) => boolean } | ((path: string) => boolean) | null

/**
 * A catalog's rows in a render, re-read when the vault changes.
 *
 * Thin since MYDND-374: the catalog owns the cache, so a re-read with nothing
 * new under its folders is a copy of rows it already holds. What this adds is
 * the re-render, and one array per generation, so a page's `useMemo`s and
 * effects keyed on the rows do not run on every render.
 *
 * **`read` is intentionally not a dependency.** It is a fresh closure on every
 * render, so including it would memoise nothing; the vault generation is the real
 * input. The cost of that choice is that a `read` closing over changing state
 * would go stale — so it must close over the catalog and nothing else. Every
 * caller passes `() => content.spells.list()`.
 *
 * `watch` is the catalog (or a path predicate), so unrelated edits — such as a
 * character's `vault-vitals` write during Cast — do not re-render the page at
 * all. **It is required since MYDND-465**: 73 callers had left it out, and each
 * redrew its page on every change in the vault. `null` follows every change
 * outside `log/`, for a caller that means it.
 */
export function useCatalogRows<R>(read: () => R[], watch: VaultWatch): R[] {
  const match =
    typeof watch === 'function'
      ? watch
      : typeof watch?.watchesPath === 'function'
        ? (path: string) => watch.watchesPath!(path)
        : undefined
  const generation = useVaultGeneration(match ? { match } : undefined)
  // Wrapped in an inline arrow rather than passed straight through:
  // `react-hooks/use-memo` requires the first argument to be a literal function,
  // because a `useMemo(someFn, deps)` it cannot see inside is a memo it cannot
  // check. The wrapper changes nothing at runtime.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- generation is what makes read() answer differently
  return useMemo(() => read(), [generation])
}
