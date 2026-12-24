import type { App, EventRef } from 'obsidian'

/** How long a write waits for Obsidian to index it. It takes well under a second in Lore. */
export const INDEX_WAIT_MS = 5000

/**
 * Resolves once Obsidian's metadata cache holds each of these notes, or after
 * `ms` whatever it holds: `true` when all of them were in.
 *
 * `vault.create` resolves when the file is written, and the cache reads it a
 * moment later. In between a note has no frontmatter and no tags, so no catalog
 * lists it: anything that writes a note and then looks it up waits here first
 * (MYDND-459). The change journal records the same `changed` event, so the
 * catalogs are up to date when this resolves.
 */
export function waitUntilIndexed(app: App, paths: readonly string[], ms = INDEX_WAIT_MS): Promise<boolean> {
  const waiting = new Set(
    paths.filter(path => {
      const file = app.vault.getFileByPath(path)
      return file === null || app.metadataCache.getFileCache(file) === null
    }),
  )
  if (waiting.size === 0) return Promise.resolve(true)
  return new Promise(resolve => {
    let ref: EventRef | null = null
    const finish = (all: boolean): void => {
      window.clearTimeout(timer)
      if (ref) app.metadataCache.offref(ref)
      resolve(all)
    }
    const timer = window.setTimeout(() => finish(false), ms)
    ref = app.metadataCache.on('changed', file => {
      waiting.delete(file.path)
      if (waiting.size === 0) finish(true)
    })
  })
}
