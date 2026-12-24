// What a saved character may be offered as one more feat (MYDND-402): the
// sheet's "Add feat" and the feat catalog's "Add to a character…". The builder
// and the level-up panel have the same answer from `useBuilderSources`, which
// reads far more than one feat needs.

import { useCompendium } from '../../compendium/host'
import type { SubclassFence } from '../../compendium'
import { useCatalogRows, useDetail, useDetails } from '../../platform/host'
import { featOffers, heldFeats, type ClassContext, type FactSources, type FeatData, type FeatOffer } from '../model/choices'
import { raceData, type BuilderDraft } from '../model/draft'

export interface FeatOfferState {
  offer: FeatOffer
  /** True while a note the answer rests on is unread: a feat's, for whether it may be taken twice, or a class's. */
  loading: boolean
  /** Why one of them could not be read; `loading` stays true with it, so nothing is saved on a guess. */
  error: string | null
}

export function useFeatOffer(draft: BuilderDraft, scores: FactSources['scores']): FeatOfferState {
  const compendium = useCompendium()
  const featRows = useCatalogRows(() => compendium.feats.list(), compendium.feats)
  const speciesRows = useCatalogRows(() => compendium.species.list(), compendium.species)
  const classRows = useCatalogRows(() => compendium.classes.list(), compendium.classes)

  const heldIds = [...new Set(heldFeats(draft).map(f => f.id))]
  const held = useDetails(compendium.feats, heldIds)
  const classes = useDetails(compendium.classes, draft.classes.flatMap(c => (c.id ? [c.id] : [])))
  const subclasses = useDetails(compendium.subclasses, draft.classes.flatMap(c => (c.subclass?.id ? [c.subclass.id] : [])))
  const speciesRow = speciesRows.find(s => s.id === draft.race?.id) ?? null
  const species = useDetail(compendium.species, speciesRow?.id ?? null)

  const contexts: ClassContext[] = draft.classes.map((c, index) => {
    const row = classRows.find(r => r.id === c.id)
    return {
      index,
      source: row ? { row, fence: classes.details.get(row.id)?.fence ?? null } : null,
      subclassId: c.subclass?.id ?? null,
      subclassFence: c.subclass ? ((subclasses.details.get(c.subclass.id)?.fence as SubclassFence | null) ?? null) : null,
    }
  })
  const feats: FeatData[] = heldIds.flatMap(id => {
    const row = featRows.find(f => f.id === id)
    return row ? [{ ...row, data: held.details.get(id)?.fence ?? {} }] : []
  })
  const race = speciesRow ? raceData(speciesRow, species.detail?.fence ?? null) : null

  return {
    offer: featOffers(
      draft,
      { contexts, race, feats, scores },
      { species: speciesRows.map(s => s.name), feats: featRows.map(f => f.name) },
    )(null),
    loading: held.loading || classes.loading || subclasses.loading || species.loading,
    error: held.error ?? classes.error ?? subclasses.error ?? species.error,
  }
}
