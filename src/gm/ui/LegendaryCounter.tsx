// A monster's legendary actions and resistances, counted on its row (MYDND-509).

import { Icon } from '../../platform/host'
import { lairMatters, legendaryLeft, spendLegendary } from '../model/legendary'
import type { LegendaryPools } from '../store/encounter'

const POOLS = [
  { pool: 'actions', label: 'Legendary actions', one: 'a legendary action' },
  { pool: 'resistances', label: 'Resistances', one: 'a legendary resistance' },
] as const

export function LegendaryCounter({
  name,
  legendary,
  onChange,
}: {
  name: string
  legendary: LegendaryPools
  onChange: (change: (l: LegendaryPools) => LegendaryPools) => void
}) {
  const left = legendaryLeft(legendary)
  return (
    <span role="group" aria-label={`${name}’s legendary actions`} className="bst-enc-legendary">
      {POOLS.filter(({ pool }) => left[pool].max > 0).map(({ pool, label, one }) => (
        <span key={pool} className="bst-enc-chip bst-enc-chip--legendary">
          <button
            type="button"
            className="bst-plain bst-enc-chip-x"
            // `aria-disabled`, not `disabled`: spending the last one must not drop the focus.
            aria-disabled={left[pool].left === 0}
            aria-label={`${name} uses ${one}`}
            title={`Use ${one}`}
            onClick={() => {
              if (left[pool].left > 0) onChange(l => spendLegendary(l, pool, 1))
            }}
          >
            <Icon name="minus" />
          </button>
          <span>
            {label}{' '}
            <strong className="bst-mono">
              {left[pool].left}/{left[pool].max}
            </strong>
          </span>
          <button
            type="button"
            className="bst-plain bst-enc-chip-x"
            aria-disabled={left[pool].left === left[pool].max}
            aria-label={`${name} takes back ${one}`}
            title={`Take back ${one}`}
            onClick={() => {
              if (left[pool].left < left[pool].max) onChange(l => spendLegendary(l, pool, -1))
            }}
          >
            <Icon name="plus" />
          </button>
        </span>
      ))}
      {lairMatters(legendary) && (
        <label className="bst-check">
          <input
            type="checkbox"
            className="bst-checkbox"
            checked={legendary.lair}
            aria-label={`${name} is in its lair`}
            onChange={e => {
              const lair = e.target.checked
              onChange(l => ({ ...l, lair }))
            }}
          />
          <span>In its lair</span>
        </label>
      )}
    </span>
  )
}
