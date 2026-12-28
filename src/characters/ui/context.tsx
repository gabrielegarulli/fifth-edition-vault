import { createContext, useContext, useMemo, type ComponentType, type ReactNode } from 'react'

import type {
  HydratedRow,
  InventoryCatalogs,
  InventoryItem,
  Roster,
  RosterEntry,
  Quirk,
  Sheet,
  VaultCharacterJson,
} from '../../characterModel'
import type { BuilderDraft } from '../../choices'
import type { ClassFence, SubclassFence } from '../../compendium'
import type { CharacterStore } from '../store/characters'
import type { InventoryStore } from '../store/inventory'
import type { VitalsStore } from '../store/vitals'

/**
 * The characters domain: the roster, the three stores that write a character
 * note, and the actions that need the host (MYDND-199).
 *
 * The actions are **injected as plain functions**, as `StateProvider`'s were:
 * the real ones need the `Plugin` (for `data.json`) and the host `App` (for the
 * portrait write and the notices), and taking either here would stop every
 * page under this provider from mounting in the test harness.
 *
 * `importCharacter` is a slot the app fills. The D&D Beyond import is the
 * private `ddbImport` domain, above this one, so the type is declared here and
 * the function comes from `app`'s host providers — the roster and the sheet offer
 * a re-sync without importing anything of the importer's.
 */
export interface CharactersHost {
  /** Every character note, with its sheet read. Read through `useRoster`. */
  roster: Roster
  characters: CharacterStore
  inventory: InventoryStore
  vitals: VitalsStore
  /**
   * Import or re-sync a character from D&D Beyond (MYDND-7). `targetPath`
   * forces the note written, for re-syncing one in place. Resolves to `true`
   * when the character was written.
   */
  importCharacter: (ddbId: string, targetPath?: string | null) => Promise<boolean>
  /**
   * Bake, project and write a new Vault character from its choices (MYDND-23).
   * Resolves to the note's path, or `null` when the write was refused (the
   * reason is already on screen).
   *
   * `targetPath` saves over an existing Vault character — the builder's edit
   * mode (MYDND-24) — keeping its `local:` id and its note name.
   *
   * `opened` is the character as the caller read it: **pass it for every saved
   * character** (MYDND-506). What changed in the note since is then kept, or the
   * save refused where both changed the same choice.
   */
  saveVaultCharacter: (json: VaultCharacterJson, targetPath?: string | null, opened?: VaultCharacterJson | null) => Promise<string | null>
  /** Re-project a Vault character's charsheet from its own choices. */
  rebuildVaultCharacter: (path: string) => Promise<boolean>
  /**
   * The roster's private D&D Beyond half, from the ddbImport domain
   * (MYDND-196): Re-sync. `null` in the SRD edition, the web build, the
   * harness by default.
   */
  ddb: DdbRosterSlot | null
  /**
   * "Import a character" (MYDND-105): a D&D Beyond link or id, into the
   * conversion review, which fetches it. From the public ddbConvert domain, so
   * both plugin editions have it since MYDND-295; `null` where the host cannot
   * fetch — the web build, the harness by default.
   */
  LinkImport: ComponentType | null
  /**
   * "Import from a file" (MYDND-257): a D&D Beyond character saved as a file,
   * into the conversion review. From the public ddbConvert domain, so both
   * editions have it; `null` where nothing can be converted — the web build,
   * the harness by default. With it, a card offers Convert and Re-convert even
   * where `ddb` is `null`, because the review takes a file.
   */
  FileImport: ComponentType | null
  /**
   * The inventory's quirk list, from the private crafting domain (MYDND-52,
   * MYDND-200). `null` where there is no crafting — the SRD edition, the
   * harness by default — and then a row's quirks are not offered at all.
   */
  QuirkList: ComponentType<{ quirks: readonly Quirk[] }> | null
  /**
   * Pick an image already in the vault, for a portrait (MYDND-216). Resolves to
   * its vault path, or `null` when nothing was picked. `null` itself where no
   * picker can open — the web build, the harness by default — and then the
   * builder shows a portrait without offering to change it.
   */
  pickPortrait: (() => Promise<string | null>) | null
  /**
   * Optional armour mastery picking UI (MYDND-344), from the private
   * armourMasteries domain. `null` in the SRD edition and the harness by
   * default — nothing renders when absent.
   */
  armourMasteries: ArmourMasteriesSlot | null
}

