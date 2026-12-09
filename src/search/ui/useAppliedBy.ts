// What links each condition (MYDND-334), for the results that follow a
// condition's name. The notes are read once per vault change, the first time
// a query names a condition, and shared by every search after it.

import { useEffect, useState } from 'react'

import type { Compendium } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useVaultGeneration } from '../../platform/host'
import { APPLIED_KINDS, LINKING_KINDS, indexAppliedBy, type AppliedBy } from '../model/appliedBy'
import { compendiumEntries } from '../model/entries'
import type { SearchEntry } from '../model/search'
import { compendiumRows } from './useVaultSearch'

/** How many notes are read at once: enough to be quick, few enough not to stall the pane. */
const BATCH = 64

type Index = Map<string, AppliedBy>

const built = new WeakMap<Compendium, { generation: number; index: Promise<Index> }>()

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
 * Every condition's and disease's links, by lower-cased name: `undefined`
 * while the notes are read, and while `wanted` is false, when nothing is read.
 */
export function useAppliedByIndex(wanted: boolean): Index | undefined {
  const compendium = useCompendium()
  const generation = useVaultGeneration()
  const [found, setFound] = useState<{ generation: number; index: Index } | null>(null)

  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    let cached = built.get(compendium)
    if (!cached || cached.generation !== generation) {
      cached = { generation, index: buildIndex(compendium).catch(() => new Map<string, AppliedBy>()) }
      built.set(compendium, cached)
    }
    void cached.index.then(index => {
      if (!cancelled) setFound({ generation, index })
    })
    return () => {
      cancelled = true
    }
  }, [wanted, compendium, generation])

  return wanted && found?.generation === generation ? found.index : undefined
}
