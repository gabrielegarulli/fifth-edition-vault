import { useState } from 'react'

import type { EncounterPreset, PresetCombatant } from '../store/encounterPresets'

/** Summarise a preset's foes into `2 Goblin, 1 Ogre`. */
function summarisePreset(combatants: readonly PresetCombatant[]): string {
  const counts = new Map<string, number>()
  for (const c of combatants) {
    counts.set(c.name, (counts.get(c.name) ?? 0) + 1)
  }
  return [...counts.entries()].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(', ')
}

/**
 * Saved encounter presets fold on `/gm/encounter` (MYDND-309).
 *
 * Lets the GM prep a fight, save its non-PC lineup under a name, and load it
 * back into the active tracker in one click (with a confirmation step when an
 * active fight has already started).
 */
export function EncounterPresets({
  presets,
  loading,
  busy,
  canSave,
  encounterStarted,
  onSave,
  onLoad,
  onDelete,
}: {
  presets: readonly EncounterPreset[]
  loading: boolean
  busy: boolean
  canSave: boolean
  encounterStarted: boolean
  onSave: (name: string) => Promise<void>
  onLoad: (preset: EncounterPreset) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [confirmLoadId, setConfirmLoadId] = useState<string | null>(null)

  const handleSave = async () => {
    const trimmed = name.trim()
    if (!trimmed || !canSave || busy) return
    await onSave(trimmed)
    setName('')
  }

  return (
    <details className="bst-enc-presets">
      <summary>
        <span className="bst-section-title">Presets</span>
        <span className="bst-muted">
          {loading ? 'Reading presets…' : presets.length === 0 ? 'None saved' : `${presets.length} saved`}
        </span>
      </summary>

      <div className="bst-enc-presets-body">
        <div className="bst-enc-preset-save">
          <input
            type="text"
            value={name}
            placeholder="Preset name…"
            aria-label="Preset name"
            className="bst-input bst-enc-preset-input"
            disabled={busy || !canSave}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void handleSave()
            }}
          />
          <button
            type="button"
            className="bst-plain bst-btn-secondary bst-btn-sm"
            disabled={busy || !canSave || name.trim() === ''}
            onClick={() => void handleSave()}
          >
            Save preset
          </button>
          {!canSave && <span className="bst-note">Add monsters or foes to save a preset.</span>}
        </div>

        {loading ? (
          <p className="bst-note">Reading saved presets…</p>
        ) : presets.length === 0 ? (
          <p className="bst-note">No saved encounter presets for this campaign yet.</p>
        ) : (
          <ul aria-label="Saved encounter presets" className="bst-enc-preset-list">
            {presets.map(preset => (
              <li key={preset.id} className="bst-enc-preset-item">
                <span className="bst-enc-preset-meta">
                  <strong className="bst-enc-preset-name">{preset.name}</strong>
                  <span className="bst-note">{summarisePreset(preset.combatants)}</span>
                </span>
                <span className="bst-enc-preset-acts">
                  {confirmLoadId === preset.id ? (
                    <span className="bst-confirm">
                      <span className="bst-note">Replace active fight?</span>
                      <button
                        type="button"
                        className="bst-plain bst-btn-primary bst-btn-sm"
                        disabled={busy}
                        onClick={() => {
                          setConfirmLoadId(null)
                          void onLoad(preset)
                        }}
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        className="bst-plain bst-btn-ghost"
                        onClick={() => setConfirmLoadId(null)}
                      >
                        No
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="bst-plain bst-btn-secondary bst-btn-sm"
                      disabled={busy}
                      aria-label={`Load ${preset.name}`}
                      onClick={() => {
                        if (encounterStarted) setConfirmLoadId(preset.id)
                        else void onLoad(preset)
                      }}
                    >
                      Load
                    </button>
                  )}
                  <button
                    type="button"
                    className="bst-plain bst-btn-ghost bst-btn-sm"
                    disabled={busy}
                    aria-label={`Delete ${preset.name}`}
                    onClick={() => void onDelete(preset.id)}
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
