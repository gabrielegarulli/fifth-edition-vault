// The Species catalog page (MYDND-306).

import { useState } from 'react'

import { countValues, matchAnyField } from '../../platform'
import type { SpeciesRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { NoteProblems } from '../../choices/host'
import { useCatalogRows, useFacetSet } from '../../platform/host'
import { editionKey, EDITION_LABELS, shelveSpecies, speciesLine } from '../model/loreShelves'
import { useCatalogPage } from './hooks/useCatalogPage'
import { useSourceFacet } from './hooks/useSourceFacet'
import { LoreDetail } from './LoreDetail'
import { EditionFilter, editionOptions, FlagFilter } from './LoreFilters'
import { facetFilters, flagFilter } from './RailFilters'
import { ShelfCatalog } from './ShelfCatalog'
import { SourcePicker } from './SourcePicker'

/**
 * Species, a shelf per size, each opening to its traits as the note writes
 * them.
 *
 * A subrace a parent species offers as a lineage (`offered_by`, MYDND-30) is
 * listed here as itself, since its traits are its own, and says whose it is.
 * The builder hides it, because there it is chosen through its parent.
 */
export default function SpeciesPage() {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.species.list(), compendium.species)
  const hidden = useCatalogRows(() => compendium.species.hidden(), compendium.species)

  const sourceOptions = countValues(rows, r => r.source)
  const sources = useSourceFacet(sourceOptions)
  const editions = useFacetSet('editions')
  const [darkvisionOnly, setDarkvisionOnly] = useState(false)

  const catalog = useCatalogPage<SpeciesRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<SpeciesRow>([r => r.name, r => r.size]),
    facets: [
      { predicate: r => sources.has(r.source), active: sources.active, reset: sources.clear, deps: [sources.key] },
      {
        predicate: r => !editions.active || editions.selected.has(editionKey(r.edition)),
        active: editions.active,
        reset: editions.clear,
        deps: [editions.key],
      },
      {
        predicate: r => !darkvisionOnly || hasDarkvision(r),
        active: darkvisionOnly,
        reset: () => setDarkvisionOnly(false),
        deps: [darkvisionOnly],
      },
    ],
  })

  const lineage = (r: SpeciesRow): string | null => lineageOf(rows, r)

  return (
    <ShelfCatalog
      title="Species"
      plural="species"
      noun="species"
      rows={rows}
      hidden={hidden}
      catalog={catalog}
      shelves={shelveSpecies(catalog.filtered)}
      shelfNav="Size"
      activeFilters={[
        ...sources.filters,
        ...facetFilters('Edition', editions, v => EDITION_LABELS[v as keyof typeof EDITION_LABELS] ?? v),
        ...flagFilter('Has darkvision', darkvisionOnly, () => setDarkvisionOnly(false)),
      ]}
      placeholder="Search name or size"
      rail={
        <>
          <SourcePicker options={sourceOptions} sources={sources} />
          <EditionFilter options={editionOptions(rows)} editions={editions} />
          <FlagFilter
            title="Senses"
            label="Has darkvision"
            count={rows.filter(hasDarkvision).length}
            total={rows.length}
            checked={darkvisionOnly}
            onChange={setDarkvisionOnly}
          />
        </>
      }
      empty={
        <>
          <strong>No species in this vault</strong>
          Species are notes in a <code>{compendium.ruleFolder('species')}/</code> folder, each with a <code>vault-species</code> block in
          its body. Run the species exporter, or open a vault that has them.
        </>
      }
      line={r => speciesLine(r) || 'No size or speed in the note'}
      tags={r => [lineage(r), r.source].filter((t): t is string => !!t)}
      newNote={{ kind: 'species', label: 'species' }}
      detail={(row, onClose) => <SpeciesDetail row={row} onClose={onClose} />}
    />
  )
}

/** "Lineage of Elf": a parent's name for its slug, or the slug when the parent is not in the vault. */
const lineageOf = (rows: readonly SpeciesRow[], r: SpeciesRow): string | null =>
  r.offeredBy ? `Lineage of ${rows.find(x => x.id === r.offeredBy)?.name ?? r.offeredBy}` : null

/** One species, opened. Also the species builder's preview (MYDND-308), so the two cannot drift. */
export function SpeciesDetail({ row, onClose }: { row: SpeciesRow; onClose: () => void }) {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.species.list(), compendium.species)
  return (
    <LoreDetail
      catalog={compendium.species}
      row={row}
      sub={['Species', row.source].filter(Boolean).join(' · ')}
      chips={[
        row.size,
        row.speed !== null ? `Speed ${row.speed} ft.` : null,
        hasDarkvision(row) ? `Darkvision ${row.darkvision} ft.` : null,
        lineageOf(rows, row),
        editionKey(row.edition) === 'none' ? null : EDITION_LABELS[editionKey(row.edition)],
      ].filter((c): c is string => !!c)}
      chipsLabel="Size, speed and senses"
      problems={fence => <NoteProblems kind="species" fence={fence} />}
      edit={{ kind: 'species', label: 'species' }}
      onClose={onClose}
    />
  )
}

const hasDarkvision = (r: SpeciesRow): boolean => (r.darkvision ?? 0) > 0
