import { bool, createCatalog, num, str, strList, type Catalog, type CatalogRow } from '../../platform'
import type { ParseYaml, VaultSource } from '../../platform'

/**
 * Optional features (MYDND-330): Eldritch Invocations, Fighting Styles,
 * maneuvers, Metamagic, Artificer Infusions and the rest, one note each in
 * `optional-features/`. **Designed shape**: the 5etools importer writes them
 * (`importers/5e-tools/mdBuilders/optionalFeatureMarkdownBuilder.ts`); no
 * exporter does yet, so Lore has none.
 *
 * The builder merges these notes into class and subclass pickers by
 * `feature_type` (`choices/model/choices/optionalFeatures.ts`, MYDND-331).
 */
export interface OptionalFeatureRow extends CatalogRow {
  edition: string | null
  /** 5etools' codes, `EI`, `FS:F`, `MV:B`: what a shelf or a picker matches on. */
  featureTypes: string[]
  /** The codes' labels, "Eldritch Invocation". */
  kind: string | null
  /** The prerequisites as one line, "Level 5+ Warlock, Pact of the Blade". */
  prerequisite: string | null
  /** The lowest level any alternative asks for. */
  prerequisiteLevel: number | null
  /** Technique tree (`light`, `medium`, `heavy`), when a feature belongs to one. */
  tree: string | null
  /** Technique tier (1–4), when a feature belongs to a tiered tree. */
  tier: number | null
  /** Whether this feature is an item modification. */
  modification: boolean
  /** Minimum martial level required (`martial_level`), distinct from `prerequisite_level`. */
  martialLevel: number | null
  /** The resource a use spends, "Superiority Die". */
  consumes: string | null
  tags: string[]
}

/** One alternative of the prerequisites, as the fence holds it: every field must hold. */
export interface OptionalFeaturePrerequisiteFence {
  level?: number
  class?: string
  pact?: string
  spells?: string[]
  features?: string[]
  items?: string[]
  other?: string
}

/** The ` ```vault-optional-feature ` fence. */
export interface OptionalFeatureFence {
  feature_type?: string[]
  prerequisites?: OptionalFeaturePrerequisiteFence[]
  consumes?: { name: string; amount?: number }
  /** What it does, in the effect vocabulary, where a note states it (MYDND-345). */
  effects?: Record<string, unknown>[]
  /** The ids of features that cannot be used with this one. */
  excludes?: string[]
}

export type OptionalFeatureCatalog = Catalog<OptionalFeatureRow, OptionalFeatureFence>

/**
 * The family a feature type belongs to, for a shelf: `FS:F` and `FS:R` are
 * both fighting styles, `MV:B` and `MV:C2-UA` both maneuvers. A code this
 * does not know (a homebrew book's own) is `other`.
 */
export type OptionalFeatureFamily =
  | 'invocation'
  | 'pact-boon'
  | 'fighting-style'
  | 'maneuver'
  | 'metamagic'
  | 'infusion'
  | 'arcane-shot'
  | 'elemental-discipline'
  | 'rune'
  | 'other'

const FAMILY_BY_PREFIX: ReadonlyArray<[string, OptionalFeatureFamily]> = [
  ['EI', 'invocation'],
  ['PB', 'pact-boon'],
  ['FS', 'fighting-style'],
  ['MV', 'maneuver'],
  ['MM', 'metamagic'],
  ['AI', 'infusion'],
  ['AS', 'arcane-shot'],
  ['ED', 'elemental-discipline'],
  ['RN', 'rune'],
]

/**
 * A row's family, from its first code that names one.
 *
 * @param codes The row's `featureTypes`.
 * @returns The family, or `other`.
 */
export function optionalFeatureFamily(codes: readonly string[]): OptionalFeatureFamily {
  for (const code of codes) {
    const head = code.trim().toUpperCase().split(':')[0]
    const found = FAMILY_BY_PREFIX.find(([prefix]) => prefix === head)
    if (found) return found[1]
  }
  return 'other'
}

export function createOptionalFeatures(source: VaultSource, parseYaml: ParseYaml): OptionalFeatureCatalog {
  return createCatalog<OptionalFeatureRow, OptionalFeatureFence>(source, parseYaml, {
    folder: 'optional-features',
    tag: 'optional-feature',
    fence: 'vault-optional-feature',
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
        featureTypes: strList(fm.feature_type),
        kind: str(fm.kind),
        prerequisite: str(fm.prerequisite),
        prerequisiteLevel: num(fm.prerequisite_level),
        tree: str(fm.tree),
        tier: num(fm.tier),
        modification: bool(fm.modification),
        martialLevel: num(fm.martial_level),
        consumes: str(fm.consumes),
        tags: strList(fm.tags),
      }
    },
  })
}
