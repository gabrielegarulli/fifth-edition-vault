/**
 * The plugin's `data.json`, as pure logic (MYDND-377): what it holds, how a
 * stored copy is merged over the defaults, and the one in-memory copy every
 * reader and writer goes through.
 *
 * Here and not in `main.ts` so a `logic` test can run it: the store reaches
 * Obsidian only through `SettingsIo` (`loadData` and `saveData`), so the test
 * hands it an in-memory file. `main.ts` builds it and reads `settings` through
 * it; `../obsidian/settingsStore.ts` writes through it and turns `reload`'s
 * answer into the notifications only Obsidian's side can send (the look's
 * listeners, the campaign's, the generation bump).
 *
 * **Why `reload` exists.** With Obsidian Sync or git, `data.json` changes on
 * another device. Before MYDND-377 nothing re-read it, so the next save here
 * wrote this device's stale copy over the newer one. Obsidian now calls the
 * plugin's `onExternalSettingsChange`, which reads the file again through the
 * same merge as `onload`, so the next save writes what the file says plus this
 * device's own change.
 */
import {
  DEFAULT_LOOK,
  DEFAULT_NOTE_FOLDERS,
  type LookSettings,
  mergeLook,
  mergeMenu,
  mergeNoteFolders,
  mergePages,
  type MenuSettings,
  type NoteFoldersSettings,
  type PagesSettings,
} from '../../platform'
import { type BuilderSettings, mergeBuilderSettings } from '../../homebrew'
import { DEFAULT_DDB_SETTINGS, type DdbSettings } from '../../characterModel'
import type { TypeTokenImages } from '../../catalogs'
import { DEFAULT_CLIP_FOLDER } from '../../spellEffects'

/**
 * What belongs in `data.json`, and nothing more.
 *
 * The rule the project turns on is that **content and campaign data live in the
 * vault** — a release delivers only `main.js`, `styles.css` and `manifest.json`,
 * so anything here reaches no other machine and is invisible to search, links
 * and Bases (ADR 0001, Decision 2).
 *
 * `activeCampaignId` is the one thing that genuinely is *not* vault data: it is
 * which campaign this install is looking at, like which pane is open. Writing it
 * to a note would have two machines fighting over it. The campaign's own rules —
 * the loadout system, quirk costs, the magic economy — are in its note; see
 * `campaign/store/campaigns.ts` for where that line is drawn.
 *
 * It holds a **slug**, because a note's name is its identity throughout this
 * plugin. A campaign renamed in Obsidian is followed here, while the plugin
 * runs (`campaign/obsidian/renames.ts`, MYDND-384). One deleted, or renamed
 * with the plugin off, stops resolving, and `CampaignProvider` answers as if
 * nothing were chosen: the only campaign, or `null` among several, never the
 * wrong one (`resolveCampaignId`, MYDND-204).
 */
export interface MyDndVaultSettings {
  activeCampaignId: string | null
  /**
   * The D&D Beyond import's settings, absorbed with the plugin that owned them
   * (MYDND-7).
   *
   * These stretch the rule above, and knowingly. `relayUrl` is unarguably an
   * install-level fact — it names something about *this machine's* egress. The
   * folders are more like a vault preference, and would be defensible in a
   * campaign note; they are here because that is where the plugin this
   * replaced kept them, and moving them would silently reset the folders of an
   * existing install for no gain. Revisit if a second machine ever shares one
   * vault.
   */
  ddb: DdbSettings
  /**
   * How the plugin is drawn (MYDND-357): the theme (the plugin's own, the
   * Vault look of MYDND-143, or Parchment), the accent, the embers, the title
   * font, the game colours and every restyled school, damage type, condition
   * and rarity. It replaced `vaultLook` and `embers`, which `mergeLook` reads
   * once from an older `data.json`. Here because it is this install's screen,
   * not a campaign's rule; the web build keeps a player's own in their browser.
   */
  look: LookSettings
  /**
   * Each page's own settings (MYDND-357), keyed by route: its layout, what a
   * card shows, its sort, its remembered filters and its accent. This
   * install's, for the reason `look` is.
   */
  pages: PagesSettings
  /**
   * The menu the user built in Settings › Menu (MYDND-337): its sections, each
   * a name, an icon and its pages. Absent is the default, today's groups. Here
   * because which pages this install reaches first is its own choice, as the
   * look is; the web build keeps a player's own in their browser.
   */
  menu?: MenuSettings
  /**
   * Where each kind of note lives in this vault (MYDND-184): the rules folder,
   * one folder per catalog where it differs, campaigns and sessions. Here for
   * the reason `ddb.folder` is: the plugin has to know the folders before it can
   * read a single note, so they cannot be in one. See `platform/model/folders.ts`.
   */
  folders: NoteFoldersSettings
  /**
   * Where each note builder last saved, and as which book (MYDND-233): the
   * subfolder of the homebrew folder and the source it offers next time. A fact
   * about this install's authoring, not about a campaign (`state-layer.md`).
   */
  homebrewBuilders: BuilderSettings
  /**
   * The image each creature type's default token is made from (MYDND-290):
   * vault paths, keyed by type and `other`. A key left out draws the plugin's
   * own token. Here because it is this install's choice of art, read before
   * any note is written, and no campaign's rule.
   */
  typeTokens: TypeTokenImages
  /**
   * Where the effect clips are, JB2A's library as a rule (MYDND-325): the
   * folder the Effect picker browses. Read by the full edition only. Here
   * because it is this install's art, as `typeTokens` is, and no campaign's.
   */
  clipsFolder: string
}

