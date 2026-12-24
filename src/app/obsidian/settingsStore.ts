/**
 * The plugin's settings, as Obsidian's side holds them (MYDND-386): the
 * setters every settings row and page calls, the look's store, the device's
 * own store, the campaign's listeners, and what a reload of `data.json` tells
 * them.
 *
 * Split out of `main.ts`, which builds one and hands its members on under the
 * names they had there, so no caller changed. What `data.json` holds, the
 * merge and the one in-memory copy are `../model/settings.ts`, the pure half a
 * `logic` test runs; this is the half that needs an `App` (`saveLocalStorage`,
 * the image picker) or talks to the open panes.
 */
import { Notice, type App } from 'obsidian'

import { pickVaultImage } from '../../characters/host'
import {
  homebrewFolder,
  mergeNoteFolders,
  resolveRuleFolder,
  DEFAULT_LOOK,
  type NoteFoldersSettings,
  PLUGIN_TITLE,
  reasonOf,
  reported,
} from '../../platform'
import { bumpVaultGeneration, type DeviceStore, type LookHost, type LookState, withPage } from '../../platform/host'
import type { BuilderDefaults, BuilderKind } from '../../homebrew'
import type { DdbSettings } from '../../characterModel'
import type { TypeTokenImages, TypeTokenKey } from '../../catalogs'
import { DEFAULT_CLIP_FOLDER } from '../../spellEffects'
import type { MyDndVaultSettings, SettingsStore } from '../model/settings'

/**
 * Every member a caller reaches is an arrow function, so the plugin can hand
 * it on as a property (`plugin.setTypeToken = settings.setTypeToken`) and a
 * caller that passes it on as a callback keeps its `this`.
 */
export class PluginSettings {
  constructor(
    private readonly app: App,
    private readonly store: SettingsStore,
    /**
     * After the active campaign changes, here or by a reload: the sheet-rules
     * check (MYDND-348), which `main.ts` registers after this is built.
     */
    private readonly campaignChanged: () => void,
  ) {}

  private get settings(): MyDndVaultSettings {
    return this.store.current
  }

  /**
   * `data.json` changed on disk from outside (MYDND-377). Re-read it, so the
   * next save here carries that change instead of writing this device's stale
   * copy over it, then tell only what changed: the open panes' look, their
   * campaign, and their lists if a folder they read moved.
   */
  readonly reload = async (): Promise<void> => {
    let changes
    try {
      changes = await this.store.reload()
    } catch (error) {
      // A reader degrades: a file caught mid-sync keeps what this device has.
      console.error(`${PLUGIN_TITLE}: could not re-read data.json`, error)
      return
    }
    if (changes.look) for (const listener of this.lookListeners) listener()
    if (changes.campaign) {
      for (const listener of this.campaignListeners) listener(this.settings.activeCampaignId)
      this.campaignChanged()
    }
    if (changes.folders) bumpVaultGeneration()
  }

  /**
   * Choose the active campaign for every open tab (MYDND-61).
   *
   * Each tab mounts its own `StateProvider`, so the choice is told to all of
   * them — synchronously, before the write, so no tab spends the `saveData`
   * round trip on the old campaign.
   */
  readonly setActiveCampaign = (id: string | null): void => {
    for (const listener of this.campaignListeners) listener(id)
    // `setSettings` assigns before it saves, so the rules read now are the new campaign's.
    // Every tab has switched already; a failed save only means the choice is
    // forgotten at the next launch, so say that rather than nothing (MYDND-376).
    this.setSettings({ activeCampaignId: id }).catch((error: unknown) => {
      new Notice(reported('CZ3K34', `The campaign is switched, but could not be saved for next time: ${reasonOf(error)}`, error))
    })
    this.campaignChanged()
  }

  readonly subscribeCampaign = (listener: (id: string | null) => void): (() => void) => {
    this.campaignListeners.add(listener)
    return () => {
      this.campaignListeners.delete(listener)
    }
  }

  private readonly campaignListeners = new Set<(id: string | null) => void>()

  /**
   * Persist one setting.
   *
   * `saveData` rewrites the whole file, so it takes the merged object rather
   * than a patch. Fire-and-forget from the view's point of view: the React
   * state has already changed, and a failed write means the choice is not
   * remembered next launch — not that the session is wrong.
   */
  readonly setSettings = (patch: Partial<MyDndVaultSettings>): Promise<void> => this.store.set(patch)

  /** Sets or clears (an empty path) the image one creature type's token is made from (MYDND-290). */
  readonly setTypeToken = async (key: TypeTokenKey, path: string): Promise<void> => {
    const typeTokens: TypeTokenImages = { ...this.settings.typeTokens }
    if (path === '') delete typeTokens[key]
    else typeTokens[key] = path
    await this.setSettings({ typeTokens })
  }

  /** The folder the Effect picker browses for clips (MYDND-325); blank goes back to JB2A's. */
  readonly setClipsFolder = async (folder: string): Promise<void> => {
    await this.setSettings({ clipsFolder: folder.trim() || DEFAULT_CLIP_FOLDER })
  }

