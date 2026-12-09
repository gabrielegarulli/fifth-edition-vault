import { createCatalog, num, str, strList, type Catalog, type CatalogRow } from '../../platform'
import type { ParseYaml, VaultSource } from '../../platform'

/**
 * Languages (MYDND-332): one note each in `languages/`. **Designed shape**,
 * written three ways and read one: dnd-rules-engine's `export:languages`, the
 * 5etools importer (`languages.json`), and the language note builder.
 *
 * ```yaml
 * title: Elvish
 * type: language
 * language_type: standard     # standard | rare | secret | exotic
 * script: Elvish
 * typical_speakers: [Elves]
 * origin: Elves
 * source: XPHB
 * page: 37
 * edition: 5.5e
 * tags: [language]
 * ```
 *
 * Prose only, as conditions are: no fence, so `detail()` answers `fence: null`.
 * The builder's language pickers read the names and categories from here, so
 * a homebrew language is offered as soon as its note exists; with no folder
 * they fall back to the SRD's tables (`derive/languages.js`).
 */
export type LanguageCategory = 'standard' | 'rare' | 'secret' | 'exotic'

export interface LanguageRow extends CatalogRow {
  edition: string | null
  /** The table it is on; null for a note that does not say. */
  category: LanguageCategory | null
  script: string | null
  typicalSpeakers: string[]
  origin: string | null
  page: number | null
  tags: string[]
}

export type LanguageCatalog = Catalog<LanguageRow, never>

const CATEGORIES: readonly LanguageCategory[] = ['standard', 'rare', 'secret', 'exotic']

/** `Standard`, `rare`, ` Exotic `: the four categories, else null. */
export function languageCategory(value: unknown): LanguageCategory | null {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return (CATEGORIES as readonly string[]).includes(v) ? (v as LanguageCategory) : null
}

export function createLanguages(source: VaultSource, parseYaml: ParseYaml): LanguageCatalog {
  return createCatalog<LanguageRow, never>(source, parseYaml, {
    folder: 'languages',
    tag: 'language',
    // Named for consistency; no language note carries one.
    fence: 'vault-language',
    row: note => {
      const fm = note.frontmatter
      const name = str(fm.title)
      if (!name) return null
      return {
        id: note.slug,
        path: note.path,
        name,
        source: str(fm.source),
        edition: str(fm.edition),
        category: languageCategory(fm.language_type),
        script: str(fm.script),
        typicalSpeakers: strList(fm.typical_speakers),
        origin: str(fm.origin),
        page: num(fm.page),
        tags: strList(fm.tags),
      }
    },
  })
}

/**
 * One row per language name, the 2024 note first, as `conditionsByName`: a
 * vault with Elvish from PHB and XPHB offers Elvish once.
 */
export function languagesByName<R extends Pick<LanguageRow, 'name' | 'edition'>>(rows: readonly R[]): R[] {
  const modern = (e: string | null) => (e === '5.5e' || e === '2024' ? 1 : 0)
  const seen = new Set<string>()
  const out: R[] = []
  for (const row of [...rows].sort((a, b) => modern(b.edition) - modern(a.edition))) {
    const key = row.name.trim().toLowerCase().replace(/[’]/g, "'")
    if (seen.has(key)) continue
    seen.add(key)
    out.push(row)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}
