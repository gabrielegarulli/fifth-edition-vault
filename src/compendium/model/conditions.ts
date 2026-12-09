import { createCatalog, nameKey, str, strList, type Catalog, type CatalogRow } from '../../platform'
import type { ParseYaml, VaultSource } from '../../platform'

/**
 * Conditions. **Observed shape** — 23 real notes, e.g. `conditions/bleeding.md`.
 *
 * Worth noting that this type has **no counterpart in `the-vault`**: there is no
 * `content_condition` table, so the web app cannot answer "what does Bleeding
 * do". The notes exist because an exporter wrote them, and reading them is free.
 * The first thing the plugin can do that the web app cannot.
 *
 * All the substance is prose, so there is no fence and `detail()` returns
 * `fence: null` by design rather than by omission.
 */
export interface ConditionRow extends CatalogRow {
  edition: string | null
  tags: string[]
}

export type ConditionCatalog = Catalog<ConditionRow, never>

/**
 * The 2024 rules' fifteen, lowercase. The sheet offers each whether or not the
 * vault has a note for it, and the Conditions page shelves them apart from a
 * book's own (Bleeding, Dazed). Here rather than in the sheet since MYDND-306,
 * so the catalog page can read it without importing the characters domain.
 */
export const STANDARD_CONDITIONS = [
  'blinded',
  'charmed',
  'deafened',
  'exhaustion',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const

/** One of the fifteen, by name, whatever its case or spacing. */
export const isStandardCondition = (name: string): boolean =>
  (STANDARD_CONDITIONS as readonly string[]).includes(name.trim().toLowerCase())

/**
 * Which note each condition name means: one row per `nameKey`, the 2024 note
 * first when a vault has both (MYDND-321). The sheet's picker offers each name
 * once from it, and the sheet's and the GM party page's pills open the row it
 * answers, so a pill and the page it opens never disagree on the edition.
 *
 * The exporter spells 2024 `5.5e` (all 23 notes, measured 2026-10-14); a
 * homebrew note may write `2024`. Otherwise the catalog's order stands.
 */
export function conditionsByName<R extends Pick<ConditionRow, 'name' | 'edition'>>(rows: readonly R[]): Map<string, R> {
  const modern = (e: string | null) => (e === '5.5e' || e === '2024' ? 1 : 0)
  const ordered = [...rows].sort((a, b) => modern(b.edition) - modern(a.edition))
  const byName = new Map<string, R>()
  for (const row of ordered) {
    const key = nameKey(row.name)
    if (!byName.has(key)) byName.set(key, row)
  }
  return byName
}

export function createConditions(source: VaultSource, parseYaml: ParseYaml): ConditionCatalog {
  return createCatalog<ConditionRow, never>(source, parseYaml, {
    folder: 'conditions',
    tag: 'condition',
    // Named for consistency; no condition note carries one, and none should.
    fence: 'vault-condition',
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
        tags: strList(fm.tags),
      }
    },
  })
}

/**
 * Diseases (MYDND-330): `diseases/`, prose only, as conditions are. The
 * exporter writes 9 into Lore and the SRD notes carry theirs; nothing read
 * them until the 5etools importer started writing them too.
 *
 * **Their own catalog, not the conditions'.** The sheet's condition picker
 * and the party page's pills read `conditions.list()`, and a contagion is not
 * a condition a character toggles. The Conditions page shelves them apart.
 */
export interface DiseaseRow extends CatalogRow {
  edition: string | null
  /** "Magical Contagion": the 2024 DMG's kind, where the note says one. */
  diseaseType: string | null
  tags: string[]
}

export type DiseaseCatalog = Catalog<DiseaseRow, never>

export function createDiseases(source: VaultSource, parseYaml: ParseYaml): DiseaseCatalog {
  return createCatalog<DiseaseRow, never>(source, parseYaml, {
    folder: 'diseases',
    tag: 'disease',
    // As for conditions: named, and no note carries one.
    fence: 'vault-disease',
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
        diseaseType: str(fm.disease_type),
        tags: strList(fm.tags),
      }
    },
  })
}
