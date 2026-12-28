// The plugin's providers (MYDND-200): the domain stores and slots the
// Obsidian host gives the UI, and the settings modal's native rows (MYDND-357),
// which the settings tab draws so a `data.json` value keeps one editor.
import { type App, Keymap, Menu, Notice, Platform } from 'obsidian'
import type { ComponentProps, ReactNode } from 'react'

import { DomainProviders } from '../ui/context'
import type { NativeSection, NativeSettings } from '../ui/settings/native'
import { drawSettingGroups } from './SettingTab'
import type { Content } from '../model/content'
import { convertDdbCharacter, type ConvertInput, pickVaultImage } from '../../characters/host'
import { RollProvider } from '../../dice/host'
import { BUILDER_KINDS } from '../../homebrew'
import { HomebrewProvider, NoteBuilderPage, obsidianHomebrewHost, obsidianImportedNotes } from '../../homebrew/host'
import { fetchDdbPayload, NEW_NOTE_CATALOG, type NewNote } from '../../ddbConvert'
import type { ConversionCatalog } from '../../choices'
import type MyDndVaultPlugin from '../../main'
import { ObsidianProvider } from '../../platform/host'
import type { PaneHost } from '../../platform/host'
import type { State } from '../model/state'
import { FiveEToolsImportCoordinator } from '../../importers'
import { writableVaultFromApp } from '../../importers/host'
import { obsidianTokenArt } from '../../catalogs/host'
import type { TokenArtHost } from '../../catalogs'

/**
 * The providers every mount of the app's pages needs, above the router: the
 * host `App`, every domain's provider with the plugin's callbacks
 * (`DomainProviders`, MYDND-199), and the roll log. One copy for the view and for the ` ```vault-sheet ` fence
 * (MYDND-191), so a sheet on an Atlas card writes exactly as the pane's does.
 *
 * The split between them is the architecture: the content and state layers
 * take a `VaultSource` / `StateVault` and are testable in plain Node;
 * `ObsidianProvider` carries the real `App`.
 */
export function HostProviders({
  app,
  plugin,
  content,
  state,
  children,
}: {
  app: App
  plugin: MyDndVaultPlugin
  content: Content
  state: State
  children: ReactNode
}) {
  // `null` in the SRD edition: no import, no convert, no Sync (MYDND-133).
  const { online, srdNotes } = plugin
  return (
    <ObsidianProvider app={app}>
      <DomainProviders
        content={content}
        state={state}
        // The look, from `data.json`: one store for every tab (MYDND-357).
        look={plugin.lookHost}
        // The rail's collapse and folds: this device's, not the vault's (MYDND-337).
        device={plugin.deviceStore}
        nativeSettings={nativeSettingsFor(plugin)}
        initialCampaignId={plugin.settings.activeCampaignId}
        onCampaignChange={plugin.setActiveCampaign}
        subscribeCampaign={plugin.subscribeCampaign}
        importCharacter={
          online
            ? async (ddbId, targetPath) => {
                const file = targetPath ? app.vault.getFileByPath(targetPath) : null
                const outcome = await online.importDdbCharacter(ddbId, file)
                return outcome !== null
              }
            : undefined
        }
        saveVaultCharacter={(json, targetPath, opened) => plugin.saveVaultCharacter(json, targetPath ?? null, opened ?? null)}
        rebuildVaultCharacter={path => plugin.rebuildVaultCharacter(path)}
        pickPortrait={() => pickVaultImage(app, () => [plugin.settings.ddb.folder, plugin.settings.ddb.tokenFolder])}
        ddbConvert={ddbConvertFor(plugin)}
        // The sheet's slots for the private domains (MYDND-200, MYDND-344).
        // Guarded in place, so the SRD edition's fold drops each import with the branch.
        ddb={undefined}
        QuirkList={undefined}
        armourMasteries={undefined}
        // The private domains (MYDND-200). Guarded in place, so the SRD
        // edition's fold leaves `undefined` and drops `privateProvidersFor`,
        // its cache and their imports.
        privateProviders={undefined}
        // The SRD edition's own notes (MYDND-185); `null` in the full plugin.
        srdNotes={
          srdNotes
            ? {
                notes: srdNotes.notes,
                install: onProgress => srdNotes.install(onProgress),
                openSettings: () => plugin.openSettingTab(),
              }
            : undefined
        }
        noteBuilder={noteBuilderFor(plugin)}
        builderKinds={BUILDER_KINDS}
        // A monster's token art, then Atlas's own import (MYDND-290), in both editions.
        tokenArt={tokenArtFor(plugin)}
        // The effect clips (MYDND-325), the full edition's only: guarded in
        // place, so the SRD edition's fold drops the library with the branch.
        clipLibrary={undefined}
        // The spells' own animations (MYDND-339) play in both editions: 0.4.0
        // ships them as they are (MYDND-340), so no `spellAnimations` is passed.
        // The 5etools import (MYDND-287), in both editions: JSON in the vault
        // into notes under the homebrew folder the settings name.
        importFiveETools={async (path, category, onProgress) => {
          const coordinator = new FiveEToolsImportCoordinator(writableVaultFromApp(app), message => new Notice(message), plugin.noteFolders)
          return coordinator.import(path, category, onProgress)
        }}
      >
        {/* Inside `ObsidianProvider` because it needs the host `App` for the
            Atlas walk, and outside the router because the roll log is per
            *session*, not per route: navigating away from the sheet and back
            must not empty it. It is per mount, though: a roll made in one tab
            (or card) is logged there, and in Atlas. */}
        <RollProvider>{children}</RollProvider>
      </DomainProviders>
    </ObsidianProvider>
  )
}

/** One per plugin, so the context value is stable. */
const nativeSettingsCache = new WeakMap<MyDndVaultPlugin, NativeSettings>()

