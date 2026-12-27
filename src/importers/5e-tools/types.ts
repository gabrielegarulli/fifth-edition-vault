import type { FiveEToolsEntityKind } from './entityFolders'

export type FiveEToolsCategory = 'spells' | 'bestiary' | 'items' | 'feats' | 'conditionsdiseases' | 'optionalfeatures' | 'languages' | 'backgrounds' | 'species' | 'classes'

export interface FiveEToolsRecord {
  name: string
  source?: string
  [key: string]: unknown
}

/**
 * Set by the coordinator on a record read from 5etools' `itemGroup` array
 * (MYDND-292), which the item mappers tag `variant-group`. A group carries no
 * field of its own that says so: `items[]` is also how some single items list
 * their variants.
 */
export const ITEM_GROUP_MARK = '__itemGroup'

/**
 * Set by the coordinator on a record read from 5etools' `disease` array
 * (MYDND-330). A disease record has nothing of its own that tells it from a
 * condition: both are `name`, `source`, `entries`, and only some diseases
 * carry a `type`.
 */
export const DISEASE_MARK = '__disease'

/**
 * Set by the coordinator on an optional feature from a file whose `_meta`
 * labels its feature types (MYDND-330): the file's `{ code: label }` map. A
 * homebrew book's codes (`KT:OR`) mean nothing without it.
 */
export const FEATURE_TYPE_LABELS_MARK = '__featureTypeLabels'

/**
 * Set by the coordinator on every record: the edition its note states, `5.5e`
 * or `5.0e` (MYDND-477). It rests on the record's file and on `books.json`,
 * which a mapper does not see.
 */
export const EDITION_MARK = '__edition'

export interface ImportCandidate {
  path: string
  category: FiveEToolsCategory
}

export interface ImportFile {
  path: string
  category: FiveEToolsCategory
  records: FiveEToolsRecord[]
}

export interface MappedNote {
  kind: FiveEToolsEntityKind
  name: string
  /**
   * The note's slug when it is not the name's: a subclass is
   * `<class>-<subclass>`, as the exporter writes it, so two classes'
   * "Champion" do not meet. The importer's paths start from it (MYDND-294).
   */
  slug?: string
  markdown: string
}
