// The plugin's entry: settings, the view, ribbon icons, commands, the fences,
// and the services each edition builds.

import { Notice, Plugin, requestUrl } from 'obsidian'

import { registerTableLog, resolveAtlasDice } from './dice/host'
import type { RequestUrlFn } from './platform'
import {
  type CharacterSaveHost,
  renderCharsheetFence,
  installVaultSheetTemplate,
  rebuildVaultCharacter,
  registerAtlasCounterFold,
  registerSheetRulesResync,
  saveVaultCharacter,
  atlasHost,
  characterNoteStores,
} from './characters/host'
import { renderSheetFence, SHEET_FENCE } from './app/obsidian/sheetFence'
import { type AtlasApplied, VAULT_SHEET_TEMPLATE_ID, DDB_ID_KEY, createCharacterStores, type SheetApi, storeCatalogsOf } from './characters'
import type { OnlineHost } from './app/obsidian/onlineHost'
import { HomebrewTemplates, SrdNotes, SpellItemView } from './catalogs/host'
import { SPELL_VIEW_TYPE, createVaultCompendium } from './compendium/host'
import { MyDndVaultSettingTab } from './app/obsidian/SettingTab'
import {
  campaignsFolder,
  sessionsFolder,
  DESTINATIONS,
  noteBuilderPath,
  PLUGIN_TITLE,
  type PaneTarget,
  memoOnChanges,
  touchesFolder,
} from './platform'
import { registerMapCleanup, registerTokensFollowSheets } from './spellEffects/host'
import { BUILDER_KINDS, BUILDER_LABEL } from './homebrew'
import { detachVaultJournal, ObsidianStateVault, vaultJournal } from './platform/host'
import { isLocalId, itemDataSource, overlayNote } from './characterModel'
import type { SheetRules, VaultCharacterJson } from './characterModel'
import { VaultItemView, VIEW_TYPE } from './app/obsidian/view'
import { DEFAULT_SETTINGS, type MyDndVaultSettings, SettingsStore } from './app/model/settings'
import { PluginSettings } from './app/obsidian/settingsStore'
import { Updates } from './app/obsidian/updates'
import { activeCampaignRules, createActivity, createCampaigns, LOG_DEPENDANT, reboundChoice, resolveCampaignId } from './campaign'
import { registerCampaignRenames } from './campaign/host'
import { GM_CAMPAIGN_DEPENDANTS } from './gm'
import '../styles/index.css'

export type { DdbSettings } from './characterModel'
export type { MyDndVaultSettings } from './app/model/settings'

export default class MyDndVaultPlugin extends Plugin {
  /**
   * The settings as they are now. Never assigned here: `store` holds this
   * property as its copy, and a change goes through a setter, which saves.
   */
  settings: MyDndVaultSettings = { ...DEFAULT_SETTINGS }

  /**
   * `data.json`, read and written in one place (MYDND-377): `onload` reads it,
   * every setter writes through it, and `onExternalSettingsChange` re-reads it.
   * The settings themselves, and why each is in `data.json`, are
   * `app/model/settings.ts`.
   */
  private readonly store = new SettingsStore(
    {
      load: () => this.loadData() as Promise<unknown>,
      save: settings => this.saveData(settings),
    },
    {
      get: () => this.settings,
      set: settings => {
        this.settings = settings
      },
    },
  )

  /**
   * The setters, the look's store, the device's store and the campaign's
   * listeners (MYDND-386): `app/obsidian/settingsStore.ts`. Handed on below
   * under the names every caller already used.
   */
  private readonly settingsHost = new PluginSettings(this.app, this.store, () => this.sheetRules.check())

  readonly setSettings = this.settingsHost.setSettings
  readonly setActiveCampaign = this.settingsHost.setActiveCampaign
  readonly subscribeCampaign = this.settingsHost.subscribeCampaign
  readonly setTypeToken = this.settingsHost.setTypeToken
  readonly setClipsFolder = this.settingsHost.setClipsFolder
  readonly setNoteFolders = this.settingsHost.setNoteFolders
  readonly setBuilderDefaults = this.settingsHost.setBuilderDefaults
  readonly setDdbSettings = this.settingsHost.setDdbSettings
  readonly setVaultLook = this.settingsHost.setVaultLook
  readonly setEmbers = this.settingsHost.setEmbers
  readonly lookHost = this.settingsHost.lookHost
  readonly deviceStore = this.settingsHost.deviceStore
  readonly noteFolders = this.settingsHost.noteFolders
  readonly characterFolder = this.settingsHost.characterFolder

