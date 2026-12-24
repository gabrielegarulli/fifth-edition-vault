/// <reference types="vite/client" />

declare global {
  interface ImportMetaEnv {
    readonly SRD_ONLY?: true
  }
}

/** The SRD's source key, and the folder its notes sit under (`SRD_RULES_FOLDER`). */
const SRD = 'SRD 5.2.1'

/**
 * The public edition's repository, `owner/name`: its releases (MYDND-215) and
 * its README, which the D&D Beyond file import links to (MYDND-257).
 * `srdExport.test.ts` holds it to `SRD_REPO`.
 */
export const PUBLIC_REPO = 'gabrielegarulli/fifth-edition-vault'

/** The plugin's name: the bar, Home, a fresh tab, a new campaign note, the Atlas template. */
export const PLUGIN_TITLE = 'Fifth Edition Vault'

export const OMITTED_PAGES: ReadonlySet<string> = new Set(['/harvesting', '/crafting'])

/**
 * Where the rules folders sit by default (`DEFAULT_NOTE_FOLDERS.rulesRoot`):
 * the SRD edition's notes all go under one folder (MYDND-180); the full plugin
 * reads the lore vault, whose folders are at the top.
 */
export const DEFAULT_RULES_ROOT = SRD

/**
 * The campaign note's line for the crafting rule that only the full plugin
 * has, with its newline; empty in the SRD edition (`campaign/store/campaigns`).
 */
export const QUIRK_COSTS_NOTE_LINE = ''

/**
 * The campaign note's line for the optional armour masteries rule that only
 * the full plugin has, with its newline; empty in the SRD edition
 * (`campaign/store/campaigns`).
 */
export const ARMOUR_MASTERIES_NOTE_LINE = ''

/**
 * What a D&D Beyond Re-convert keeps of the choices made only in the vault
 * (MYDND-347), for the review page's sentence (`ddbConvert/ui/ConvertSections`).
 * `characters/store/reconvert.ts` is what keeps them.
 */
export const RECONVERT_KEEPS = 'effects for spells and attacks, and weapon masteries'

/**
 * Sources whose items the starting-equipment resolver files under
 * `@vault/derive`'s `PREFERRED_SOURCE` (`choices/model/choices/equipment`).
 * The SRD edition's `PREFERRED_SOURCE` is the SRD, so it maps nothing.
 */
export const PREFERRED_ITEM_SOURCES: ReadonlySet<string> = new Set([])

/**
 * The two printings of the core rules, for the classes page's shelves
 * (`compendium/model/classShelves`). In the SRD edition every note says
 * `SRD 5.2.1` (MYDND-170), which without this would shelve as third-party.
 */
export const CORE_CLASS_SOURCES: ReadonlySet<string> = new Set([SRD])

/**
 * Books Wizards of the Coast publishes, by the exporter's source code, for the
 * classes page's shelves. Unlisted is third-party. The SRD edition names none.
 */
export const OFFICIAL_CLASS_SOURCES: ReadonlySet<string> = new Set([])

/**
 * The single-target save spells whose own name is a book's mark, which the
 * public source cannot hold (`spellEffects/model/condition`'s `SAVE_SPELLS`,
 * MYDND-413). The rest of that table is the same in both editions.
 */
export const BOOK_SAVE_SPELLS: readonly string[] = []

/**
 * The classes outside the SRD that gain Evasion at 7th level, beside the Monk
 * and the Rogue (`spellEffects/model/targetSave`, MYDND-409).
 */
export const BOOK_EVASION_CLASSES: readonly string[] = []

/**
 * The feats whose attacks ignore Half and Three-Quarters Cover, by what they
 * attack with (`spellEffects/model/cover`, MYDND-409). The SRD has neither.
 */
export const COVER_FEATS: Readonly<Partial<Record<'spell' | 'ranged-weapon', string>>> = {}

/**
 * A source's title, for people (MYDND-163, `catalogs/model/sourceNames`). The
 * titles are 5etools' own, from `data/books.json`, `data/adventures.json` and
 * each homebrew file's `_meta.sources`, not typed from memory.
 *
 * **The SRD edition carries no book's title** (MYDND-170). Its notes all say
 * `SRD 5.2.1`, which is already a title, and `check-srd-bundle.mjs` fails on the
 * books' names.
 */
export const OFFICIAL_SOURCE_TITLES: Readonly<Record<string, string>> = {}

/** Third-party books' titles, as `OFFICIAL_SOURCE_TITLES`. */
export const THIRD_PARTY_SOURCE_TITLES: Readonly<Record<string, string>> = {}
