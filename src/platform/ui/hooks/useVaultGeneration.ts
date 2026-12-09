import { useEffect, useMemo, useRef, useState } from 'react'
import type { App, EventRef, Events } from 'obsidian'

import { useObsidian } from '../../obsidian/ObsidianContext'
import { LOG_FOLDER } from '../../store/activity'
import { subscribeVaultGeneration } from './generationBus'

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
   * this predicate. Wildcard events (`resolved`, folder-setting bumps, and bare
   * triggers with no file path) always bump.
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

function pathOf(file: unknown): string | null {
  const path = (file as { path?: unknown } | null | undefined)?.path
  return typeof path === 'string' && path.length > 0 ? path : null
}

/**
 * One shared per-`App` vault/metadata watcher, coalesced over 250ms.
 *
 * A single character sheet mounts 15+ `useCatalogRows`/`useVaultGeneration`
 * hooks; sharing one watcher avoids attaching ~90 duplicate Obsidian event
 * listeners and running 15+ timers in lockstep. Detaches cleanly when the last
 * subscriber unmounts.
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

    const schedule = (...rawPaths: Array<string | null>): void => {
      let sawPath = false
      for (const p of rawPaths) {
        if (p) {
          pendingPaths.add(p)
          sawPath = true
        }
      }
      // A synthetic event with no file argument (e.g. `resolved`, or a test
      // triggering `changed` bare) invalidates every subscriber.
      if (!sawPath) pendingAll = true
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(flush, 250)
    }

    const onFile = (file?: unknown): void => schedule(pathOf(file))
    const onRename = (file?: unknown, oldPath?: unknown): void =>
      schedule(pathOf(file), typeof oldPath === 'string' && oldPath.length > 0 ? oldPath : null)
    const onResolved = (): void => schedule()

    // Each ref is kept with the emitter that created it: `offref` belongs to the
    // `Events` instance that handed it out, and unregistering on the wrong one
    // leaves the listener attached for the life of the app.
    const subs: Array<[Events, EventRef]> = [
      [app.metadataCache, app.metadataCache.on('changed', onFile)],
      // `resolved` is the "the cache has settled" signal, and the only one that
      // fires when frontmatter was parsed during startup rather than edited.
      [app.metadataCache, app.metadataCache.on('resolved', onResolved)],
      [app.vault, app.vault.on('create', onFile)],
      [app.vault, app.vault.on('delete', onFile)],
      [app.vault, app.vault.on('rename', onRename)],
    ]

    // A changed folder setting moves no file, so the plugin says so itself, and
    // at once: there is no burst to coalesce (MYDND-184).
    const unsubscribeBus = subscribeVaultGeneration(() => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      pendingAll = false
      pendingPaths.clear()
      notify(true, EMPTY_PATHS)
    })

    watcher = {
      listeners,
      detach() {
        unsubscribeBus()
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }
        pendingAll = false
        pendingPaths.clear()
        for (const [emitter, ref] of subs) emitter.offref(ref)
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
 * `createCatalog` deliberately rebuilds its row array on every `list()` call and
 * says why: Obsidian mutates its metadata cache as files change, and a cache with
 * no invalidation signal goes stale silently. That reasoning is right, and the
 * missing piece is exactly this — Obsidian *does* emit the signal, so the view
 * layer can memoise honestly where the content layer could not.
 *
 * It matters at this size. `notesIn('spells')` reads every note in the folder
 * and `list()` then sorts 1785 rows with `localeCompare`; calling that on
 * every keystroke's render is the difference between a catalog that feels local
 * and one that does not.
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
 * A catalog's rows, rebuilt only when the vault changes.
 *
 * **`read` is intentionally not a dependency.** It is a fresh closure on every
 * render, so including it would memoise nothing; the vault generation is the real
 * input. The cost of that choice is that a `read` closing over changing state
 * would go stale — so it must close over the catalog and nothing else. Every
 * caller passes `() => content.spells.list()`.
 *
 * Pass the catalog (or a path predicate) as `watch` so unrelated edits — such
 * as a character's `vault-vitals` write during Cast — do not rebuild and re-sort
 * thousands of catalog rows.
 */
export function useCatalogRows<R>(read: () => R[], watch?: VaultWatch): R[] {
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