  /**
   * Changes where notes are read from, and re-reads every open pane at once. No
   * file moves, so no vault event would tell a pane its lists are stale; the
   * generation bump does. Normalised on the way in, so what is saved is what
   * `notesIn` compares against.
   */
  readonly setNoteFolders = async (patch: Partial<NoteFoldersSettings>): Promise<void> => {
    await this.setSettings({ folders: mergeNoteFolders({ ...this.settings.folders, ...patch }) })
    bumpVaultGeneration()
  }

  /** Remembers where a note builder saved, and as which source, for its next note (MYDND-233). */
  readonly setBuilderDefaults = async (kind: BuilderKind, defaults: BuilderDefaults): Promise<void> => {
    await this.setSettings({ homebrewBuilders: { ...this.settings.homebrewBuilders, [kind]: defaults } })
  }

  /**
   * `setSettings` for the nested D&D Beyond group, merged rather than replaced.
   * A moved character folder re-reads every open pane, as `setNoteFolders` and
   * `reload` do; nothing else in the group changes a list (MYDND-460).
   */
  readonly setDdbSettings = async (patch: Partial<DdbSettings>): Promise<void> => {
    const { folder } = this.settings.ddb
    await this.setSettings({ ddb: { ...this.settings.ddb, ...patch } })
    if (patch.folder !== undefined && patch.folder !== folder) bumpVaultGeneration()
  }

  /**
   * The Vault look on or off, from the settings tab's toggle (MYDND-143). Since
   * MYDND-357 it is one of three themes; off goes back to the plugin's own.
   */
  readonly setVaultLook = async (on: boolean): Promise<void> => {
    this.lookHost.setLook({ theme: on ? 'vault' : 'obsidian' })
    await this.saveLook
  }

  /** Lights or puts out the fire behind every open pane, from the settings tab. */
  readonly setEmbers = async (on: boolean): Promise<void> => {
    this.lookHost.setLook({ embers: on })
    await this.saveLook
  }

  /** The last save of the look, so the settings tab's setters can wait for theirs. */
  private saveLook: Promise<void> = Promise.resolve()

  private readonly lookListeners = new Set<() => void>()

  private changeLook(next: Pick<MyDndVaultSettings, 'look' | 'pages' | 'menu'>): void {
    const saved = this.store.set(next)
    this.lookSnapshot = { look: this.settings.look, pages: this.settings.pages, menu: this.settings.menu }
    for (const listener of this.lookListeners) listener()
    this.saveLook = saved
  }

  private lookSnapshot: LookState = { look: DEFAULT_LOOK, pages: {} }

  /**
   * The look's store for every open pane (MYDND-357): one copy, in `data.json`,
   * so a change in the settings modal of one tab, or in this settings tab,
   * repaints every tab at once. The snapshot is a new object only when the
   * look changes, which is what `useSyncExternalStore` compares.
   */
  readonly lookHost: LookHost = {
    get: () => {
      const { look, pages, menu } = this.settings
      if (this.lookSnapshot.look !== look || this.lookSnapshot.pages !== pages || this.lookSnapshot.menu !== menu) {
        this.lookSnapshot = { look, pages, menu }
      }
      return this.lookSnapshot
    },
    subscribe: listener => {
      this.lookListeners.add(listener)
      return () => {
        this.lookListeners.delete(listener)
      }
    },
    setLook: patch => this.changeLook({ look: { ...this.settings.look, ...patch }, pages: this.settings.pages, menu: this.settings.menu }),
    setPage: (route, patch) =>
      this.changeLook({ look: this.settings.look, pages: withPage(this.settings.pages, route, patch), menu: this.settings.menu }),
    setMenu: menu => this.changeLook({ look: this.settings.look, pages: this.settings.pages, menu }),
    // A state without `menu` (an imported look, Reset) keeps the menu.
    replace: state => this.changeLook({ ...state, menu: 'menu' in state ? state.menu : this.settings.menu }),
    pickImage: title =>
      pickVaultImage(
        this.app,
        () =>
          [
            homebrewFolder(this.settings.folders),
            resolveRuleFolder('bestiary', this.settings.folders),
            this.settings.ddb.tokenFolder,
            'atlas-vtt',
          ].filter(f => f !== ''),
        title,
      ),
  }

  /**
   * What this device remembers about the frame (MYDND-337): the rail collapsed
   * and its sections folded. `app.saveLocalStorage` is per vault and per device,
   * as the update check's own preferences are; `data.json` would carry one
   * screen's choice to every device the vault syncs to.
   */
  readonly deviceStore: DeviceStore = {
    get: key => this.app.loadLocalStorage(key) as unknown,
    set: (key, value) => this.app.saveLocalStorage(key, value),
  }

  /**
   * The folder settings as they are *now* (MYDND-184). Handed to every content
   * and state entry point as a getter, never a value: the readers ask on each
   * call, so a changed folder needs nothing rebuilt.
   */
  readonly noteFolders = (): NoteFoldersSettings => this.settings.folders

  /** The character folder, read live: where the roster and the writers look for a character (MYDND-226). */
  readonly characterFolder = (): string => this.settings.ddb.folder
}
