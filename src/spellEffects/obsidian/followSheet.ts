// A character's token on the map keeps to the sheet's hit points (MYDND-437).

import type { App, Plugin } from 'obsidian'

import { extractVitalsFromNote, projectVitals, readSheetFromNote, type Sheet } from '../../characterModel'
import { fromYaml } from '../../platform'
import type { RawToken } from '../model/beam'
import { isCharacterNote } from '../model/condition'
import { atlasTabs, followNote, isHitPoints, linkedNote, untracked, type SceneStore } from './scene'

interface OpenMap {
  stop: () => void
  /** The scene's tokens as last looked at: a new object at every change of one. */
  tokens: unknown
  /** By token id, what made it worth reading its note: the map, the note, and the token's maximum. */
  seen: Map<string, string>
}

/** The sheet with what the note says is worn laid over it: `overlayNote`, over the plugin's catalogs and rules. */
export type WearSheet = (sheet: Sheet, noteText: string) => Promise<Sheet>

/**
 * Keeps the current hit points of every character's token on the open maps at
 * what its sheet says. Atlas brings a linked token's name and maximum in step
 * with its note and leaves the current alone, so without this only a strike of
 * ours moved it (MYDND-412): not the website, the sheet's own buttons, a rest or
 * Sync.
 *
 * **One way, and only when there is news.** The sheet is the truth (ADR 0006).
 * But a token the GM has set by hand in Atlas stays as it is until the sheet's
 * hit points change: a spent slot is no reason to undo it.
 *
 * **A token is also brought level when it appears, and when its maximum moves.**
 * The first is a map that opens, or a token placed, which Atlas starts at full.
 * The second is a race: Atlas reads a changed note too, and until it has raised
 * the maximum, a current above the old one has no room.
 *
 * **With what is worn** (MYDND-449): the fence has the maximum without gear, so
 * an Amulet of Health's hit points were missing and a token could stand at 0
 * beside a sheet at 24. The items' notes are read for it, so an answer can
 * arrive late: only the newest reading of a note moves its tokens.
 *
 * Written outside the map's undo history, as Atlas's own sync is: a note's edit
 * is no undo step of the map's.
 */
export function registerTokensFollowSheets(plugin: Pick<Plugin, 'app' | 'registerEvent' | 'register'>, wear: WearSheet): void {
  const { app } = plugin
  const maps = new Map<SceneStore, OpenMap>()
  /** What each note said last, for the notes with a token on a map. */
  const known = new Map<string, number>()
  /** The newest reading of each changed note, which may still be waiting on its items. */
  const heard = new Map<string, Promise<number | null>>()

  /** A token that has appeared, or whose maximum has moved: its note is read. */
  const look = async (store: SceneStore, id: string, path: string): Promise<void> => {
    const file = app.vault.getFileByPath(path)
    if (!file) return
    let newest = heard.get(path)
    const text = await app.vault.cachedRead(file)
    let current = await currentOf(text, app.metadataCache.getFileCache(file)?.frontmatter, wear)
    // The note changed meanwhile, and `changed` was handed the newer text.
    for (let later = heard.get(path); later && later !== newest; later = heard.get(path)) {
      newest = later
      current = await later
    }
    if (current === null) return
    known.set(path, current)
    if (pathOf(app, tokensIn(store)[id]) === path) follow(store, id, current)
  }

  const scan = (store: SceneStore, map: OpenMap): void => {
    const state = store.getState()
    const tokens = state?.objects?.tokens
    // Every drag of anything writes the store, many times a second.
    if (tokens === map.tokens) return
    map.tokens = tokens
    const seen = new Map<string, string>()
    for (const [id, token] of Object.entries(tokensIn(store))) {
      const hp = token.resources?.hp
      const path = pathOf(app, token)
      if (path === null || !isHitPoints(hp)) continue
      // The map too: a copied map keeps its tokens' ids.
      const key = JSON.stringify([state?.mapPath, path, hp.max])
      seen.set(id, key)
      if (map.seen.get(id) === key || !hasCharacter(app, path)) continue
      look(store, id, path).catch((error: unknown) => console.warn(`[my-dnd-vault] ${path}: its token was not brought level`, error))
    }
    map.seen = seen
  }

  const attach = (): void => {
    const open = new Set(atlasTabs(app).map(tab => tab.store))
    for (const [store, map] of maps) {
      if (open.has(store)) continue
      map.stop()
      maps.delete(store)
    }
    for (const store of open) {
      if (maps.has(store)) continue
      const map: OpenMap = { stop: () => undefined, tokens: undefined, seen: new Map() }
      maps.set(store, map)
      const stop = store.subscribe?.(() => scan(store, map))
      if (typeof stop === 'function') map.stop = () => void (stop as () => unknown)()
      scan(store, map)
    }
  }

  app.workspace.onLayoutReady(attach)
  plugin.registerEvent(app.workspace.on('layout-change', attach))
  const tokensOf = (path: string): { store: SceneStore; id: string }[] =>
    [...maps.keys()].flatMap(store =>
      Object.entries(tokensIn(store)).flatMap(([id, token]) => (pathOf(app, token) === path ? [{ store, id }] : [])),
    )

  const hear = async (path: string, reading: Promise<number | null>): Promise<void> => {
    const current = await reading
    // A newer change has its own reading, whichever of the two ends first.
    if (heard.get(path) !== reading) return
    if (current === null || current === known.get(path)) return
    known.set(path, current)
    for (const { store, id } of tokensOf(path)) follow(store, id, current)
  }

  plugin.registerEvent(
    app.metadataCache.on('changed', (file, text, cache) => {
      // Forgotten, so a token placed later is not taken for one that has heard.
      if (tokensOf(file.path).length === 0) {
        known.delete(file.path)
        heard.delete(file.path)
        return
      }
      const reading = currentOf(text, cache.frontmatter, wear)
      heard.set(file.path, reading)
      hear(file.path, reading).catch((error: unknown) => console.warn(`[my-dnd-vault] ${file.path}: its token did not follow`, error))
    }),
  )
  plugin.register(() => {
    for (const map of maps.values()) map.stop()
    maps.clear()
  })
}

const tokensIn = (store: SceneStore): Record<string, RawToken> => store.getState()?.objects?.tokens ?? {}

const pathOf = (app: App, token: RawToken | undefined): string | null => linkedNote(app, token)?.path ?? null

/** By the note's properties alone: a monster's token is not worth a read. */
function hasCharacter(app: App, path: string): boolean {
  const file = app.vault.getFileByPath(path)
  return file !== null && isCharacterNote('', app.metadataCache.getFileCache(file)?.frontmatter)
}

/** A character's hit points as its sheet shows them; `null` for any other note, and where it has no maximum. */
async function currentOf(text: string, frontmatter: Record<string, unknown> | undefined, wear: WearSheet): Promise<number | null> {
  if (!isCharacterNote(text, frontmatter)) return null
  const bare = readSheetFromNote(text, fromYaml)
  // Items that cannot be read cost the gear, never the token's hit points.
  const sheet = bare && (await wear(bare, text).catch(() => bare))
  const { current, max } = projectVitals(sheet, extractVitalsFromNote(text)).hp
  return max === null ? null : current
}

function follow(store: SceneStore, id: string, current: number): void {
  untracked(store, () => followNote(store, id, current))
}
