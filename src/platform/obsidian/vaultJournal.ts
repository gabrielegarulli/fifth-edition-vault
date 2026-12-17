import type { App, EventRef, Events } from 'obsidian'

import { ChangeJournal } from '../model/changes'
import { subscribeVaultGeneration } from '../ui/hooks/generationBus'

/**
 * The one watcher on a host `App`'s vault (MYDND-374): every `changed`,
 * `create`, `delete` and `rename`, and every folder-setting bump, recorded in
 * a `ChangeJournal` the moment it happens.
 *
 * Two readers. The catalogs (`createCatalog`, through
 * `ObsidianVaultSource.changes()`) keep their rows against it and rebuild only
 * when a recorded path is under one of their folders. `useVaultGeneration`
 * subscribes and coalesces over 250ms to re-render. Until MYDND-374 that hook
 * owned the Obsidian listeners and detached them with its last subscriber, which
 * is fine for re-rendering and wrong for a cache: a change made while no page
 * was mounted would never reach it. So this attaches on first use and stays
 * attached for the plugin's life; `detachVaultJournal` in `onunload` ends it.
 */
interface Attached {
  readonly journal: ChangeJournal
  detach(): void
}

const JOURNALS = new WeakMap<App, Attached>()

function pathOf(file: unknown): string | null {
  const path = (file as { path?: unknown } | null | undefined)?.path
  return typeof path === 'string' && path.length > 0 ? path : null
}

/**
 * The `App`'s journal, attached on first call. `null` for a host whose vault
 * cannot be listened to (a test stand-in without `on`): its catalogs then read
 * uncached, as before.
 */
export function vaultJournal(app: App): ChangeJournal | null {
  const existing = JOURNALS.get(app)
  if (existing) return existing.journal
  const { metadataCache, vault } = (app ?? {}) as Partial<App>
  if (typeof metadataCache?.on !== 'function' || typeof vault?.on !== 'function') return null

  const journal = new ChangeJournal()
  // `resolved` carries no path, and Obsidian fires it "each time files get
  // modified after the initial load" (`obsidian.d.ts`), right behind the
  // `changed` that named the file. Taken as a wildcard every time, it undid
  // the hook's `log/` and path filters: a roll's `log/` append rebuilt every
  // catalog on an open sheet (MYDND-370, measured in `e2e/vaultWatcher.spec.ts`).
  // It is only news at startup, when notes come out of Obsidian's persisted
  // cache without a `changed` each; nothing here reads `resolvedLinks`. So it
  // is a wildcard until the first one after `layoutReady`, that one included,
  // and ignored from then on.
  let settled = false
  const onResolved = (): void => {
    if (settled) return
    if (app.workspace?.layoutReady) settled = true
    journal.record(null)
  }
  // A synthetic event with no file argument (a test triggering `changed` bare)
  // is a wildcard too: `record` reads no paths as everything.
  const onFile = (file?: unknown): void => journal.record(paths(pathOf(file)))
  const onRename = (file?: unknown, oldPath?: unknown): void =>
    journal.record(paths(pathOf(file), typeof oldPath === 'string' && oldPath.length > 0 ? oldPath : null))

  // Each ref is kept with the emitter that created it: `offref` belongs to the
  // `Events` instance that handed it out, and unregistering on the wrong one
  // leaves the listener attached for the life of the app.
  const subs: Array<[Events, EventRef]> = [
    [metadataCache, metadataCache.on('changed', onFile)],
    [metadataCache, metadataCache.on('resolved', onResolved)],
    [vault, vault.on('create', onFile)],
    [vault, vault.on('delete', onFile)],
    [vault, vault.on('rename', onRename)],
  ]
  // A changed folder setting moves no file, so the plugin says so itself, and
  // the hook should not wait to hear it (MYDND-184).
  const unsubscribeBus = subscribeVaultGeneration(() => journal.record(null, true))

  JOURNALS.set(app, {
    journal,
    detach() {
      unsubscribeBus()
      for (const [emitter, ref] of subs) emitter.offref(ref)
    },
  })
  return journal
}

/** Detach the `App`'s journal: the plugin's `onunload`, and tests. */
export function detachVaultJournal(app: App): void {
  JOURNALS.get(app)?.detach()
  JOURNALS.delete(app)
}

const paths = (...raw: Array<string | null>): string[] => raw.filter((p): p is string => p !== null)