  /** The sheet-rules check (MYDND-348), registered in `onload`. */
  private sheetRules: { check(): void } = { check: () => {} }

  /**
   * Obsidian's HTTP client, exposed so the DDB modules can take it injected.
   *
   * `src/ddbImport/model/` imports nothing from `obsidian`, which is what lets the whole
   * fetch path — including the test asserting **no request ever carries a
   * `Referer`** — run in plain Node against a recording fake. Handing the real
   * one over here is the single place that seam is closed.
   */
  readonly requestUrl: RequestUrlFn = requestUrl

  /**
   * The D&D Beyond import and web Sync (MYDND-133), or `null` in the SRD
   * edition, which ships neither: no D&D Beyond address and no Supabase project
   * in a build handed to strangers. Read in place, so `vite build --mode srd`
   * drops the class and everything it imports (see `online/obsidian/online.ts`,
   * `edition.ts`). The view, the bar and the settings tab take `null` as "no
   * network", as the web build and the page tests already did. Typed by
   * `OnlineHost`, not the class, so the edition names nothing private (MYDND-200).
   */
  readonly online: OnlineHost | null = null

  /**
   * The SRD edition's own notes, installed from the bundle (MYDND-185), or
   * `null` in the full plugin, which reads the lore vault. Read in place for
   * the reason `online` is: the full build drops the class and the seeder.
   */
  readonly srdNotes: SrdNotes | null = (new SrdNotes(this))

  /**
   * The SRD edition's update notice and What's new (MYDND-215), or `null` in
   * the full plugin, which `install:plugin` installs and so has no release to
   * be told about. Its hourly check is the edition's one request, made only
   * while **Check for updates** is on; see `app/obsidian/updates.ts`.
   */
  readonly updates: Updates | null = (new Updates(this))

  /**
   * What other plugins may ask of our character sheets (MYDND-556), at
   * `app.plugins.plugins[id].api`: `characters/store/sheetApi.ts`, and ADR 0017.
   * Built when first asked for, which is never in most vaults.
   */
  get api(): SheetApi {
    return (this.sheetApi ??= characterNoteStores(this.app, this).sheetApi())
  }
  private sheetApi: SheetApi | null = null

  /** The settings tab, whose rows the settings modal draws too (MYDND-357). Set in `onload`. */
  settingTab: MyDndVaultSettingTab | null = null

  /** "Add homebrew templates" (MYDND-236), in both editions. */
  readonly homebrewTemplates = new HomebrewTemplates(this)

