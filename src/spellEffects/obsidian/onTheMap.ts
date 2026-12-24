// What this plugin has on an Atlas map right now, and how to take it off
// (MYDND-463): one list, so turning the plugin off or closing the map's tab
// leaves nothing of ours behind.

import type { App, Plugin } from 'obsidian'

import { atlasTabs, type SceneStore } from './scene'

interface Standing {
  takeDown: () => void
  /** The map it goes with when that map's tab closes; absent for what ends by itself in seconds. */
  store?: SceneStore
}

const standing = new Set<Standing>()

/** Set as the plugin unloads. A reload runs a new copy of this module, so it is never set back. */
let off = false

/** Whether the plugin has been turned off: a cast still finishing draws nothing more. */
export const mapIsOff = (): boolean => off

/**
 * Notes something of ours as being on the map, or waiting on it, until the
 * answer is called. `takeDown` runs at most once, and only if it is still there.
 *
 * Give it the map's `store` only if it stays until somebody acts (a highlight,
 * a pick): that is what a closed tab would leave listening. An effect or a bolt
 * ends on its own timer, and writing to a map that is closing is not worth it.
 *
 * **A template the GM chose to keep is never noted.** It is an object of their
 * map, saved with it and on its undo history.
 */
export function trackOnMap(takeDown: () => void, store?: SceneStore): () => void {
  const entry: Standing = { takeDown, store }
  standing.add(entry)
  return () => {
    standing.delete(entry)
  }
}

function takeDown(entries: readonly Standing[]): void {
  for (const entry of entries) {
    // Taking one down can take another with it.
    if (!standing.delete(entry)) continue
    try {
      entry.takeDown()
    } catch (error) {
      // A map half gone must not keep the rest up.
      console.warn('[my-dnd-vault] something could not be taken off the map', error)
    }
  }
}

/** Takes everything of ours off every map. */
export const clearMaps = (): void => takeDown([...standing])

/** Takes down what was waiting on a map whose tab is no longer open. */
export function clearClosedMaps(app: App): void {
  const waiting = [...standing].filter(entry => entry.store)
  if (waiting.length === 0) return
  const open = new Set(atlasTabs(app).map(tab => tab.store))
  takeDown(waiting.filter(entry => entry.store && !open.has(entry.store)))
}

/** With the plugin: its maps are cleared as it unloads, and as each map's tab closes. */
export function registerMapCleanup(plugin: Pick<Plugin, 'app' | 'registerEvent' | 'register'>): void {
  plugin.registerEvent(plugin.app.workspace.on('layout-change', () => clearClosedMaps(plugin.app)))
  plugin.register(() => {
    off = true
    clearMaps()
  })
}

/**
 * Stops any map pick or area placement currently under way, so one click on
 * the map can never answer two casts.
 */
let activeInteraction: { stop: () => void; forget: () => void } | null = null

export function setActiveInteraction(stop: (() => void) | null, store?: SceneStore): void {
  const prev = activeInteraction
  prev?.forget()
  activeInteraction = stop && { stop, forget: trackOnMap(stop, store) }
  if (prev && prev.stop !== stop) prev.stop()
}

export function clearActiveInteraction(stop: () => void): void {
  if (activeInteraction?.stop !== stop) return
  activeInteraction.forget()
  activeInteraction = null
}
