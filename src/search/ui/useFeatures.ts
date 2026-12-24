// The features inside classes, subclasses and species (MYDND-423), read out of
// the notes the first time a query is typed and again only when one changes.

import { useEffect, useState } from 'react'

import type { Compendium } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { FEATURE_CATALOGS, featureEntries, featureOwners } from '../model/features'
import type { SearchEntry } from '../model/search'
import { vaultIndex } from './vaultIndex'

/** How many notes are read before the pane gets a turn: a note's YAML is parsed on its thread. */
const BATCH = 24

const breathe = () => new Promise<void>(resolve => window.setTimeout(resolve, 0))

async function readFeatures(compendium: Compendium): Promise<readonly SearchEntry[]> {
  const owners = featureOwners({
    classes: compendium.classes.list(),
    subclasses: compendium.subclasses.list(),
    species: compendium.species.list(),
  })
  const out: SearchEntry[] = []
  for (let i = 0; i < owners.length; i += BATCH) {
    if (i > 0) await breathe()
    const batch = owners.slice(i, i + BATCH)
    const fences = await Promise.all(
      batch.map(async ({ entry }) => {
        const { key, id } = entry.catalog!
        // A note that cannot be read has no features; the rest still do.
        const detail = await compendium[key].detail(id).catch(() => null)
        return detail?.fence
      }),
    )
    batch.forEach((owner, j) => out.push(...featureEntries(owner, fences[j])))
  }
  return out
}

/** Every feature in the vault, read at most once per change to the notes that hold them. */
export const featureIndex = vaultIndex<readonly SearchEntry[]>(FEATURE_CATALOGS, readFeatures, () => [])

/**
 * The features, `null` until they are first read. **`enabled` false reads
 * nothing.** After an edit the ones already read stay until the new ones are
 * in, so a change elsewhere in the vault never empties the list for a moment.
 */
export function useFeatures(enabled: boolean, generation: number): readonly SearchEntry[] | null {
  const compendium = useCompendium()
  const [read, setRead] = useState<{ from: Compendium; entries: readonly SearchEntry[] } | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void featureIndex(compendium, generation).then(entries => {
      if (!cancelled) setRead(was => (was?.from === compendium && was.entries === entries ? was : { from: compendium, entries }))
    })
    return () => {
      cancelled = true
    }
  }, [enabled, compendium, generation])

  return read?.from === compendium ? read.entries : null
}
