// The Backgrounds catalog page (MYDND-306).

import { useState } from 'react'

import { countValues, matchAnyField } from '../../platform'
import { ABILITY_LABELS, type BackgroundRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { NoteProblems } from '../../choices/host'
import { useCatalogRows, useFacetSet } from '../../platform/host'
import { raisesShort } from '../model/featShelves'
import { editionKey, EDITION_LABELS, shelveBackgrounds } from '../model/loreShelves'
import { useCatalogPage } from './hooks/useCatalogPage'
import { useSourceFacet } from './hooks/useSourceFacet'
import { LoreDetail } from './LoreDetail'
import { EditionFilter, editionOptions, FlagFilter } from './LoreFilters'
import { Check, facetFilters, FilterGroup, flagFilter } from './RailFilters'
import { ShelfCatalog } from './ShelfCatalog'
import { SourcePicker } from './SourcePicker'

/**
 * Backgrounds, a shelf per edition, each opening to what the background gives:
 * the scores it raises, its feat, its skills, then the note's own list of
 * tools and equipment, which no frontmatter key carries.
 */
export default function BackgroundsPage() {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.backgrounds.list(), compendium.backgrounds)
  const hidden = useCatalogRows(() => compendium.backgrounds.hidden(), compendium.backgrounds)

  const sourceOptions = countValues(rows, r => r.source)
  const sources = useSourceFacet(sourceOptions)
  const editions = useFacetSet('editions')
  const raises = useFacetSet('raises')
  const [featOnly, setFeatOnly] = useState(false)

  const catalog = useCatalogPage<BackgroundRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<BackgroundRow>([r => r.name, r => r.originFeat]),
    facets: [
      { predicate: r => sources.has(r.source), active: sources.active, reset: sources.clear, deps: [sources.key] },
      {
        predicate: r => !editions.active || editions.selected.has(editionKey(r.edition)),
        active: editions.active,
        reset: editions.clear,
        deps: [editions.key],
      },
      {
        // Any of the picked scores, as on Feats: "what raises STR or DEX".
        predicate: r => !raises.active || r.abilities.some(a => raises.selected.has(a)),
        active: raises.active,
        reset: raises.clear,
        deps: [raises.key],
      },
      {
        predicate: r => !featOnly || !!r.originFeat,
        active: featOnly,
        reset: () => setFeatOnly(false),
        deps: [featOnly],
      },
    ],
  })

  const raisesCount = (key: string) => rows.filter(r => r.abilities.includes(key)).length

  return (
    <ShelfCatalog
      title="Backgrounds"
      plural="backgrounds"
      noun="background"
      rows={rows}
      hidden={hidden}
      catalog={catalog}
      shelves={shelveBackgrounds(catalog.filtered)}
      shelfNav="Rules"
      activeFilters={[
        ...sources.filters,
        ...facetFilters('Edition', editions, v => EDITION_LABELS[v as keyof typeof EDITION_LABELS] ?? v),
        ...facetFilters('Raises', raises, v => ABILITY_LABELS.find(a => a.key === v)?.label ?? v),
        ...flagFilter('Grants a feat', featOnly, () => setFeatOnly(false)),
      ]}
      placeholder="Search name or feat"
      rail={
        <>
          <SourcePicker options={sourceOptions} sources={sources} />
          <EditionFilter options={editionOptions(rows)} editions={editions} />
          {ABILITY_LABELS.some(a => raisesCount(a.key) > 0) && (
            <FilterGroup title="Raises" className="bst-group--has" active={raises.selected.size}>
              {ABILITY_LABELS.map(a => (
                <Check
                  key={a.key}
                  label={a.label}
                  count={raisesCount(a.key)}
                  checked={raises.selected.has(a.key)}
                  onChange={() => raises.toggle(a.key)}
                />
              ))}
            </FilterGroup>
          )}
          <FlagFilter
            title="Feat"
            label="Grants a feat"
            count={rows.filter(r => !!r.originFeat).length}
            total={rows.length}
            checked={featOnly}
            onChange={setFeatOnly}
          />
        </>
      }
      empty={
        <>
          <strong>No backgrounds in this vault</strong>
          Backgrounds are notes in a <code>{compendium.ruleFolder('backgrounds')}/</code> folder, each with a <code>vault-background</code>{' '}
          block in its body. Run the background exporter, or open a vault that has them.
        </>
      }
      line={r => (r.originFeat ? `Feat: ${r.originFeat}` : 'No feat')}
      tags={r => [raisesLabel(r.abilities), r.source].filter((t): t is string => !!t)}
      newNote={{ kind: 'background', label: 'background' }}
      detail={(row, onClose) => <BackgroundDetail row={row} onClose={onClose} />}
    />
  )
}

/** One background, opened. Also the background builder's preview (MYDND-308), so the two cannot drift. */
export function BackgroundDetail({ row, onClose }: { row: BackgroundRow; onClose: () => void }) {
  const compendium = useCompendium()
  return (
    <LoreDetail
      catalog={compendium.backgrounds}
      row={row}
      sub={['Background', row.source].filter(Boolean).join(' · ')}
      chips={[
        raisesLabel(row.abilities),
        row.originFeat ? `Feat: ${row.originFeat}` : null,
        ...row.skillProficiencies.map(skillLabel),
        editionKey(row.edition) === 'none' ? null : EDITION_LABELS[editionKey(row.edition)],
      ].filter((c): c is string => !!c)}
      chipsLabel="Scores, feat and skills"
      keepProperties
      problems={() => <NoteProblems kind="background" fence={null} frontmatter={{ skill_proficiencies: row.skillProficiencies }} />}
      edit={{ kind: 'background', label: 'background' }}
      onClose={onClose}
    />
  )
}

/** `Raises INT/WIS/CHA`, or null when the note names no score. */
const raisesLabel = (abilities: readonly string[]): string | null => {
  const short = raisesShort(abilities)
  return short ? `Raises ${short === 'ANY' ? 'any' : short}` : null
}

/** `sleight of hand` → `Sleight of Hand`. */
const skillLabel = (slug: string): string =>
  slug
    .split(/[\s_-]+/)
    .map(w => (w === 'of' ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