/** What the private armourMasteries domain plugs into the sheet and level-up (MYDND-344). */
export interface ArmourMasteriesSlot {
  FeaturesSection: ComponentType<{
    sheet: Sheet
    vaultJson: VaultCharacterJson
    notePath: string
  }>
  /**
   * In the same place for a D&D Beyond character, which cannot keep techniques:
   * a way to the conversion that can (MYDND-348).
   */
  ConvertForTechniques: ComponentType<{ ddbId: string; notePath: string }>
  LevelUpReminder: ComponentType<{
    before: VaultCharacterJson
    after: BuilderDraft
    classFences: ReadonlyArray<ClassFence | null>
    subclassFences: ReadonlyArray<SubclassFence | null>
  }>
  /** Under a Vault character's inventory row: what is fitted to a suit of armour (MYDND-345). */
  InventoryRow: ComponentType<{
    item: InventoryItem
    row: HydratedRow
    /** The row's name as the bag draws it. */
    label: string
    notePath: string
    catalogs: InventoryCatalogs
  }>
}

/**
 * What the full edition's roster draws beyond the imports (MYDND-196). It was a
 * branch on `import.meta.env.SRD_ONLY` in `CharactersPage` and `CharacterCard`;
 * as a slot, those files read the same in this repository and the public one,
 * and the pieces live in `ddbImport/ui/rosterSlot`, which the SRD edition drops.
 *
 * With none, the roster offers no bulk re-sync, and a
 * card's re-sync says why rather than calling `importCharacter`.
 */
export interface DdbRosterSlot {
  /** Re-sync every D&D Beyond character in turn. */
  ResyncAllButton: ComponentType<{ entries: RosterEntry[] }>
}

const CharactersContext = createContext<CharactersHost | null>(null)

export function CharactersProvider({
  roster,
  characters,
  inventory,
  vitals,
  importCharacter,
  saveVaultCharacter,
  rebuildVaultCharacter,
  ddb,
  LinkImport,
  FileImport,
  QuirkList,
  pickPortrait,
  armourMasteries,
  children,
}: Pick<CharactersHost, 'roster' | 'characters' | 'inventory' | 'vitals'> & {
  /**
   * Optional so the harness can mount pages without one; the default refuses
   * rather than pretending to succeed, so a test that exercises the button
   * sees a failure rather than a false pass. Absent too where D&D Beyond
   * cannot be reached — the SRD edition.
   */
  importCharacter?: CharactersHost['importCharacter']
  /** Optional, and refusing by default, for the same reason. */
  saveVaultCharacter?: CharactersHost['saveVaultCharacter']
  rebuildVaultCharacter?: CharactersHost['rebuildVaultCharacter']
  /** The two slots `app` fills from the private domains; absent is `null`. */
  ddb?: NonNullable<CharactersHost['ddb']>
  /** The link import, from ddbConvert; absent is `null`. */
  LinkImport?: NonNullable<CharactersHost['LinkImport']>
  /** The file import, from ddbConvert; absent is `null`. */
  FileImport?: NonNullable<CharactersHost['FileImport']>
  QuirkList?: NonNullable<CharactersHost['QuirkList']>
  /** The Obsidian host's image picker; absent is `null`. */
  pickPortrait?: NonNullable<CharactersHost['pickPortrait']>
  /** Optional armour mastery picking UI; absent is `null`. */
  armourMasteries?: NonNullable<CharactersHost['armourMasteries']>
  children: ReactNode
}) {
  const host = useMemo<CharactersHost>(
    () => ({
      roster,
      characters,
      inventory,
      vitals,
      importCharacter: importCharacter ?? (() => Promise.resolve(false)),
      saveVaultCharacter: saveVaultCharacter ?? (() => Promise.resolve(null)),
      rebuildVaultCharacter: rebuildVaultCharacter ?? (() => Promise.resolve(false)),
      ddb: ddb ?? null,
      LinkImport: LinkImport ?? null,
      FileImport: FileImport ?? null,
      QuirkList: QuirkList ?? null,
      pickPortrait: pickPortrait ?? null,
      armourMasteries: armourMasteries ?? null,
    }),
    [roster, characters, inventory, vitals, importCharacter, saveVaultCharacter, rebuildVaultCharacter, ddb, LinkImport, FileImport, QuirkList, pickPortrait, armourMasteries],
  )
  return <CharactersContext.Provider value={host}>{children}</CharactersContext.Provider>
}

/** Deliberately not defaulted to a stub — a missing provider is a wiring bug. */
export function useCharacters(): CharactersHost {
  const host = useContext(CharactersContext)
  if (!host) throw new Error('useCharacters must be used inside a CharactersProvider')
  return host
}

/**
 * The host, or `null` with no provider — for a catalog detail pane that offers
 * "add to a character" in the pane and is read-only in a spell window, which
 * mounts the compendium alone (`SpellView`).
 */
export function useOptionalCharacters(): CharactersHost | null {
  return useContext(CharactersContext)
}