/**
 * The settings tab's rows for the settings modal (MYDND-357), a section at a
 * time: drawn by the tab's own walker from the tab's own list, so the two
 * cannot differ. A section the edition has no rows for is left out.
 */
function nativeSettingsFor(plugin: MyDndVaultPlugin): NativeSettings {
  const cached = nativeSettingsCache.get(plugin)
  if (cached) return cached
  const sections: NativeSection[] = [
    'characters',
    'atlas',
    ...(plugin.online ? (['sync'] as const) : []),
    'folders',
    'tokens',
    ...(plugin.srdNotes ? (['srdNotes'] as const) : []),
    ...(plugin.updates ? (['updates'] as const) : []),
  ]
  const native: NativeSettings = {
    sections,
    draw: (el, section, redraw) => {
      if (plugin.settingTab) drawSettingGroups(el, plugin.settingTab.sectionGroups(redraw)[section])
    },
  }
  nativeSettingsCache.set(plugin, native)
  return native
}

/** One per plugin, so the provider's props, and with them its value, are stable. */
const ddbConvertCache = new WeakMap<MyDndVaultPlugin, NonNullable<ComponentProps<typeof DomainProviders>['ddbConvert']>>()

/**
 * The D&D Beyond conversion (MYDND-105), public since MYDND-257: the review
 * takes a file or a link in both editions. Where `online` exists it fetches
 * through the relay when one is set, and saves the portrait the way an import
 * does; the SRD edition, where it is `null`, fetches straight from the
 * character service (MYDND-295) and writes the conversion without a portrait.
 * Both editions have the note builders, so both create the notes a conversion
 * found none for (MYDND-273). Exported for its test.
 */
export function ddbConvertFor(plugin: MyDndVaultPlugin) {
  const cached = ddbConvertCache.get(plugin)
  if (cached) return cached
  const { online } = plugin
  const imported = obsidianImportedNotes(plugin)
  const createNotes = (notes: readonly NewNote[], catalog: ConversionCatalog) =>
    imported(
      notes.map(n => ({ kind: n.kind, prefill: n.prefill })),
      kind => catalog[NEW_NOTE_CATALOG[kind]],
    )
  // The private domains' choices a Re-convert keeps (MYDND-347): guarded in
  // place, so the SRD edition's fold drops the import with the branch.
  const preserveKeys = undefined
  const props = online
    ? {
        fetchDdbPayload: (id: string) => online.fetchDdbPayload(id),
        convertDdbCharacter: (input: ConvertWithoutPortrait) => online.convertDdbCharacter({ ...input, preserveKeys }),
        createNotes,
        savesPortrait: true,
      }
    : {
        fetchDdbPayload: (id: string) => fetchDdbPayload(plugin.requestUrl, id),
        convertDdbCharacter: (input: ConvertWithoutPortrait) =>
          convertDdbCharacter(plugin.app, plugin.characterSaveHost(), { ...input, preserveKeys }),
        createNotes,
      }
  ddbConvertCache.set(plugin, props)
  return props
}

type ConvertWithoutPortrait = Omit<ConvertInput, 'savePortrait' | 'preserveKeys'>

/** One per plugin, so the catalogs' provider value is stable across renders. */
const tokenArtCache = new WeakMap<MyDndVaultPlugin, TokenArtHost>()

/** The token art, reading each type's chosen image from the settings as a pass starts. */
function tokenArtFor(plugin: MyDndVaultPlugin): TokenArtHost {
  const cached = tokenArtCache.get(plugin)
  if (cached) return cached
  const host = obsidianTokenArt(plugin.app, () => plugin.settings.typeTokens)
  tokenArtCache.set(plugin, host)
  return host
}

/** One per plugin, so the host the builders write through is built once. */
const noteBuilderCache = new WeakMap<MyDndVaultPlugin, () => ReactNode>()

/**
 * The note builders' page with its host around it (MYDND-233). Built here, in
 * the plugin's half of `app`, and handed to `DomainProviders` as a render function,
 * so `App` dispatches the route without importing `src/homebrew/` and the web
 * build never bundles it (ADR 0014).
 */
function noteBuilderFor(plugin: MyDndVaultPlugin): () => ReactNode {
  const cached = noteBuilderCache.get(plugin)
  if (cached) return cached
  const host = obsidianHomebrewHost(plugin)
  const draw = () => (
    <HomebrewProvider host={host}>
      <NoteBuilderPage />
    </HomebrewProvider>
  )
  noteBuilderCache.set(plugin, draw)
  return draw
}

/**
 * How a click reaches another tab. `isPinned` is the host's answer: the view's
 * leaf, or always `true` for a card, which must never change what it shows —
 * so every link on a card opens the pane instead (`paneTarget`).
 */
export function paneHost(plugin: MyDndVaultPlugin, isPinned: () => boolean): PaneHost {
  const pane: PaneHost = {
    isPinned,
    modTarget: evt => Keymap.isModEvent(evt),
    open: (path, target) => {
      void plugin.openRoute(path, target)
    },
    menu: (path, evt) => {
      const menu = new Menu()
      menu.addItem(item => item.setTitle('Open in new tab').setIcon('file-plus').onClick(() => pane.open(path, 'tab')))
      menu.addItem(item =>
        item.setTitle('Open to the right').setIcon('separator-vertical').onClick(() => pane.open(path, 'split')),
      )
      // A popout window is desktop-only; on mobile Obsidian throws rather than
      // falling back, so the item is not offered there at all.
      if (Platform.isDesktopApp) {
        menu.addItem(item =>
          item.setTitle('Open in new window').setIcon('picture-in-picture-2').onClick(() => pane.open(path, 'window')),
        )
      }
      menu.showAtMouseEvent(evt)
    },
  }
  return pane
}
