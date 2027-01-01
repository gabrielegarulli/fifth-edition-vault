import { type AtlasHost, mirroringVault, type MirrorCatalogs } from './atlasMirror'
import { createCharacterStore } from './characters'
import { createInventory } from './inventory'
import { fromYaml, type StateVault } from '../../platform'
import { createVitals } from './vitals'
import { DEFAULT_CAMPAIGN_RULES } from '../../campaign'
import type { Compendium } from '../../compendium'
import { type InventoryCatalogs, itemDataSource, prepareOverlay, readSheetFromNote, type SheetRules } from '../../characterModel'

/**
 * What the stores read about items: the names the Atlas mirror writes
 * (MYDND-388), and `source`, the item notes' fences, which is where a worn
 * item's effects are (MYDND-449). Without `source` a vitals write counts hit
 * points as if nothing were worn, and an inventory write that takes worn gear
 * out of the bag counts the armour still on at no AC (MYDND-455), so a host
 * that writes either gives it.
 */
export type StoreCatalogs = MirrorCatalogs & Pick<InventoryCatalogs, 'source'>

/**
 * All of it, off a compendium. Every host that builds the stores goes through
 * here: one that named its catalogs by hand left out whatever was added next,
 * with nothing to say so. `atlas` is required for the same reason: null says that
 * the host has none, neither its template files nor a version.
 */
export function storeCatalogsOf(compendium: Compendium, atlas: AtlasHost | null) {
  const { items, magicItems } = compendium
  return {
    items,
    magicItems,
    source: itemDataSource({ items, magicItems }),
    lists: compendium,
    ...(atlas ? { atlas } : {}),
  } satisfies StoreCatalogs
}

/**
 * The three stores that write a character note: the sheet, the inventory and
 * the vitals (MYDND-199).
 *
 * Split out of `createState` so the characters domain can build its own stores
 * — `vaultCharacterActions`, the D&D Beyond import — without reaching up to
 * the app's composition for the whole state layer. `createState` builds these
 * here too, so there is one wiring of them, not two.
 *
 * Every store goes through the mirror, so the Atlas template's keys follow the
 * sheet, the vitals and the inventory in the same write as whatever changed
 * them (MYDND-190, `atlasMirror.ts`).
 */
export function createCharacterStores(
  vault: StateVault,
  // The character folder, from the plugin's live settings (MYDND-226): where a
  // character is searched for by its id. Defaults to `characters`.
  characterFolder?: () => string,
  // The active campaign's rules, read live (MYDND-278, MYDND-344).
  campaignRules?: () => SheetRules,
  // The item catalogs, so the Atlas mirror can name what the bag holds only by
  // id (MYDND-388). A host without them still writes the mirror, with each
  // catalog pick under its slug.
  itemCatalogs?: StoreCatalogs,
) {
  const characterVault = mirroringVault(vault, itemCatalogs)
  return {
    characters: createCharacterStore(characterVault, undefined, characterFolder),
    inventory: createInventory(characterVault, campaignRules, itemCatalogs?.source),
    // The sheet reader is injected rather than imported inside `vitals.ts`,
    // which keeps that module's only YAML dependency the `yaml` package — the
    // state layer parses and serialises with one library in both directions.
    vitals: createVitals(
      characterVault,
      markdown => readSheetFromNote(markdown, fromYaml),
      undefined,
      markdown => prepareOverlay(markdown, itemCatalogs?.source, undefined, campaignRules?.() ?? DEFAULT_CAMPAIGN_RULES),
    ),
    /**
     * Take in the counters pressed in Atlas (MYDND-436): a write that changes
     * nothing of its own, so the fold and the mirror run over the note as it is.
     */
    foldAtlasCounters: (path: string): Promise<void> => characterVault.write(path, markdown => markdown),
  }
}

export type CharacterStores = ReturnType<typeof createCharacterStores>
