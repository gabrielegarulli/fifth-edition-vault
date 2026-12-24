// The Encounter page's add controls: the party, a bare name, a monster from the
// bestiary, and whether whoever is added was surprised.

import { useState } from 'react'

import type { MonsterRow } from '../../compendium'

/**
 * `surprised` goes with each add rather than being the page's state, because
 * only what is added here reads it: a preset, or "add another" from the aside,
 * is marked on its row. It stays ticked until it is unticked, since four
 * ambushed goblins are four clicks (MYDND-404).
 */
export function EncounterAdders({
  narrow,
  busy,
  canAddParty,
  monsters,
  onParty,
  onName,
  onMonster,
}: {
  narrow: boolean
  busy: boolean
  canAddParty: boolean
  monsters: readonly MonsterRow[]
  onParty: (surprised: boolean) => void
  onName: (name: string, surprised: boolean) => void
  onMonster: (monster: MonsterRow, surprised: boolean) => void
}) {
  const [name, setName] = useState('')
  const [monsterQuery, setMonsterQuery] = useState('')
  const [surprised, setSurprised] = useState(false)

  const query = monsterQuery.trim().toLowerCase()
  const matches = query.length < 2 ? [] : monsters.filter(m => m.name.toLowerCase().includes(query)).slice(0, 8)

  return (
    <div className={narrow ? 'bst-enc-add bst-enc-add--narrow' : 'bst-enc-add'}>
      <button
        type="button"
        className="bst-plain bst-btn-secondary"
        disabled={busy || !canAddParty}
        onClick={() => onParty(surprised)}
      >
        + Party
      </button>
      <input
        type="text"
        value={name}
        placeholder="Add by name…"
        aria-label="Combatant name"
        className="bst-input"
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || name.trim() === '') return
          onName(name.trim(), surprised)
          setName('')
        }}
      />
      <input
        type="search"
        value={monsterQuery}
        placeholder="Add from the bestiary… (rolls in Atlas)"
        aria-label="Bestiary search"
        className="bst-input"
        onChange={e => setMonsterQuery(e.target.value)}
      />
      <label className="bst-check" title="Whoever you add here rolls Initiative with Disadvantage.">
        <input
          type="checkbox"
          className="bst-checkbox"
          checked={surprised}
          onChange={e => setSurprised(e.target.checked)}
        />
        <span>Add as surprised</span>
      </label>
      {matches.length > 0 && (
        <div className="bst-enc-matches">
          {matches.map(m => (
            <button
              key={m.id}
              type="button"
              className="bst-plain bst-pill"
              disabled={busy}
              onClick={() => {
                onMonster(m, surprised)
                setMonsterQuery('')
              }}
            >
              + {m.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
