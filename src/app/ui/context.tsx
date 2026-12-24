import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react'

import type { Content } from '../model/content'
import type { State } from '../model/state'
import type { SrdNotesHost } from '../../catalogs/host'
import { CharactersProvider, type CharactersHost } from '../../characters/host'
import { CompendiumProvider } from '../../compendium/host'
import { DdbConvertProvider, FileImport, LinkImport } from '../../ddbConvert/host'
import { GmProvider, useMonsterEncounter } from '../../gm/host'
import { CatalogsProvider } from '../../catalogs/host'
import { DeviceProvider, type DeviceStore, LookProvider, type LookHost } from '../../platform/host'
import { RailProvider } from './railState'
import { NativeSettingsContext, type NativeSettings } from './settings/native'
import type { FiveEToolsCategory, ImportProgress, ImportReport } from '../../importers'
import type { TokenArtHost } from '../../catalogs'
import { ClipLibraryProvider, SpellAnimationsProvider, type ClipLibrary } from '../../spellEffects/host'
import { CampaignProvider } from '../../campaign/host'

/**
 * Every domain's provider, nested once (MYDND-199).
 *
 * `ContentContext` and `StateContext` used to hand every page every reader and
 * every writer, so a spell detail pane depended on the shop, the harvest log
 * and the encounter. Each domain owns its provider and hook now, and this is
 * the one place that knows them all: the view and the ` ```vault-sheet ` fence
 * (through `HostProviders`), the web build, and the test harness compose the
 * same tree from the same props, so a page mounts the same way in all four.
 *
 * It takes the app's `Content` and `State` and hands each domain its part. The
 * nesting follows the domain order, bottom to top, only so the tree reads like
 * `docs/plans/contributor-ready.md`; no provider reads another's value.
 */
