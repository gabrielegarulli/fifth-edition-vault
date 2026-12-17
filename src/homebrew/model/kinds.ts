import type { CatalogKey, NoteKind } from '../../compendium'

/**
 * The kinds of rules note a builder writes (MYDND-233), in the order the cards
 * shipped them: the four flat notes, then the feat, the first with effects;
 * then species, background and subclass (MYDND-308); then the language
 * (MYDND-332), which the character builder's pickers offer once saved; then
 * the monster (MYDND-341), emitting both frontmatter and an Atlas-ready
 * `statblock` fence. Class is its own card.
 */
export const BUILDER_KINDS = [
  'spell',
  'condition',
  'item',
  'magic-item',
  'feat',
  'species',
  'background',
  'subclass',
  'language',
  'monster',
] as const satisfies readonly NoteKind[]

export type BuilderKind = (typeof BUILDER_KINDS)[number]

export const isBuilderKind = (value: string): value is BuilderKind => (BUILDER_KINDS as readonly string[]).includes(value)

/** "New homebrew spell", "a magic item": the kind as a sentence says it. */
export const BUILDER_LABEL: Readonly<Record<BuilderKind, string>> = {
  spell: 'spell',
  condition: 'condition',
  item: 'item',
  'magic-item': 'magic item',
  feat: 'feat',
  species: 'species',
  background: 'background',
  subclass: 'subclass',
  language: 'language',
  monster: 'monster',
}

/** What the builder's free-text prose field is called on screen and in validation messages. */
export const DESCRIPTION_LABEL: Readonly<Record<BuilderKind, string>> = {
  spell: 'Description',
  condition: 'Description',
  item: 'Description',
  'magic-item': 'Description',
  feat: 'Introduction',
  species: 'Introduction',
  background: 'Introduction',
  subclass: 'Introduction',
  language: 'Description',
  monster: 'Notes & lore',
}

/** The catalog each kind lists in: where the read-back and the name check look. */
export const BUILDER_CATALOG: Readonly<Record<BuilderKind, CatalogKey>> = {
  spell: 'spells',
  condition: 'conditions',
  item: 'items',
  'magic-item': 'magicItems',
  feat: 'feats',
  species: 'species',
  background: 'backgrounds',
  subclass: 'subclasses',
  language: 'languages',
  monster: 'monsters',
}

/**
 * The subfolder of the homebrew folder each kind is offered first, before the
 * GM has saved one: `Homebrew/Spells`. Only a default; any subfolder lists.
 */
export const DEFAULT_SUBFOLDER: Readonly<Record<BuilderKind, string>> = {
  spell: 'Spells',
  condition: 'Conditions',
  item: 'Items',
  'magic-item': 'Magic Items',
  feat: 'Feats',
  species: 'Species',
  background: 'Backgrounds',
  subclass: 'Subclasses',
  language: 'Languages',
  monster: 'Bestiary',
}

/** The source a builder offers before the GM has saved one (MYDND-232's convention). */
export const DEFAULT_SOURCE = 'Homebrew'

/** What `data.json` remembers per kind (`homebrewBuilders`): where it was last saved, and as which book. */
export interface BuilderDefaults {
  /** The subfolder of the homebrew folder; `''` is the homebrew folder itself. */
  folder: string
  source: string
}

export type BuilderSettings = Partial<Record<BuilderKind, BuilderDefaults>>

/** The kind's remembered defaults, or the first-time ones. */
export function builderDefaults(settings: BuilderSettings | undefined, kind: BuilderKind): BuilderDefaults {
  const saved = settings?.[kind]
  return {
    folder: typeof saved?.folder === 'string' ? saved.folder : DEFAULT_SUBFOLDER[kind],
    source: typeof saved?.source === 'string' && saved.source.trim() !== '' ? saved.source : DEFAULT_SOURCE,
  }
}

/**
 * `homebrewBuilders` as `data.json` held it, cleaned: only builder kinds, only
 * string values. A hand-edited `data.json` degrades to the defaults; it never
 * throws on load.
 */
export function mergeBuilderSettings(stored: unknown): BuilderSettings {
  const out: BuilderSettings = {}
  if (!stored || typeof stored !== 'object') return out
  for (const [kind, value] of Object.entries(stored as Record<string, unknown>)) {
    if (!isBuilderKind(kind) || !value || typeof value !== 'object') continue
    const { folder, source } = value as Record<string, unknown>
    if (typeof folder === 'string' && typeof source === 'string') out[kind] = { folder, source }
  }
  return out
}
