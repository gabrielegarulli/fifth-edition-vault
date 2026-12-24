import { createBackgrounds, createSpecies } from './lineage'
import { createClasses, createSubclasses } from './classes'
import { createConditions, createDiseases } from './conditions'
import { createFeats } from './feats'
import { createItems, createMagicItems } from './items'
import { createMonsters } from './monsters'
import { createLanguages } from './languages'
import { createOptionalFeatures } from './optionalFeatures'
import { createSpells } from './spells'
import { createVariantRules } from './variantRules'
import type { RuleFolderKey, ParseYaml, VaultChanges, VaultSource } from '../../platform'

/**
 * The compendium: the fourteen rules readers and nothing else (MYDND-199).
 *
 * Split out of `createContent` so the domain that reads rules has a factory of
 * its own, below everything that uses one. `createContent` (in `./index`, the
 * app's composition) is this plus the roster; a spell window or a card that
 * only links spell names builds just this.
 *
 * **Imports nothing from `obsidian`**, for the reason `./index` gives: the
 * `obsidian` package has no runtime entry, so a value import would make every
 * reader unloadable in plain Node. The Obsidian wrapper is `./obsidian`.
 */
export function createCompendium(source: VaultSource, parseYaml: ParseYaml) {
  return {
    // Observed shapes — real notes on disk.
    spells: createSpells(source, parseYaml),
    monsters: createMonsters(source, parseYaml),
    classes: createClasses(source, parseYaml),
    subclasses: createSubclasses(source, parseYaml),
    conditions: createConditions(source, parseYaml),

    // Designed shapes — these specify what the exporter must emit. Each one's
    // `list()` is simply empty until its folder exists, which is the correct
    // behaviour: a catalog with no content is not an error.
    feats: createFeats(source, parseYaml),
    items: createItems(source, parseYaml),
    magicItems: createMagicItems(source, parseYaml),
    species: createSpecies(source, parseYaml),
    backgrounds: createBackgrounds(source, parseYaml),

    // MYDND-330: diseases are exported (Lore, the SRD notes) and imported;
    // optional features only imported, from 5etools.
    diseases: createDiseases(source, parseYaml),
    optionalFeatures: createOptionalFeatures(source, parseYaml),
    // MYDND-332: exported, imported and built; the builder's pickers read it.
    languages: createLanguages(source, parseYaml),
    // MYDND-421: exported and in the SRD notes; only the search reads it.
    variantRules: createVariantRules(source, parseYaml),

    /**
     * Where a rules folder is in this vault, for a sentence that names it — an
     * empty state, a "no note in …" hint (MYDND-184). Never for building a path
     * to read: the readers go through `source.notesIn`.
     */
    ruleFolder: (key: RuleFolderKey): string => source.folderFor?.(key) ?? key,

    /**
     * The homebrew folder, `''` where the source has none (MYDND-272): a detail
     * pane offers Edit only for a row under it. Not for reading: the catalogs
     * already walk it.
     */
    homebrewFolder: (): string => source.homebrewFolder?.() ?? '',

    /**
     * One rules note's whole text, by the `path` its row carries (MYDND-334):
     * for reading what a note links, which no reader's `detail()` keeps whole
     * (a monster's actions are in its fence). Read only, and only on demand.
     */
    readNote: (path: string): Promise<string> => source.readBody(path),

    /**
     * The source's change journal, `null` where it has none (MYDND-382): a
     * vault-wide generation for a cache built over the notes, such as the
     * search's "what applies a condition" index. The catalogs keep their own.
     */
    changes: (): VaultChanges | null => source.changes?.() ?? null,
  }
}

export type Compendium = ReturnType<typeof createCompendium>

/** Every catalog's key, in the order a status display should list them. */
export const CATALOG_KEYS = [
  'spells',
  'monsters',
  'classes',
  'subclasses',
  'conditions',
  'feats',
  'items',
  'magicItems',
  'species',
  'backgrounds',
  'diseases',
  'optionalFeatures',
  'languages',
  'variantRules',
] as const satisfies ReadonlyArray<keyof Compendium>

export type CatalogKey = (typeof CATALOG_KEYS)[number]

/** Row counts per catalog. The cheap, honest way to show what the vault holds. */
export function catalogCounts(compendium: Compendium): Record<CatalogKey, number> {
  const out = {} as Record<CatalogKey, number>
  for (const key of CATALOG_KEYS) out[key] = compendium[key].list().length
  return out
}