export function DomainProviders({
  content,
  state,
  initialCampaignId,
  onCampaignChange,
  subscribeCampaign,
  campaignsReadOnly,
  importCharacter,
  saveVaultCharacter,
  rebuildVaultCharacter,
  ddb,
  QuirkList,
  pickPortrait,
  armourMasteries,
  ddbConvert,
  privateProviders,
  srdNotes,
  noteBuilder,
  builderKinds,
  importFiveETools,
  tokenArt,
  clipLibrary,
  spellAnimations = true,
  look,
  device,
  nativeSettings,
  children,
}: {
  content: Content
  state: State
  /**
   * Where the look and the pages' settings are kept (MYDND-357): `data.json`
   * in the plugin, the browser's storage on the web build. Without one, a
   * look in memory, the test harness's.
   */
  look?: LookHost
  /**
   * What this device remembers about the frame (MYDND-337): the rail collapsed,
   * its sections folded. `app.saveLocalStorage` in the plugin, `localStorage`
   * on the web build; in memory without one.
   */
  device?: DeviceStore
  /**
   * Draws the plugin's own settings rows into the settings modal (MYDND-357):
   * the folders, the D&D Beyond import, Atlas VTT and Sync, which are
   * `data.json`'s and drawn by Obsidian's `Setting`. The plugin passes it; the
   * web build, which has none of them, does not.
   */
  nativeSettings?: NativeSettings
  initialCampaignId: string | null
  onCampaignChange: (id: string | null) => void
  subscribeCampaign?: (listener: (id: string | null) => void) => () => void
  /** A player on the web build reads the campaign's rules and cannot change them (MYDND-223). */
  campaignsReadOnly?: boolean
  importCharacter?: CharactersHost['importCharacter']
  saveVaultCharacter?: CharactersHost['saveVaultCharacter']
  rebuildVaultCharacter?: CharactersHost['rebuildVaultCharacter']
  /**
   * Slots `characters` draws but the private domains own (MYDND-200). Passed by
   * the host providers and the web build, behind `import.meta.env.SRD_ONLY`;
   * never here by default, so the harness the SRD export publishes imports
   * nothing private.
   */
  ddb?: NonNullable<CharactersHost['ddb']>
  QuirkList?: NonNullable<CharactersHost['QuirkList']>
  /** The builder's portrait picker (MYDND-216); the plugin's only, never the web build's. */
  pickPortrait?: NonNullable<CharactersHost['pickPortrait']>
  /** Optional armour mastery picking UI (MYDND-344); full edition and web build only. */
  armourMasteries?: NonNullable<CharactersHost['armourMasteries']>
  /**
   * The D&D Beyond conversion (MYDND-105, public since MYDND-257): the write,
   * and the fetch where D&D Beyond can be reached. Passed by the host providers
   * in both editions, the fetch only outside the SRD; never by the web build.
   * With it the roster offers "Import from a file"; without it the review says
   * it runs in the plugin.
   */
  ddbConvert?: Omit<ComponentProps<typeof DdbConvertProvider>, 'children'>
  /**
   * The private domains' providers, crafting and harvesting, wrapped around
   * the pages (MYDND-200). Opaque on purpose: this
   * file names no private module, so the SRD edition, which never passes it,
   * drops those folders whole. The host providers build it behind
   * `import.meta.env.SRD_ONLY`, the web build always, and a private suite
   * passes its own.
   */
  privateProviders?: (children: ReactNode) => ReactNode
  /** The SRD edition only; see `useSrdNotes`. */
  srdNotes?: SrdNotesHost
  /**
   * Imports 5etools JSON from the vault (MYDND-287), reporting the file it is
   * on through `onProgress` and resolving to what it wrote and skipped. The
   * plugin passes it in both editions; the web build does not, and Settings
   * then disables the import.
   */
  importFiveETools?: (
    path: string,
    category?: FiveEToolsCategory,
    onProgress?: (progress: ImportProgress) => void,
  ) => Promise<ImportReport>
  /**
   * Draws the note builders' page (MYDND-233), its host already around it. The
   * plugin's only: `HostProviders` passes it and the web build never does, so
   * this file, and `App`, import nothing of `src/homebrew/` (ADR 0014). A
   * render function rather than a component, so the page's own type is static
   * and a re-render never remounts the form.
   */
  noteBuilder?: () => ReactNode
  /**
   * The builder kinds the search advertises (MYDND-334, MYDND-341). Passed by
   * `HostProviders` from `BUILDER_KINDS` so this file imports nothing of
   * `src/homebrew/` (ADR 0014) and search never links to a missing builder.
   */
  builderKinds?: readonly string[]
  /**
   * A monster's token art and the handover to Atlas VTT (MYDND-290): the
   * plugin's, in both editions. The web build passes none, and the Bestiary
   * then draws none of it.
   */
  tokenArt?: TokenArtHost
  /**
   * The effect clips the sheet's Effect picker browses (MYDND-325): the full
   * edition's host passes the folder its settings name. The SRD edition, the
   * web build and the harness pass none, and the picker offers no clip.
   */
  clipLibrary?: ClipLibrary
  /**
   * Whether a cast draws its spell's own animation and the spell catalog prints
   * it (MYDND-339). On by default; both editions' hosts leave it so (MYDND-340).
   */
  spellAnimations?: boolean
  children: ReactNode
}) {
  // A new object per render would re-render every GM consumer on every render
  // of the frame; the stores themselves are stable for the life of `state`.
  const gm = useMemo(() => ({ encounters: state.encounters, shop: state.shop }), [state])

  return (
    <LookProvider host={look}>
    <DeviceProvider store={device}>
    {/* Above `App` and the web build's portalled bar, which both read it. */}
    <RailProvider>
    <NativeSettingsContext.Provider value={nativeSettings ?? null}>
    <CampaignProvider
      campaigns={state.campaigns}
      activity={state.activity}
      initialCampaignId={initialCampaignId}
      onCampaignChange={onCampaignChange}
      subscribeCampaign={subscribeCampaign}
      campaignsReadOnly={campaignsReadOnly}
    >
      {/* The whole `Content` is a `Compendium` plus the roster; handing it over
          as it is keeps one object per mount, which `useCatalogRows` keys on. */}
      <CompendiumProvider compendium={content}>
        <ClipLibraryProvider value={clipLibrary ?? null}>
        <SpellAnimationsProvider value={spellAnimations}>
        <CharactersProvider
          roster={content.characters}
          characters={state.characters}
          inventory={state.inventory}
          vitals={state.vitals}
          importCharacter={importCharacter}
          saveVaultCharacter={saveVaultCharacter}
          rebuildVaultCharacter={rebuildVaultCharacter}
          ddb={ddb}
          LinkImport={ddbConvert?.convertDdbCharacter && ddbConvert.fetchDdbPayload ? LinkImport : undefined}
          FileImport={ddbConvert?.convertDdbCharacter ? FileImport : undefined}
          QuirkList={QuirkList}
          pickPortrait={pickPortrait}
          armourMasteries={armourMasteries}
        >
          <GmProvider gm={gm}>
            {/* The catalogs' one slot, filled with gm's hook (MYDND-200). gm is
                not private, so every mount gets it, the harness included. */}
            <CatalogsProvider useMonsterEncounter={useMonsterEncounter} noteBuilders={noteBuilder !== undefined} tokenArt={tokenArt ?? null}>
              <SrdNotesContext.Provider value={srdNotes ?? null}>
                <FiveEToolsContext.Provider value={importFiveETools ?? null}>
                  <NoteBuilderContext.Provider value={noteBuilder ?? null}>
                    <BuilderKindsContext.Provider value={noteBuilder ? (builderKinds ?? NO_BUILDERS) : NO_BUILDERS}>
                    <DdbConvertProvider
                      fetchDdbPayload={ddbConvert?.fetchDdbPayload}
                      convertDdbCharacter={ddbConvert?.convertDdbCharacter}
                      createNotes={ddbConvert?.createNotes}
                      savesPortrait={ddbConvert?.savesPortrait}
                    >
                      {privateProviders ? privateProviders(children) : children}
                    </DdbConvertProvider>
                    </BuilderKindsContext.Provider>
                  </NoteBuilderContext.Provider>
                </FiveEToolsContext.Provider>
              </SrdNotesContext.Provider>
            </CatalogsProvider>
          </GmProvider>
        </CharactersProvider>
        </SpellAnimationsProvider>
        </ClipLibraryProvider>
      </CompendiumProvider>
    </CampaignProvider>
    </NativeSettingsContext.Provider>
    </RailProvider>
    </DeviceProvider>
    </LookProvider>
  )
}

