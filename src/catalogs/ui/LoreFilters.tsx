import type { FacetSet } from '../../platform/host'
import { editionKey, EDITION_KEYS, EDITION_LABELS, type EditionKey } from '../model/loreShelves'
import { Check, FilterGroup } from './RailFilters'

/**
 * The rail filters the three prose-first catalogs share (MYDND-306).
 *
 * **A filter that cannot split the list is not drawn.** Lore's 76 backgrounds
 * are all 2024 rules and every one grants a feat, so an Edition with one
 * option or a "Grants a feat" that matches all of them would be a checkbox
 * that changes nothing. Another vault, with 2014 notes, gets them.
 */

/** The editions present, in `EDITION_KEYS` order, with how many rows each has. */
export function editionOptions(rows: ReadonlyArray<{ edition: string | null }>): Array<readonly [EditionKey, number]> {
  return EDITION_KEYS.map(key => [key, rows.filter(r => editionKey(r.edition) === key).length] as const).filter(([, n]) => n > 0)
}

export function EditionFilter({ options, editions }: { options: ReadonlyArray<readonly [EditionKey, number]>; editions: FacetSet }) {
  if (options.length < 2) return null
  return (
    <FilterGroup title="Edition" active={editions.selected.size}>
      {options.map(([key, count]) => (
        <Check
          key={key}
          label={EDITION_LABELS[key]}
          count={count}
          checked={editions.selected.has(key)}
          onChange={() => editions.toggle(key)}
        />
      ))}
    </FilterGroup>
  )
}

/** One on/off filter under its own heading, drawn only when it would split the list. */
export function FlagFilter({
  title,
  label,
  count,
  total,
  checked,
  onChange,
}: {
  title: string
  label: string
  /** How many rows it would leave. */
  count: number
  /** How many rows there are. */
  total: number
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  if (!checked && (count === 0 || count === total)) return null
  return (
    <FilterGroup title={title} active={checked ? 1 : 0}>
      <Check label={label} count={count} checked={checked} onChange={onChange} />
    </FilterGroup>
  )
}
