import { useEffect, useState } from 'react'

import { improvementDefs, type ImprovementDef } from '../model/companion'
import type { MonsterCatalog } from '../../compendium'
import { reasonOf, reported } from '../../platform'
import { changesNote, useVaultGeneration } from '../../platform/host'

/**
 * The improvement trees of the familiars a draft has picked, by monster id
 * (MYDND-126) — `useDetails`'s shape over `monsters.companion`, since the tree is
 * a second fence on the note and `detail` returns only the statblock.
 *
 * `loading` is derived from whether the stored response is for these ids, never
 * held as a flag, and stays true when a note could not be read (`error`), both
 * for the reasons `useDetails` gives.
 */
export interface CompanionsState {
  trees: ReadonlyMap<string, ImprovementDef[]>
  loading: boolean
  error: string | null
}

const EMPTY = new Map<string, never>()

export function useCompanions(monsters: MonsterCatalog, ids: readonly string[]): CompanionsState {
  const key = [...new Set(ids)].sort().join('\u0001')
  const generation = useVaultGeneration({ match: path => changesNote(monsters, ids, path) })
  const [loaded, setLoaded] = useState<{ key: string; value: Map<string, ImprovementDef[]>; error: string | null } | null>(null)

  useEffect(() => {
    if (key === '') return
    let cancelled = false
    async function run() {
      const value = new Map<string, ImprovementDef[]>()
      try {
        for (const id of key.split('\u0001')) value.set(id, improvementDefs(await monsters.companion(id)))
        if (!cancelled) setLoaded({ key, value, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ key, value, error: reported('GEWCB4', `Could not read a companion's improvements: ${reasonOf(err)}`, err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [monsters, key, generation])

  if (key === '') return { trees: EMPTY, loading: false, error: null }
  const answered = loaded?.key === key
  const error = answered ? loaded.error : null
  return { trees: answered ? loaded.value : EMPTY, loading: !answered || error !== null, error }
}
