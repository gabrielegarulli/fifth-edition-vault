import {
  isStandardCondition,
  optionalFeatureFamily,
  type BackgroundRow,
  type ConditionRow,
  type LanguageRow,
  type OptionalFeatureRow,
  type SpeciesRow,
} from '../../compendium'

/**
 * The shelves of the three prose-first catalogs: Species, Backgrounds and
 * Conditions (MYDND-306). None has a design canvas of its own, so they share
 * one page frame (`catalogs/ui/ShelfCatalog.tsx`) and differ only in what puts
 * a row on a shelf, which is here, and pure.
 *
 * Every shelf is decided from frontmatter, so drawing a page reads no file.
 */

export interface LoreShelf {
  id: string
  label: string
  /** The shelf's subtitle. */
  when: string
  /** A canvas tone, drawn by `.bst-dot--<tone>` as Feats' shelves are. */
  tone: 'teal' | 'violet' | 'orange' | 'gold' | 'rose' | 'none'
}

/** Rows grouped onto `shelves` by `shelfOf`, in shelf order, each sorted by name. Empty shelves stay. */
export function shelveBy<R extends { name: string }>(
  rows: readonly R[],
  shelves: readonly LoreShelf[],
  shelfOf: (row: R) => string,
): Array<{ shelf: LoreShelf; rows: R[] }> {
  return shelves.map(shelf => ({
    shelf,
    rows: rows.filter(r => shelfOf(r) === shelf.id).sort((a, b) => a.name.localeCompare(b.name)),
  }))
}

// --- editions --------------------------------------------------------------

/**
 * `2024`, `2014`, or `none`. The exporter writes `5.5e` and `5.0e`; a
 * hand-written note may say the year, so both spellings are read.
 */
export type EditionKey = '2024' | '2014' | 'none'

export function editionKey(edition: string | null): EditionKey {
  const e = (edition ?? '').trim().toLowerCase()
  if (e === '5.5e' || e === '2024') return '2024'
  if (e === '5.0e' || e === '5e' || e === '2014') return '2014'
  return 'none'
}

export const EDITION_LABELS: Record<EditionKey, string> = {
  2024: '2024 rules',
  2014: '2014 rules',
  none: 'No edition',
}

export const EDITION_KEYS: readonly EditionKey[] = ['2024', '2014', 'none']

// --- species ---------------------------------------------------------------

export const SPECIES_SHELVES: readonly LoreShelf[] = [
  { id: 'medium', label: 'Medium', when: 'Most species', tone: 'violet' },
  { id: 'small', label: 'Small', when: 'Halflings, gnomes and their kin', tone: 'teal' },
  { id: 'small-or-medium', label: 'Small or Medium', when: 'You choose when you make the character', tone: 'orange' },
  { id: 'large', label: 'Large', when: 'Bigger than a door frame', tone: 'gold' },
  // Tiny, or no size in the note. Last, and only drawn when something is on it.
  { id: 'other', label: 'Other', when: 'Another size, or none in the note', tone: 'none' },
]

/**
 * A species' shelf from its `size`. The exporter writes `Medium or Small` and
 * `Small or Medium` for the same choice (27 and 21 notes in Lore, 2026-12-04),
 * so either order is the one shelf.
 */
export function speciesSizeShelf(size: string | null): string {
  const s = (size ?? '').toLowerCase()
  const small = /\bsmall\b/.test(s)
  const medium = /\bmedium\b/.test(s)
  if (small && medium) return 'small-or-medium'
  if (medium) return 'medium'
  if (small) return 'small'
  if (/\blarge\b/.test(s)) return 'large'
  return 'other'
}

export const shelveSpecies = (rows: readonly SpeciesRow[]) => shelveBy(rows, SPECIES_SHELVES, r => speciesSizeShelf(r.size))

