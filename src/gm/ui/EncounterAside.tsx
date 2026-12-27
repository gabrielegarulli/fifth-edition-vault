import { MonsterDetail } from '../../catalogs/host'
import type { MonsterRow, StatblockFence } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { conditionLabel } from '../../dice'
import { useCatalogRows, type useRouteLink } from '../../platform/host'
import type { ResolvedCombatantStatus } from '../model/encounterStatus'
import type { Combatant } from '../store/encounter'

/** The aside's body on `/gm/encounter`: a monster's own statblock, or a character's live numbers. */
export function EncounterAside({
  c,
  status,
  onSheet,
  onAddAnother,
  onRescale,
  count,
  busy,
  onClose,
}: {
  c: Combatant
  status: ResolvedCombatantStatus
  onSheet: (path: string) => ReturnType<ReturnType<typeof useRouteLink>>
  /** The statblock's own "Add to an encounter…", here adding another of it. */
  onAddAnother: (monster: MonsterRow, scaledCr?: number | null) => Promise<void>
  /** Rescale this combatant in place when the GM adjusts its CR in the aside. */
  onRescale: (id: string, monster: MonsterRow, scaledCr: number | null, scaledFence: StatblockFence | null) => void
  count: number
  busy: boolean
  /** Back to whoever is acting. */
  onClose: () => void
}) {
  const compendium = useCompendium()
  const rows = useCatalogRows(() => compendium.monsters.list(), compendium.monsters)
  const monster = c.monsterId ? (rows.find(r => r.id === c.monsterId) ?? null) : null
  const hasStatus = Boolean(status.concentration) || status.conditions.length > 0

  if (monster) {
    return (
      <div className="my-dnd-vault__scroll bst-enc-monster">
        {hasStatus && (
          <div className="bst-enc-aside-status">
            {status.concentration && (
              <span className="bst-enc-chip bst-enc-chip--conc">Conc: {status.concentration}</span>
            )}
            {status.conditions.map(raw => (
              <span key={raw} className="bst-enc-chip">
                {conditionLabel(raw.trim().toLowerCase())}
              </span>
            ))}
          </div>
        )}
        <MonsterDetail
          key={c.id}
          monster={monster}
          onClose={onClose}
          initialScaledCr={c.scaledCr}
          onScaledCrChange={(scaledCr, scaledFence) => onRescale(c.id, monster, scaledCr, scaledFence)}
          encounter={{ add: scaledCr => onAddAnother(monster, scaledCr), count, busy }}
        />
      </div>
    )
  }

  return (
    <div className="bst-detail-head">
      <div className="bst-detail-id">
        <span aria-hidden="true" className="bst-token bst-roster-token bst-token--xl">
          {c.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="bst-detail-names">
          <h2 className="bst-detail-name">{c.name}</h2>
          <span className="bst-detail-sub">
            {c.kind === 'pc' ? (status.synced ? 'Character · live vitals' : 'Character') : 'Added by name'}
          </span>
        </div>
      </div>
      <div className="bst-vitals">
        <div className="bst-vital">
          <span className="bst-vital-label">AC</span>
          <span className="bst-vital-value">{status.ac ?? '—'}</span>
        </div>
        <div className="bst-vital">
          <span className="bst-vital-label">HP</span>
          <span className="bst-vital-value">
            {status.maxHp > 0
              ? `${status.hp} / ${status.maxHp}${status.tempHp > 0 ? ` +${status.tempHp}` : ''}`
              : '—'}
          </span>
        </div>
        <div className="bst-vital">
          <span className="bst-vital-label">INIT</span>
          <span className="bst-vital-value">{c.initiative ?? '—'}</span>
        </div>
      </div>
      {hasStatus && (
        <div className="bst-enc-chips">
          {status.concentration && (
            <span className="bst-enc-chip bst-enc-chip--conc">Conc: {status.concentration}</span>
          )}
          {status.conditions.map(raw => (
            <span key={raw} className="bst-enc-chip">
              {conditionLabel(raw.trim().toLowerCase())}
            </span>
          ))}
        </div>
      )}
      {c.characterId && (
        <button type="button" className="bst-plain bst-btn-secondary" {...onSheet(c.characterId)}>
          Open sheet
        </button>
      )}
    </div>
  )
}