  async onload(): Promise<void> {
    // Loaded before the view is registered: Obsidian restores a leaf from the
    // last session as soon as it is, and the view reads these on mount.
    await this.store.load()

    this.settingTab = new MyDndVaultSettingTab(this.app, this)

    this.addSettingTab(this.settingTab)

    this.registerView(VIEW_TYPE, leaf => new VaultItemView(leaf, this))
    // The window Ctrl+click on a sheet spell opens (MYDND-60).
    this.registerView(SPELL_VIEW_TYPE, leaf => new SpellItemView(leaf, this.noteFolders))

    this.addRibbonIcon('dice-6', `Open ${PLUGIN_TITLE}`, () => {
      void this.activateView()
    })

    // Sync's ribbon icon and the commands that reach a server (MYDND-133).
    this.online?.register()
    this.srdNotes?.register()
    this.updates?.register()
    this.homebrewTemplates.register()
    // A rule that moves AC re-syncs every character's `ac` property (MYDND-348).
    this.sheetRules = registerSheetRulesResync(this, {
      campaignRules: this.campaignRules,
      characterFolder: this.characterFolder,
      campaignsFolder: () => campaignsFolder(this.settings.folders),
      noteFolders: this.noteFolders,
    })
    // A slot, a use or a hit die spent on Atlas's card reaches the sheet (MYDND-436).
    registerAtlasCounterFold(this, {
      campaignRules: this.campaignRules,
      characterFolder: this.characterFolder,
      noteFolders: this.noteFolders,
    })
    // A renamed campaign takes its log, encounter and saved encounters with it,
    // and stays the chosen one (MYDND-384).
    registerCampaignRenames(this, {
      campaignsFolder: () => campaignsFolder(this.settings.folders),
      sessionsFolder: () => sessionsFolder(this.settings.folders),
      dependants: () => [LOG_DEPENDANT, ...GM_CAMPAIGN_DEPENDANTS],
      onRenamed: rename => {
        const chosen = reboundChoice(this.settings.activeCampaignId, rename)
        if (chosen !== this.settings.activeCampaignId) this.setActiveCampaign(chosen)
      },
    })

    // What players roll in Atlas Online itself gets its line too (MYDND-435).
    const log = createActivity(new ObsidianStateVault(this.app), undefined, () => sessionsFolder(this.settings.folders))
    registerTableLog(this, { append: (campaign, line) => log.append(campaign, line), campaign: this.campaignInPlay })

    const fenceCompendium = createVaultCompendium(this.app, this.noteFolders)
    // A character's token on the map keeps to its sheet's hit points (MYDND-437),
    // what is worn included (MYDND-449).
    const items = itemDataSource(fenceCompendium)
    registerTokensFollowSheets(this, (sheet, text) => overlayNote(sheet, text, items, undefined, this.campaignRules()))

    // Nothing of ours stays on a map once the plugin is off, or its tab closed (MYDND-463).
    registerMapCleanup(this)

    this.addCommand({
      id: 'open-view',
      name: `Open ${PLUGIN_TITLE}`,
      callback: () => {
        void this.activateView()
      },
    })

    // The search, from anywhere in Obsidian (MYDND-311). No default hotkey: the
    // pane's own Ctrl/Cmd+K covers it there, and a bound one is the user's.
    this.addCommand({
      id: 'search-vault',
      name: 'Search the vault',
      icon: 'search',
      callback: () => {
        void this.searchVault()
      },
    })

    // One per section, now that each can be its own tab (MYDND-61): the palette
    // is the keyboard's way to the tab you want to pin. The id is derived from
    // the path, so it is stable for as long as the route is — which is what a
    // hotkey bound to it is keyed on.
    for (const d of DESTINATIONS) {
      this.addCommand({
        id: `open-section-${d.path === '/' ? 'home' : d.path.slice(1).replace(/\//g, '-')}`,
        name: `Open ${d.label}`,
        icon: d.icon,
        callback: () => {
          void this.openSection(d.path)
        },
      })
    }

    // The sheet renders wherever Obsidian renders the note, not only in our
    // pane — reading view, a split, an embed.
    this.registerMarkdownCodeBlockProcessor('charsheet', (source, el, ctx) => {
      renderCharsheetFence(this.app, fenceCompendium, source, el, ctx, this.campaignRules)
    })
    // The sheet of the note it is rendered *for*: our template's whole body,
    // so Atlas VTT's card draws this plugin's sheet (MYDND-191).
    this.registerMarkdownCodeBlockProcessor(SHEET_FENCE, (_source, el, ctx) => {
      renderSheetFence(this, el, ctx)
    })

    this.registerCharacterCommands()

    // "New homebrew spell" and the rest (MYDND-233): the builder's route, in
    // the tab already showing it or a new one.
    for (const kind of BUILDER_KINDS) {
      this.addCommand({
        id: `new-homebrew-${kind}`,
        name: `New homebrew ${BUILDER_LABEL[kind]}`,
        icon: 'file-plus',
        callback: () => {
          void this.openSection(noteBuilderPath(kind))
        },
      })
    }
  }

  /**
   * The commands absorbed with `obsidian-vault-characters` (MYDND-7) that work
   * offline. The ones that reach D&D Beyond are `Online.register`.
   *
   * The roster and the sheet are *routes* in the one pane now rather than a
   * second `ItemView`, so there is no "open the character roster" command —
   * opening the pane and going to Characters is the same journey.
   */
  private registerCharacterCommands(): void {
    // A Vault character's equivalent of D&D Beyond's re-sync — and it shows
    // only on one, so the two commands are never offered for the same note.
    this.addCommand({
      id: 'rebuild-vault-character',
      name: 'Rebuild this character’s sheet from its choices',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile()
        if (!file) return false
        const id: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[DDB_ID_KEY]
        if (!isLocalId(id)) return false
        if (!checking) void this.rebuildVaultCharacter(file.path)
        return true
      },
    })

