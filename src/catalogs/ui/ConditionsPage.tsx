// The Conditions catalog page (MYDND-306), its diseases shelf MYDND-330's.

import { useMemo } from 'react'

import { artKey, countValues, matchAnyField } from '../../platform'
import type { ConditionRow, DiseaseRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { SetMark, useCatalogRows, useFacetSet } from '../../platform/host'
import { editionKey, EDITION_LABELS, shelveConditions } from '../model/loreShelves'
import { useCatalogPage } from './hooks/useCatalogPage'
import { useSourceFacet } from './hooks/useSourceFacet'
import { LoreDetail } from './LoreDetail'
import { EditionFilter, editionOptions } from './LoreFilters'
import { facetFilters } from './RailFilters'
import { ShelfCatalog } from './ShelfCatalog'
import { SourcePicker } from './SourcePicker'

/**
 * A row of this page: a condition, or a disease from its own catalog
 * (MYDND-330). A disease's `id` is prefixed, so the two catalogs' slugs never
 * meet in `?open=`, and `slug` is what its catalog reads it by. A condition
 * keeps its bare slug: the sheet's and the party page's pills open it by that.
 */
type PageRow = (ConditionRow & { kind: 'condition' }) | (DiseaseRow & { kind: 'disease'; slug: string })

/** The `?open=` id of a disease: `disease:sewer-plague`. */
const DISEASE_ID = 'disease:'

/**
 * Conditions: the standard fifteen on one shelf, a book's own on another, and
 * the diseases on a third (MYDND-330), each opening to its note's rules text.
 * The table's mid-combat reference.
 *
 * A condition note is prose and nothing else (`compendium/model/conditions.ts`),
 * so a card is its name and its book, and the open one is the note. A disease
 * is the same, read from its own catalog, so the sheet's condition picker
 * never offers one.
 */
export default function ConditionsPage() {
  const compendium = useCompendium()
  const conditions = useCatalogRows(() => compendium.conditions.list(), compendium.conditions)
  const diseases = useCatalogRows(() => compendium.diseases.list(), compendium.diseases)
  const conditionsHidden = useCatalogRows(() => compendium.conditions.hidden(), compendium.conditions)
  const diseasesHidden = useCatalogRows(() => compendium.diseases.hidden(), compendium.diseases)
  const rows = useMemo<PageRow[]>(
    () => [
      ...conditions.map(r => ({ ...r, kind: 'condition' as const })),
      ...diseases.map(r => ({ ...r, id: `${DISEASE_ID}${r.id}`, slug: r.id, kind: 'disease' as const })),
    ],
    [conditions, diseases],
  )
  const hidden = useMemo(() => [...conditionsHidden, ...diseasesHidden], [conditionsHidden, diseasesHidden])

  const sourceOptions = countValues(rows, r => r.source)
  const sources = useSourceFacet(sourceOptions)
  const editions = useFacetSet('editions')

  const catalog = useCatalogPage<PageRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<PageRow>([r => r.name]),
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

  const options = editionOptions(rows)

  return (
    <ShelfCatalog
      title="Conditions"
      plural="conditions"
      noun="condition"
      rows={rows}
      hidden={hidden}
      catalog={catalog}
      shelves={shelveConditions(catalog.filtered)}
      shelfNav="Kind"
      activeFilters={[...sources.filters, ...facetFilters('Edition', editions, v => EDITION_LABELS[v as keyof typeof EDITION_LABELS] ?? v)]}
      placeholder="Search conditions"
      rail={
        <>
          <SourcePicker options={sourceOptions} sources={sources} />
          <EditionFilter options={options} editions={editions} />
        </>
      }
      empty={
        <>
          <strong>No conditions in this vault</strong>
          Conditions are notes in a <code>{compendium.ruleFolder('conditions')}/</code> folder, and diseases in{' '}
          <code>{compendium.ruleFolder('diseases')}/</code>. Run the condition exporter, import 5etools&apos; conditions and diseases, or open
          a vault that has them.
        </>
      }
      mark={r => (r.kind === 'condition' ? <SetMark set="conditions" artKey={artKey('conditions', r.name)} className="bst-school--sm" /> : null)}
      line={r =>
        [r.kind === 'disease' ? r.diseaseType : null, r.source, EDITION_LABELS[editionKey(r.edition)]].filter(Boolean).join(' · ')
      }
      detail={(row, onClose) =>
        row.kind === 'disease' ? (
          <LoreDetail
            catalog={compendium.diseases}
            row={{ ...row, id: row.slug }}
            sub={['Disease', row.diseaseType, row.source].filter(Boolean).join(' · ')}
            chips={[EDITION_LABELS[editionKey(row.edition)]].filter(e => e !== EDITION_LABELS.none)}
            chipsLabel="Edition"
            onClose={onClose}
          />
        ) : (
          <LoreDetail
            catalog={compendium.conditions}
            row={row}
            sub={['Condition', row.source].filter(Boolean).join(' · ')}
            chips={[EDITION_LABELS[editionKey(row.edition)]].filter(e => e !== EDITION_LABELS.none)}
            chipsLabel="Edition"
            edit={{ kind: 'condition', label: 'condition' }}
            onClose={onClose}
          />
        )
      }
      newNote={{ kind: 'condition', label: 'condition' }}
    />
  )
}
