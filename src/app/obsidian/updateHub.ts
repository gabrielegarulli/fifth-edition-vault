import type { App, EventRef, Plugin, PluginManifest } from 'obsidian'

import { releases } from '../model/releaseNotes'
import { HUB_API, hubNotes, hubOf, type UpdateHubApi } from '../model/updateHub'
import { PUBLIC_REPO } from '../model/updates'

/**
 * Fifth Edition Vault in Atlas VTT's Update Hub (MYDND-511): Atlas 0.25's
 * updates window shows the plugin's release notes, and Atlas says when a newer
 * release is out. `updates.ts` owns this, and stays quiet while Atlas has us.
 *
 * Atlas may load before this plugin, after it, or be turned off and on again.
 * So its API is looked up at once and again on each `atlas-vtt:api-ready`, and
 * forgotten on `atlas-vtt:api-unload`. An API is never kept past that.
 */
const ATLAS_PLUGIN_ID = 'atlas-vtt'
const API_READY = 'atlas-vtt:api-ready'
const API_UNLOAD = 'atlas-vtt:api-unload'

/** The slice of the plugin this uses. */
export interface HubPlugin {
  app: App
  manifest: PluginManifest
  register: Plugin['register']
  registerEvent: Plugin['registerEvent']
}

/** `Workspace.on` for the events of another plugin, which Obsidian's types do not list. */
interface ForeignEvents {
  on(name: string, callback: () => void): EventRef
}

export class UpdateHub {
  private hub: UpdateHubApi | null = null
  private leave: (() => void) | null = null

  /** `wanted` is asked each time: **Check for updates** off keeps the plugin out of the Hub too. */
  constructor(
    private readonly plugin: HubPlugin,
    private readonly wanted: () => boolean,
  ) {}

  /** Whether Atlas is the one looking for updates now. */
  get joined(): boolean {
    return this.leave !== null
  }

  register(): void {
    const events = this.plugin.app.workspace as unknown as ForeignEvents
    this.plugin.registerEvent(events.on(API_READY, () => this.refresh()))
    this.plugin.registerEvent(
      events.on(API_UNLOAD, () => {
        // Atlas has dropped everyone by now; there is nothing to leave.
        this.hub = null
        this.leave = null
      }),
    )
    this.plugin.register(() => this.signOut())
    this.refresh()
  }

  /** Joins or leaves, as the switch and the Atlas that is running now say. */
  refresh(): void {
    const hub = this.wanted() ? this.find() : null
    if (hub === this.hub) return
    this.signOut()
    if (!hub) return
    try {
      this.leave = hub.signIn({
        id: this.plugin.manifest.id,
        repository: PUBLIC_REPO,
        needsApi: HUB_API,
        notes: hubNotes(releases(), this.plugin.manifest.version),
      })
      this.hub = hub
    } catch (e) {
      // Our own check goes on, since nobody else is looking.
      console.error("Fifth Edition Vault could not join Atlas VTT's updates window", e)
    }
  }

  private find(): UpdateHubApi | null {
    const { plugins } = this.plugin.app as unknown as { plugins?: { plugins?: Record<string, { api?: unknown } | undefined> } }
    return hubOf(plugins?.plugins?.[ATLAS_PLUGIN_ID]?.api)
  }

  private signOut(): void {
    this.leave?.()
    this.leave = null
    this.hub = null
  }
}
