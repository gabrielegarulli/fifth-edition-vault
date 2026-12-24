// Clips on the Atlas map (MYDND-325): a JB2A WebM played as a token of ours,
// and the library the picker browses. Atlas is reached through `scene.ts`'s
// seam; nothing of it is imported (the AGPL boundary in `dice/obsidian/atlas.ts`).

import type { App } from 'obsidian'

import { CLIP_TAG, isClipToken } from '../model/beam'
import { atlasPlaysClips, clipEntries, clipShownMs, isClipPath, type ClipEntry, type ClipPlacement } from '../model/clip'
import { mapIsOff, trackOnMap } from './onTheMap'
import { ATLAS_PLUGIN_ID, untracked, windowOf, type AtlasTab } from './scene'

/** The Atlas version this vault runs, from its manifest, or null. */
function atlasVersion(app: App): unknown {
  const host = app as unknown as { plugins?: { plugins?: Record<string, { manifest?: { version?: unknown } } | undefined> } }
  return host.plugins?.plugins?.[ATLAS_PLUGIN_ID]?.manifest?.version ?? null
}

/** Whether the Atlas installed here plays a clip as token art: 0.22.0 or later. */
export const canPlayClips = (app: App): boolean => atlasPlaysClips(atlasVersion(app))

/** The clip's file, if it is a video that is still in the vault. */
function clipFile(app: App, path: string): { path: string } | null {
  if (!isClipPath(path)) return null
  return app.vault?.getFileByPath?.(path) ?? null
}

/**
 * The files beside a clip, for its distance variants (MYDND-328): read from its
 * own folder's `children`, never the vault's file list (ADR 0013).
 */
export function clipSiblings(app: App, path: string): string[] {
  const vault = app.vault as unknown as { getFolderByPath?: (path: string) => { children?: unknown } | null }
  const folder = vault.getFolderByPath?.(path.slice(0, Math.max(0, path.lastIndexOf('/'))))
  if (!folder || !Array.isArray(folder.children)) return []
  return (folder.children as { path?: unknown }[]).map(c => c.path).filter((p): p is string => typeof p === 'string')
}

/**
 * Lengths already read, by path: a clip's length does not change between casts.
 * A null is a clip that loaded and has none. One that did not load in time is not
 * here, so the next cast measures it again (MYDND-463).
 */
const lengths = new Map<string, number | null>()

/** How long a cast waits for a clip's length before playing it for the fallback. */
const LENGTH_WAIT_MS = 1500

/**
 * A clip's length in seconds, read from its metadata by a `<video>` in the
 * map's own document, or null where it cannot be read in time. Nothing is
 * decoded past the metadata, and the element is let go either way.
 */
function clipSeconds(app: App, tab: AtlasTab, file: { path: string }): Promise<number | null> {
  if (lengths.has(file.path)) return Promise.resolve(lengths.get(file.path) ?? null)
  const doc = tab.canvas?.ownerDocument
  const view = doc?.defaultView
  const resource = app.vault?.getResourcePath?.(file as Parameters<App['vault']['getResourcePath']>[0])
  if (!doc || !view || typeof (doc as { createElement?: unknown }).createElement !== 'function' || typeof resource !== 'string') return Promise.resolve(null)
  return new Promise(resolve => {
    const video = doc.createElement('video')
    let settled = false
    const settle = (seconds: number | null, read = false): void => {
      if (settled) return
      settled = true
      view.clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      if (read) lengths.set(file.path, seconds)
      resolve(seconds)
    }
    const timer = view.setTimeout(() => settle(null), LENGTH_WAIT_MS)
    video.preload = 'metadata'
    video.muted = true
    video.addEventListener('loadedmetadata', () => settle(Number.isFinite(video.duration) ? video.duration : null, true))
    video.addEventListener('error', () => settle(null))
    video.src = resource
  })
}

/** Removes tokens untracked, through 0.21's `removeObjects`. */
function removeTokens(tab: AtlasTab, ids: readonly string[]): void {
  const remove = tab.store.getState()?.removeObjects
  if (ids.length > 0 && typeof remove === 'function') untracked(tab.store, () => remove(ids))
}