const SrdNotesContext = createContext<SrdNotesHost | null>(null)
const FiveEToolsContext = createContext<
  ((path: string, category?: FiveEToolsCategory, onProgress?: (progress: ImportProgress) => void) => Promise<ImportReport>) | null
>(null)

const NoteBuilderContext = createContext<(() => ReactNode) | null>(null)

/** Draws the note builders' page, or `null` where the host has none: the web build and the harness (MYDND-233). */
export function useNoteBuilder(): (() => ReactNode) | null {
  return useContext(NoteBuilderContext)
}

const NO_BUILDERS: readonly string[] = []
const BuilderKindsContext = createContext<readonly string[]>(NO_BUILDERS)

/**
 * The kinds of note the search offers a builder for (MYDND-334, MYDND-341):
 * only kinds that have a builder in the host; none in the web build and the harness.
 */
export function useBuilderKinds(): readonly string[] {
  return useContext(BuilderKindsContext)
}

/**
 * The SRD edition's notes, installed from the bundle (MYDND-185), for Home's
 * setup card. `null` in the full plugin, the web build and the harness. Home
 * is the app's own page, so this is the app's context rather than a domain's.
 */
export function useSrdNotes(): SrdNotesHost | null {
  return useContext(SrdNotesContext)
}

export function useFiveEToolsImport(): (
  (path: string, category?: FiveEToolsCategory, onProgress?: (progress: ImportProgress) => void) => Promise<ImportReport>
) | null {
  return useContext(FiveEToolsContext)
}