    this.addCommand({
      id: 'check-atlas-bridge',
      name: 'Check the Atlas VTT dice bridge',
      callback: () => {
        const dice = resolveAtlasDice(this.app)
        if (!dice) {
          new Notice('No Atlas VTT scene found. Open a map in Atlas, then run this again.')
          return
        }
        const result = dice.rollDice('1d20', { type: 'statblock', abilityName: 'Bridge test' })
        new Notice(
          typeof result?.total === 'number'
            ? `Bridge is live — rolled 1d20 and got ${result.total}. Check the Atlas roll log.`
            : 'Found the dice tool but it returned nothing recognisable.',
        )
      },
    })
  }

  /**
   * Bake, project and write a Vault character (MYDND-23, ADR 0007).
   *
   * With no `targetPath` it is a new character and gets a fresh `local:` id;
   * with one, the note's own id is kept, so a rebuild rewrites the character in
   * place rather than minting a second identity for it. Content and state are
   * built per call, the way the view builds them per mount — both are stateless.
   *
   * Returns the note's path, or `null` when the write was refused; the reason
   * is always on screen.
   */
  async saveVaultCharacter(json: VaultCharacterJson, targetPath: string | null = null, opened: VaultCharacterJson | null = null): Promise<string | null> {
    return saveVaultCharacter(this.app, this.characterSaveHost(), json, targetPath, opened)
  }

  /** Re-project a Vault character's charsheet from its own vault-character fence. */
  rebuildVaultCharacter(path: string): Promise<boolean> {
    return rebuildVaultCharacter(this.app, this.characterSaveHost(), path)
  }

  /** What a save reads from the plugin, the settings as they are at that moment. */
  characterSaveHost(): CharacterSaveHost {
    return { ddb: this.settings.ddb, noteFolders: this.noteFolders, campaignRules: this.campaignRules }
  }

  /**
   * Bring every character note in step with the Atlas settings now (MYDND-190):
   * `statblock` and the template mirror. Answers how many notes changed, and
   * which kept lists somebody typed (MYDND-475).
   */
  async applyAtlasSettings(): Promise<AtlasApplied> {
    const { exposeToAtlas, atlasTemplateId } = this.settings.ddb
    const compendium = createVaultCompendium(this.app, this.noteFolders)
    const { characters } = createCharacterStores(new ObsidianStateVault(this.app), this.characterFolder, undefined, storeCatalogsOf(compendium, atlasHost(this.app)))
    return characters.applyAtlasSettings({ exposeToAtlas, atlasTemplateId })
  }

  /**
   * Write our own Atlas template into the vault and choose it (MYDND-191).
   * Notes follow on the next write, or at once with `applyAtlasSettings`.
   */
  async useVaultSheetTemplate(): Promise<'created' | 'updated' | 'unchanged'> {
    const outcome = await installVaultSheetTemplate(this.app)
    await this.setDdbSettings({ atlasTemplateId: VAULT_SHEET_TEMPLATE_ID })
    return outcome
  }

  /**
   * `data.json` changed on disk from outside, as a rule another device's save
   * arriving by Obsidian Sync or git (MYDND-377). Re-read it, so the next save
   * here carries that change instead of writing this device's stale copy over
   * it, then tell only what changed: the open panes' look, their campaign, and
   * their lists if a folder they read moved. Obsidian's own settings tab, if it
   * is open, shows the new values when it is next drawn.
   */
  async onExternalSettingsChange(): Promise<void> {
    await this.settingsHost.reload()
  }

  onunload(): void {
    // Obsidian detaches leaves of a deregistered view type itself. Doing it
    // here as well races with its own teardown.
    // The vault journal outlives every page, so it is detached here, or a
    // disabled plugin's listeners would stay on the vault (MYDND-374).
    detachVaultJournal(this.app)
  }

  /**
   * The active campaign's rules (MYDND-278, MYDND-344). The loadout overlay and
   * armour masteries ask on every character read. The choice of campaign is in
   * `data.json`, its rules in its note.
   *
   * Kept until a change touches the campaigns folder or the optional features
   * (MYDND-382): it listed the campaigns, and read the optional features, on
   * every read. The active campaign and the folder are the key, since neither
   * is a file; a moved folder setting also bumps the journal to `'all'`.
   */
  readonly campaignRules: () => SheetRules = memoOnChanges({
    changes: () => vaultJournal(this.app),
    key: () => `${this.settings.activeCampaignId ?? ''}|${campaignsFolder(this.settings.folders)}`,
    touches: path =>
      touchesFolder(campaignsFolder(this.settings.folders), path) ||
      (false),
    build: (): SheetRules => {
      const rules = activeCampaignRules(
        createCampaigns(new ObsidianStateVault(this.app), () => campaignsFolder(this.settings.folders)).list(),
        this.settings.activeCampaignId,
      )
      // The SRD edition's fold drops armour masteries with the branch (MYDND-345).
      return rules
    },
  })

  /** The campaign in play as the pages have it: the chosen one, or the vault's only one (MYDND-204). */
  readonly campaignInPlay = (): string | null =>
    resolveCampaignId(
      createCampaigns(new ObsidianStateVault(this.app), () => campaignsFolder(this.settings.folders)).list(),
      this.settings.activeCampaignId,
    )

  /**
   * Obsidian's settings, open on this plugin's tab. `setting` is not in
   * `obsidian.d.ts`, though every plugin that links to its own tab uses it;
   * optional-called, so if a release drops it the menu item does nothing
   * rather than throwing.
   */
  openSettingTab(): void {
    const setting = (this.app as typeof this.app & { setting?: { open(): void; openTabById(id: string): unknown } })
      .setting
    setting?.open()
    setting?.openTabById(this.manifest.id)
  }

  /**
   * Reveals the existing view if one is open, rather than stacking a second
   * copy on every ribbon click. Opens in the main area, not a sidebar — the app
   * needs the width.
   */
  private async activateView(): Promise<void> {
    const { workspace } = this.app

    const existing = workspace.getLeavesOfType(VIEW_TYPE)
    if (existing.length > 0) {
      await workspace.revealLeaf(existing[0])
      return
    }

    const leaf = workspace.getLeaf('tab')
    await leaf.setViewState({ type: VIEW_TYPE, active: true })
    await workspace.revealLeaf(leaf)
  }

  /**
   * "Search the vault" (MYDND-311): the plugin's tab in front if one is, else
   * the first, else a new one on Home; then its search box takes focus.
   */
  private async searchVault(): Promise<void> {
    const { workspace } = this.app
    const active = workspace.getActiveViewOfType(VaultItemView)
    let leaf = active?.leaf ?? workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null
    if (!leaf) {
      leaf = workspace.getLeaf('tab')
      await leaf.setViewState({ type: VIEW_TYPE, active: true })
    }
    await workspace.revealLeaf(leaf)
    workspace.setActiveLeaf(leaf, { focus: true })
    if (leaf.view instanceof VaultItemView) leaf.view.focusSearch()
  }

  /**
   * Open `path` in a new tab, split or window (MYDND-61) — what a modified
   * click, a middle-click, the right-click menu, or any click in a pinned tab
   * asks for. The route travels as the view's state, which is also how the
   * layout restores it.
   */
  async openRoute(path: string, target: PaneTarget): Promise<void> {
    const { workspace } = this.app
    // Two overloads, and a `PaneTarget` union matches neither on its own.
    const leaf = target === 'split' ? workspace.getLeaf('split', 'vertical') : workspace.getLeaf(target)
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { path } })
    await workspace.revealLeaf(leaf)
  }

  /**
   * A section from the command palette: the tab already showing it if there is
   * one, else a new tab. Reusing is the difference between a palette that finds
   * your pinned Bestiary and one that stacks a second copy beside it.
   */
  private async openSection(path: string): Promise<void> {
    const open = this.app.workspace
      .getLeavesOfType(VIEW_TYPE)
      .find(leaf => leaf.view instanceof VaultItemView && leaf.view.route === path)
    if (open) {
      await this.app.workspace.revealLeaf(open)
      return
    }
    await this.openRoute(path, 'tab')
  }
}
