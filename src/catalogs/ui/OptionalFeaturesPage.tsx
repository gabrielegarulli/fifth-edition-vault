// The Optional features catalog page (MYDND-330).

import { countValues, matchAnyField } from '../../platform'
import type { OptionalFeatureRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useCatalogRows, useFacetSet } from '../../platform/host'
import { editionKey, EDITION_LABELS, shelveOptionalFeatures } from '../model/loreShelves'
import { useCatalogPage } from './hooks/useCatalogPage'
import { useSourceFacet } from './hooks/useSourceFacet'
import { LoreDetail } from './LoreDetail'
import { EditionFilter, editionOptions } from './LoreFilters'
import { facetFilters } from './RailFilters'
import { ShelfCatalog } from './ShelfCatalog'
import { SourcePicker } from './SourcePicker'

/**
 * Optional features: invocations, fighting styles, maneuvers, Metamagic,
 * infusions, a shelf per family, each opening to its note. The notes come
 * from the 5etools importer; no exporter writes them yet.
 *
 * A reference, not a picker: the builder merges these notes into a class's
 * pickers by `feature_type` (`choices/model/choices/optionalFeatures.ts`, MYDND-331).
 */
export default function OptionalFeaturesPage() {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.optionalFeatures.list(), compendium.optionalFeatures)
  const hidden = useCatalogRows(() => compendium.optionalFeatures.hidden(), compendium.optionalFeatures)

  const sourceOptions = countValues(rows, r => r.source)
  const sources = useSourceFacet(sourceOptions)
  const editions = useFacetSet('editions')

  const catalog = useCatalogPage<OptionalFeatureRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<OptionalFeatureRow>([r => r.name, r => r.prerequisite]),
    facets: [
      { predicate: r => sources.has(r.source), active: sources.active, reset: sources.clear, deps: [sources.key] },
      {
        predicate: r => !editions.active || editions.selected.has(editionKey(r.edition)),
        active: editions.active,
        reset: editions.clear,
        deps: [editions.key],
      },
    ],
  })

  return (
    <ShelfCatalog
      title="Optional features"
      plural="optional features"
      noun="optional feature"
      rows={rows}
      hidden={hidden}
      catalog={catalog}
      shelves={shelveOptionalFeatures(catalog.filtered)}
      shelfNav="Kind"
      activeFilters={[...sources.filters, ...facetFilters('Edition', editions, v => EDITION_LABELS[v as keyof typeof EDITION_LABELS] ?? v)]}
      placeholder="Search name or prerequisite"
      rail={
        <>
          <SourcePicker options={sourceOptions} sources={sources} />
          <EditionFilter options={editionOptions(rows)} editions={editions} />
        </>
      }
      empty={
        <>
          <strong>No optional features in this vault</strong>
          Optional features are notes in a <code>{compendium.ruleFolder('optional-features')}/</code> folder. Import 5etools&apos;{' '}
          <code>optionalfeatures.json</code> from the 5etools importer to fill it.
        </>
      }
      line={r => r.prerequisite ?? 'No prerequisite'}
      tags={r => [r.consumes ? `Spends ${r.consumes}` : null, r.source].filter((t): t is string => !!t)}
      detail={(row, onClose) => (
        <LoreDetail
          catalog={compendium.optionalFeatures}
          row={row}
          sub={[row.kind ?? 'Optional feature', row.source].filter(Boolean).join(' · ')}
          chips={[
            row.prerequisite,
            row.consumes ? `Spends a ${row.consumes}` : null,
            editionKey(row.edition) === 'none' ? null : EDITION_LABELS[editionKey(row.edition)],
          ].filter((c): c is string => !!c)}
          chipsLabel="Prerequisite and cost"
          onClose={onClose}
        />
      )}
    />
  )
}
