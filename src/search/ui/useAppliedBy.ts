// What links each condition (MYDND-334), for the results that follow a
// condition's name. The notes are read once per vault change, the first time
// a query names a condition, and shared by every search after it.

import { useEffect, useState } from 'react'

import { CATALOG_KEYS, type Compendium } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import type { Changes, VaultChanges } from '../../platform'
import { useVaultGeneration } from '../../platform/host'
import { APPLIED_KINDS, LINKING_KINDS, indexAppliedBy, type AppliedBy } from '../model/appliedBy'
import { compendiumEntries } from '../model/entries'
import type { SearchEntry } from '../model/search'
import { compendiumRows } from './useVaultSearch'

/** How many notes are read at once: enough to be quick, few enough not to stall the pane. */
const BATCH = 64

type Index = Map<string, AppliedBy>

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
interface Built {
  journal: VaultChanges | null
  generation: number
  index: Promise<Index>
}

const built = new WeakMap<Compendium, Built>()

async function buildIndex(compendium: Compendium): Promise<Index> {
  const entries = compendiumEntries(compendiumRows(compendium))
  const names = entries.filter(e => APPLIED_KINDS.has(e.kind)).map(e => e.name)
  const linking = entries.filter(e => LINKING_KINDS.has(e.kind) && e.notePath)
  const notes: { entry: SearchEntry; body: string }[] = []
  for (let i = 0; i < linking.length; i += BATCH) {
    const batch = linking.slice(i, i + BATCH)
    const bodies = await Promise.all(batch.map(e => compendium.readNote(e.notePath!).catch(() => '')))
    batch.forEach((entry, j) => notes.push({ entry, body: bodies[j] ?? '' }))
  }
  return indexAppliedBy(notes, names)
}

/**
 * Whether a change can alter the index: a path under any rules catalog's
 * folders. A roll's `log/` append or a character's edit moves the journal and
 * leaves every note the index read as it was, so it keeps the index.
 */
function touchesRules(compendium: Compendium, changes: Changes): boolean {
  if (changes === 'all') return true
  for (const path of changes) {
    for (const key of CATALOG_KEYS) {
      // Called on the catalog, never taken off it: a method held apart loses its `this`.
      if (compendium[key].watchesPath?.(path) ?? true) return true
    }
  }
  return false
}

/**
 * The compendium's index, built at most once per change to its notes, and
 * shared by every search that asks. `fallback` keys it where the compendium has
 * no journal: the asking hook's own generation.
 */
export function appliedByIndex(compendium: Compendium, fallback: number): Promise<Index> {
  const journal = compendium.changes()
  const generation = journal ? journal.generation() : fallback
  const cached = built.get(compendium)
  if (cached && cached.journal === journal) {
    if (cached.generation === generation) return cached.index
    if (journal && !touchesRules(compendium, journal.since(cached.generation))) {
      cached.generation = generation
      return cached.index
    }
  }
  const index = buildIndex(compendium).catch(() => new Map<string, AppliedBy>())
  built.set(compendium, { journal, generation, index })
  return index
}

/**
 * Every condition's and disease's links, by lower-cased name: `undefined`
 * while the notes are read, and while `wanted` is false, when nothing is read.
 */
export function useAppliedByIndex(wanted: boolean): Index | undefined {
  const compendium = useCompendium()
  // What re-runs the effect when the vault changes; the cache is keyed apart.
  const generation = useVaultGeneration()
  const [found, setFound] = useState<{ generation: number; index: Index } | null>(null)

  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    void appliedByIndex(compendium, generation).then(index => {
      if (!cancelled) setFound({ generation, index })
    })
    return () => {
      cancelled = true
    }
  }, [wanted, compendium, generation])

  return wanted && found?.generation === generation ? found.index : undefined
}
