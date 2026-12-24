// What a domain above the search adds to it (MYDND-353): entries of its own,
// and what links one of them, for a query that names it. Harvesting supplies
// the components, the recipes and the quirks this way; the search imports nothing of it,
// so the SRD edition, which has no harvesting, has none of them.

import type { CompendiumRows } from './entries'
import type { Relation, SearchEntry } from './search'

/** What one link group holds: the keys of entries, any kind's, the search resolves. */
export interface ExtensionLinks {
  use: Relation
  keys: readonly string[]
}

/** One build of an extension, over one vault generation's rows. */
export interface SearchExtensionIndex {
  entries: readonly SearchEntry[]
  /**
   * What links `anchor`, a group per relation in the order to show them, or
   * `null` when the anchor is not one of this extension's entries.
   */
  linked(anchor: SearchEntry): readonly ExtensionLinks[] | null
}

export interface SearchExtension {
  /** Pure, and called once per vault change while a query is typed. */
  build(rows: CompendiumRows): SearchExtensionIndex
}
