// An index the search reads out of the notes themselves, kept until a note it
// came from changes: what links a condition (MYDND-334), the features inside
// classes and species (MYDND-423).

import type { CatalogKey, Compendium } from '../../compendium'
import type { Changes, VaultChanges } from '../../platform'

/**
 * One index per compendium, with the generation it was built at.
 *
 * **The generation is the compendium's journal's, which is vault-wide**
 * (MYDND-382). It was the hook's own `useVaultGeneration`, a counter every
 * component starts at 0: a search mounted again after an edit (leave Home,
 * edit a spell, come back) matched the old entry at 0, and two searches
 * mounted at once, each on its own count, kept rebuilding each other's.
 * Without a journal (a test's stand-in) the hook's generation is still the
 * key, as it was.
 */
interface Built<T> {
  journal: VaultChanges | null
  generation: number
  index: Promise<T>
}

/** Whether a changed path is under the folders of one of these catalogs. */
export function changesCatalogs(compendium: Compendium, keys: readonly CatalogKey[], path: string): boolean {
  // Called on the catalog, never taken off it: a method held apart loses its `this`.
  return keys.some(key => compendium[key].watchesPath?.(path) ?? true)
}

/**
 * Whether a change can alter the index: a path under the folders of a catalog
 * it reads. A roll's `log/` append or a character's edit moves the journal and
 * leaves every note the index read as it was, so it keeps the index.
 */
function touches(compendium: Compendium, keys: readonly CatalogKey[], changes: Changes): boolean {
  if (changes === 'all') return true
  return [...changes].some(path => changesCatalogs(compendium, keys, path))
}

/**
 * `build`, run at most once per change to the notes of `keys`, and shared by
 * every search that asks. The answer's `fallback` keys it where the compendium
 * has no journal: the asking hook's own generation. A build that fails answers
 * `empty()`.
 */
export function vaultIndex<T>(
  keys: readonly CatalogKey[],
  build: (compendium: Compendium) => Promise<T>,
  empty: () => T,
): (compendium: Compendium, fallback: number) => Promise<T> {
  const built = new WeakMap<Compendium, Built<T>>()
  return (compendium, fallback) => {
    const journal = compendium.changes()
    const generation = journal ? journal.generation() : fallback
    const cached = built.get(compendium)
    if (cached && cached.journal === journal) {
      if (cached.generation === generation) return cached.index
      if (journal && !touches(compendium, keys, journal.since(cached.generation))) {
        cached.generation = generation
        return cached.index
      }
    }
    const index = build(compendium).catch(empty)
    built.set(compendium, { journal, generation, index })
    return index
  }
}