/** `Medium · 30 ft. · Darkvision 60 ft.`: a species card's one line. */
export function speciesLine(row: Pick<SpeciesRow, 'size' | 'speed' | 'darkvision'>): string {
  return [
    row.size,
    row.speed !== null ? `${row.speed} ft.` : null,
    row.darkvision ? `Darkvision ${row.darkvision} ft.` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

// --- backgrounds -----------------------------------------------------------

export const BACKGROUND_SHELVES: readonly LoreShelf[] = [
  { id: '2024', label: '2024 rules', when: 'Three scores, an origin feat', tone: 'teal' },
  { id: '2014', label: '2014 rules', when: 'Skills, tools and a feature', tone: 'violet' },
  { id: 'none', label: 'Other', when: 'No edition in the note', tone: 'none' },
]

export const shelveBackgrounds = (rows: readonly BackgroundRow[]) =>
  shelveBy(rows, BACKGROUND_SHELVES, r => editionKey(r.edition))

// --- conditions ------------------------------------------------------------

export const CONDITION_SHELVES: readonly LoreShelf[] = [
  { id: 'standard', label: 'Standard', when: 'The rules’ fifteen, offered on every sheet', tone: 'teal' },
  { id: 'other', label: 'From other books', when: 'A book’s or a table’s own', tone: 'violet' },
  // MYDND-330: from their own catalog, shelved here because a GM looks for
  // Sewer Plague where Poisoned is. Never on a sheet's picker.
  { id: 'disease', label: 'Diseases', when: 'Contagions and plagues', tone: 'rose' },
]

/** A condition's shelf; a row the page marks `kind: 'disease'` goes on the diseases'. */
export const conditionShelf = (row: Pick<ConditionRow, 'name'> & { kind?: string }): string =>
  row.kind === 'disease' ? 'disease' : isStandardCondition(row.name) ? 'standard' : 'other'

export const shelveConditions = <R extends Pick<ConditionRow, 'name'> & { kind?: string }>(rows: readonly R[]) =>
  shelveBy(rows, CONDITION_SHELVES, conditionShelf)

// --- optional features -----------------------------------------------------

/**
 * Optional features by family (MYDND-330), from their `feature_type` codes:
 * `FS:F` and `FS:R` are both fighting styles. A homebrew book's own code is
 * on Other. 5etools ships 233, measured 2026-12-05: 89 invocations, 48 Battle
 * Master maneuvers, 27 fighting styles, 20 Metamagic, 17 disciplines, 16
 * infusions, 16 arcane shots, 6 runes, 4 pact boons, 4 renown perks.
 */
export const OPTIONAL_FEATURE_SHELVES: readonly LoreShelf[] = [
  { id: 'invocation', label: 'Eldritch Invocations', when: 'Warlock', tone: 'violet' },
  { id: 'pact-boon', label: 'Pact Boons', when: 'Warlock, 2014 rules', tone: 'violet' },
  { id: 'fighting-style', label: 'Fighting Styles', when: 'Fighter, Paladin, Ranger, Bard', tone: 'orange' },
  { id: 'maneuver', label: 'Maneuvers', when: 'Battle Master and kin', tone: 'gold' },
  { id: 'metamagic', label: 'Metamagic', when: 'Sorcerer', tone: 'rose' },
  { id: 'infusion', label: 'Artificer Infusions', when: 'Artificer', tone: 'teal' },
  { id: 'arcane-shot', label: 'Arcane Shots', when: 'Arcane Archer', tone: 'teal' },
  { id: 'elemental-discipline', label: 'Elemental Disciplines', when: 'Way of the Four Elements', tone: 'teal' },
  { id: 'rune', label: 'Runes', when: 'Rune Knight', tone: 'gold' },
  { id: 'other', label: 'Other', when: 'Another kind, or a book of its own', tone: 'none' },
]

export const shelveOptionalFeatures = (rows: readonly OptionalFeatureRow[]) =>
  shelveBy(rows, OPTIONAL_FEATURE_SHELVES, r => optionalFeatureFamily(r.featureTypes))

// --- languages -------------------------------------------------------------

/**
 * Languages by the table they are on (MYDND-332): the SRD's Standard and Rare
 * tables, the two secret ones a class keeps, and the 2014 books' Exotic. A
 * note that names no table is on Other.
 */
export const LANGUAGE_SHELVES: readonly LoreShelf[] = [
  { id: 'standard', label: 'Standard', when: 'Any character may choose one', tone: 'teal' },
  { id: 'rare', label: 'Rare', when: 'Planar, ancient, or of the deep', tone: 'violet' },
  { id: 'secret', label: 'Secret', when: 'A class’s own: Druidic, Thieves’ Cant', tone: 'gold' },
  { id: 'exotic', label: 'Exotic', when: 'The 2014 rules’ second table', tone: 'rose' },
  { id: 'other', label: 'Other', when: 'A monster’s tongue, or a book’s own', tone: 'none' },
]

/**
 * A language's shelf. 5e.tools files Druidic and Thieves' Cant under `rare`;
 * by name they go on Secret, as the SRD calls them.
 */
export const languageShelf = (row: Pick<LanguageRow, 'name' | 'category'>): string => {
  const name = row.name.trim().toLowerCase().replace(/[’]/g, "'")
  if (name === 'druidic' || name === "thieves' cant") return 'secret'
  return row.category ?? 'other'
}

export const shelveLanguages = (rows: readonly LanguageRow[]) => shelveBy(rows, LANGUAGE_SHELVES, languageShelf)
