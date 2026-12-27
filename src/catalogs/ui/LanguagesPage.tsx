// The Languages catalog page (MYDND-332).

import { countValues, matchAnyField } from '../../platform'
import type { LanguageRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useCatalogRows, useFacetSet } from '../../platform/host'
import { editionKey, EDITION_LABELS, LANGUAGE_SHELVES, languageShelf, shelveLanguages } from '../model/loreShelves'
import { useCatalogPage } from './hooks/useCatalogPage'
import { useSourceFacet } from './hooks/useSourceFacet'
import { LoreDetail } from './LoreDetail'
import { EditionFilter, editionOptions } from './LoreFilters'
import { facetFilters } from './RailFilters'
import { ShelfCatalog } from './ShelfCatalog'
import { SourcePicker } from './SourcePicker'

/**
 * Languages: a shelf per table, each opening to its note. The notes come from
 * dnd-rules-engine's `export:languages`, the 5etools importer, or the language
 * note builder. The builder's language pickers read this catalog, so a note
 * added here is offered there.
 */
export default function LanguagesPage() {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.languages.list(), compendium.languages)
  const hidden = useCatalogRows(() => compendium.languages.hidden(), compendium.languages)

  const sourceOptions = countValues(rows, r => r.source)
  const sources = useSourceFacet(sourceOptions)
  const editions = useFacetSet('editions')

  const catalog = useCatalogPage<LanguageRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<LanguageRow>([r => r.name, r => r.script, r => r.typicalSpeakers.join(' '), r => r.origin]),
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

  const shelfLabel = (row: LanguageRow) => LANGUAGE_SHELVES.find(s => s.id === languageShelf(row))?.label ?? 'Other'

  return (
    <ShelfCatalog
      title="Languages"
      plural="languages"
      noun="language"
      rows={rows}
      hidden={hidden}
      catalog={catalog}
      shelves={shelveLanguages(catalog.filtered)}
      shelfNav="Table"
      newNote={{ kind: 'language', label: 'language' }}
      activeFilters={[...sources.filters, ...facetFilters('Edition', editions, v => EDITION_LABELS[v as keyof typeof EDITION_LABELS] ?? v)]}
      placeholder="Search name, script or speakers"
      rail={
        <>
          <SourcePicker options={sourceOptions} sources={sources} />
          <EditionFilter options={editionOptions(rows)} editions={editions} />
        </>
      }
      empty={
        <>
          <strong>No languages in this vault</strong>
          Languages are notes in a <code>{compendium.ruleFolder('languages')}/</code> folder. Run{' '}
          <code>npm run export:languages</code> in dnd-rules-engine, import 5etools&apos; <code>languages.json</code>, or
          write one with the language builder. Until then, characters pick from the SRD&apos;s own tables.
        </>
      }
      line={r => [r.typicalSpeakers.join(', ') || r.origin, r.script ? `${r.script} script` : null].filter(Boolean).join(' · ') || shelfLabel(r)}
      tags={r => [r.source].filter((t): t is string => !!t)}
      detail={(row, onClose) => (
        <LoreDetail
          catalog={compendium.languages}
          row={row}
          sub={[`${shelfLabel(row)} language`, row.source].filter(Boolean).join(' · ')}
          chips={[
            row.script ? `Script: ${row.script}` : null,
            row.typicalSpeakers.length > 0 ? `Spoken by ${row.typicalSpeakers.join(', ')}` : row.origin ? `Origin: ${row.origin}` : null,
            editionKey(row.edition) === 'none' ? null : EDITION_LABELS[editionKey(row.edition)],
          ].filter((c): c is string => !!c)}
          chipsLabel="Script and speakers"
          edit={{ kind: 'language', label: 'language' }}
          onClose={onClose}
        />
      )}
    />
  )
}