/**
 * Takes away every clip token on the map: the ones a cast left when Obsidian
 * closed mid-clip, or an undo brought back. Run as each cast is aimed.
 */
export function sweepClips(tab: AtlasTab): void {
  const tokens = tab.store.getState()?.objects?.tokens
  if (!tokens) return
  removeTokens(
    tab,
    Object.entries(tokens)
      .filter(([, token]) => isClipToken(token))
      .map(([id]) => id),
  )
}

/**
 * Plays a clip as a token of ours, and settles once it has run and is gone
 * (MYDND-325). **Null where it cannot play**, so the caller draws the row's look
 * instead: an Atlas before 0.22, a clip no longer in the vault, a store with no
 * `addTokens`.
 *
 * **Both writes are untracked**, as a bolt's are, and the token is gone before
 * the caller writes hit points: Atlas' `untracked` only keeps a write off the
 * history, so a tracked step taken while the clip is on the map would remember
 * it, and an undo would bring it back for good.
 *
 * The token is ringless (Atlas then keeps the art's proportions), nameless,
 * hidden where the caster is, and tagged, so no cast takes it for a creature.
 * Atlas places it on the floor the GM is viewing.
 */
export function playClip(
  app: App,
  tab: AtlasTab,
  path: string,
  at: ClipPlacement,
  hidden: boolean,
): Promise<void> | null {
  if (!canPlayClips(app)) return null
  const file = clipFile(app, path)
  const add = tab.store.getState()?.addTokens
  if (!file || typeof add !== 'function') return null
  return clipSeconds(app, tab, file).then(seconds => {
    // Turned off while the length was being read.
    if (mapIsOff()) return
    const ids = untracked(tab.store, () =>
      add([
        {
          imagePath: file.path,
          x: at.x,
          y: at.y,
          size: at.size,
          rotation: at.rotation,
          showRing: false,
          showNameplate: false,
          tags: [CLIP_TAG],
          ...(hidden && { isHidden: true }),
        },
      ]),
    )
    const added = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
    const view = windowOf(tab)
    if (added.length === 0) return
    if (!view) {
      removeTokens(tab, added)
      return
    }
    return new Promise<void>(gone => {
      const takeAway = (): void => {
        forget()
        view.clearTimeout?.(timer)
        removeTokens(tab, added)
        gone()
      }
      const timer = view.setTimeout(takeAway, clipShownMs(seconds))
      const forget = trackOnMap(takeAway)
    })
  })
}

/** The clips a library folder holds, for the picker (MYDND-325). */
export interface ClipLibrary {
  /** The folder it reads, from the top of the vault. */
  folder: () => string
  /** Every clip under it, read now. Empty for a folder that is not there. */
  list: () => ClipEntry[]
  /** A URL the pane can show a still at, or null. */
  imageUrl: (path: string) => string | null
}

interface VaultNode {
  path?: unknown
  children?: unknown
  extension?: unknown
}

/**
 * The library under `folder()`, walked through its own `children` and never
 * the vault's whole file list (ADR 0013). The top of the vault is no library.
 */
export function vaultClipLibrary(app: App, folder: () => string): ClipLibrary {
  const vault = app.vault as unknown as {
    getFolderByPath?: (path: string) => VaultNode | null
    getFileByPath?: (path: string) => unknown
    getResourcePath?: (file: unknown) => string
  }
  return {
    folder,
    list() {
      const root = folder().replace(/^\/+|\/+$/g, '')
      const top = root ? vault.getFolderByPath?.(root) : null
      if (!top) return []
      const paths: string[] = []
      const walk = (node: VaultNode): void => {
        if (Array.isArray(node.children)) for (const child of node.children as VaultNode[]) walk(child)
        else if (typeof node.extension === 'string' && typeof node.path === 'string') paths.push(node.path)
      }
      walk(top)
      return clipEntries(root, paths)
    },
    imageUrl(path) {
      const file = vault.getFileByPath?.(path)
      return file && typeof vault.getResourcePath === 'function' ? vault.getResourcePath(file) : null
    },
  }
}