export const DEFAULT_SETTINGS: MyDndVaultSettings = {
  activeCampaignId: null,
  ddb: DEFAULT_DDB_SETTINGS,
  look: DEFAULT_LOOK,
  pages: {},
  folders: DEFAULT_NOTE_FOLDERS,
  homebrewBuilders: {},
  typeTokens: {},
  clipsFolder: DEFAULT_CLIP_FOLDER,
}

type StoredSettings = Partial<MyDndVaultSettings> & { vaultLook?: unknown; embers?: unknown }

/**
 * A stored `data.json` (or `null`, a fresh install) over the defaults. The one
 * merge both `onload` and `onExternalSettingsChange` go through, so a file reads
 * the same whichever of them read it.
 */
export function mergeSettings(stored: unknown): MyDndVaultSettings {
  const s: StoredSettings = isRecord(stored) ? stored : {}
  // The two keys the look replaced (MYDND-357): read once, then not written back.
  const { vaultLook, embers, ...current } = s
  return {
    ...DEFAULT_SETTINGS,
    ...current,
    look: mergeLook(current.look, { vaultLook, embers }),
    pages: mergePages(current.pages),
    menu: mergeMenu(current.menu),
    // Nested, so a `data.json` written before a key existed gains its default
    // rather than `undefined`. A shallow merge would have replaced the whole
    // object and left every new setting unset.
    ddb: { ...DEFAULT_DDB_SETTINGS, ...current.ddb },
    folders: mergeNoteFolders(current.folders),
    homebrewBuilders: mergeBuilderSettings(current.homebrewBuilders),
    typeTokens: { ...current.typeTokens },
  }
}

/**
 * What a reload changed, in the terms of who has to be told: the look's
 * listeners (`look`, `pages`, `menu`), the campaign's (`activeCampaignId`),
 * and every pane's lists (`folders`, or the character folder, which the roster
 * and the writers read live).
 */
export interface SettingsChanges {
  look: boolean
  campaign: boolean
  folders: boolean
}

export const NO_CHANGES: SettingsChanges = { look: false, campaign: false, folders: false }

/** How `SettingsStore` reaches the file: the plugin's `loadData` and `saveData`. */
export interface SettingsIo {
  load(): Promise<unknown>
  save(settings: MyDndVaultSettings): Promise<void>
}

/**
 * Where the in-memory copy is kept. The plugin passes its own `settings`
 * property, which Obsidian's `Plugin` declares and so cannot be a getter, so
 * there is still one copy; a test leaves it out and the store keeps its own.
 */
export interface SettingsHolder {
  get(): MyDndVaultSettings
  set(settings: MyDndVaultSettings): void
}

/**
 * The one in-memory copy of `data.json`. Every write goes through `set`, which
 * changes the copy before it saves, so a reader after `set` sees the new value
 * without waiting on the disk.
 */
export class SettingsStore {
  private readonly holder: SettingsHolder

  constructor(
    private readonly io: SettingsIo,
    holder?: SettingsHolder,
  ) {
    let own: MyDndVaultSettings = { ...DEFAULT_SETTINGS }
    this.holder = holder ?? {
      get: () => own,
      set: settings => {
        own = settings
      },
    }
  }

  get current(): MyDndVaultSettings {
    return this.holder.get()
  }

  private set current(settings: MyDndVaultSettings) {
    this.holder.set(settings)
  }

  /** `onload`'s read: whatever the file says, over the defaults. */
  async load(): Promise<void> {
    this.current = mergeSettings(await this.io.load())
  }

  /**
   * Re-read the file after another device changed it, and say what changed.
   *
   * Writes nothing. A slice the file left as it was keeps its object, so a
   * reload that changed only the folders does not hand the look's
   * `useSyncExternalStore` a new snapshot. A file that is gone or not an object
   * (a sync caught halfway) changes nothing: the defaults would otherwise
   * overwrite every setting this device has.
   */
  async reload(): Promise<SettingsChanges> {
    const stored = await this.io.load()
    if (!isRecord(stored)) return NO_CHANGES
    const next = mergeSettings(stored)
    // Compared with the copy as it is *now*, not before the read: a `set`
    // during the read must not be undone by a stale comparison.
    const prev = this.current
    const merged = { ...next } as Record<string, unknown>
    const old = prev as unknown as Record<string, unknown>
    let changed = false
    for (const key of new Set([...Object.keys(old), ...Object.keys(merged)])) {
      if (sameValue(old[key], merged[key])) merged[key] = old[key]
      else changed = true
    }
    if (!changed) return NO_CHANGES
    this.current = merged as unknown as MyDndVaultSettings
    const now = this.current
    return {
      look: now.look !== prev.look || now.pages !== prev.pages || now.menu !== prev.menu,
      campaign: now.activeCampaignId !== prev.activeCampaignId,
      folders: now.folders !== prev.folders || now.ddb.folder !== prev.ddb.folder,
    }
  }

  /** Change the copy, then save all of it: `saveData` rewrites the whole file. */
  set(patch: Partial<MyDndVaultSettings>): Promise<void> {
    this.current = { ...this.current, ...patch }
    return this.io.save(this.current)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Structural equality over JSON-shaped values, key order ignored. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a).filter(k => a[k] !== undefined)
  const other = Object.keys(b).filter(k => b[k] !== undefined)
  return keys.length === other.length && keys.every(k => sameValue(a[k], b[k]))
}
