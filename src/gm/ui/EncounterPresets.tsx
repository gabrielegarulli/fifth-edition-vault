import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

import { ReadFailed } from '../../platform/host'
import { presetLineup, type EncounterPreset } from '../store/encounterPresets'

/** The question open on a row, if any: one at a time, so there is one Yes. */
interface Asking {
  id: string
  what: 'load' | 'delete'
}

/** Marks the button that asks a question, so the focus can find it again. */
const asksKey = (q: Asking): string => `${q.what}:${q.id}`

/** An Enter still held down from the last button must not press this one too. */
const ignoreHeldKey = (e: KeyboardEvent): void => {
  if (e.repeat) e.preventDefault()
}

/**
 * Saved encounter presets fold on `/gm/encounter` (MYDND-309).
 *
 * Lets the GM prep a fight, save its non-PC lineup under a name, and load it
 * back into the active tracker in one click (with a confirmation step when an
 * active fight has already started).
 *
 * `asked` is a preset the page was opened for, by the vault search (MYDND-425):
 * the fold opens and its Load button takes focus, once per visit. **Nothing is
 * loaded**: that replaces the foes and rolls their initiative.
 *
 * Delete always asks, since nothing brings a preset back (MYDND-462). A
 * question takes the place of the button that asked it, so the focus goes to
 * its No, and afterwards back to that button, or to the fold once the preset
 * is gone.
 */
export function EncounterPresets({
  presets,
  loading,
  error,
  busy,
  canSave,
  encounterStarted,
  asked = null,
  onSave,
  onLoad,
  onDelete,
}: {
  presets: readonly EncounterPreset[]
  loading: boolean
  error: string | null
  busy: boolean
  canSave: boolean
  encounterStarted: boolean
  /** The preset to show, and the visit that asked: the same one asked for again is a new visit. */
  asked?: { id: string; visit: string } | null
  /** Whether it was saved; the name is only cleared when it was. */
  onSave: (name: string) => Promise<boolean>
  onLoad: (preset: EncounterPreset) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [asking, setAsking] = useState<Asking | null>(null)

  const foldRef = useRef<HTMLDetailsElement | null>(null)
  const askedLoadRef = useRef<HTMLButtonElement | null>(null)
  const answered = useRef<string | null>(null)
  const returnTo = useRef<Asking | null>(null)
  const askedId = asked?.id ?? null
  const visit = asked?.visit ?? null
  useEffect(() => {
    // Once the presets are read, and not again when an edit re-reads them:
    // that would take the focus from whatever the GM is doing.
    if (visit === null || loading || answered.current === visit) return
    answered.current = visit
    if (foldRef.current) foldRef.current.open = true
    askedLoadRef.current?.focus()
  }, [visit, loading])

  // The buttons are disabled while a note is written, so this waits for that.
  useEffect(() => {
    const from = returnTo.current
    if (from === null || asking !== null || busy) return
    returnTo.current = null
    const fold = foldRef.current
    // Only a focus that was dropped: the GM may have moved on during the write.
    if (!fold || fold.ownerDocument.activeElement !== fold.ownerDocument.body) return
    const asked = [...fold.querySelectorAll<HTMLElement>('[data-asks]')].find(b => b.dataset.asks === asksKey(from))
    ;(asked ?? fold.querySelector('summary'))?.focus()
  }, [asking, busy])

  const answer = (question: Asking, act?: () => Promise<void>): void => {
    returnTo.current = question
    setAsking(null)
    if (act) void act()
  }

  const handleSave = async () => {
    const trimmed = name.trim()
    if (!trimmed || !canSave || busy) return
    if (await onSave(trimmed)) setName('')
  }

  return (
    <details ref={foldRef} className="bst-enc-presets">
      <summary>
        <span className="bst-section-title">Presets</span>
        <span className="bst-muted">
          {error ? 'Could not be read' : loading ? 'Reading presets…' : presets.length === 0 ? 'None saved' : `${presets.length} saved`}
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

        {error ? (
          <ReadFailed error={error} canvas />
        ) : loading ? (
          <p className="bst-note">Reading saved presets…</p>
        ) : presets.length === 0 ? (
          <p className="bst-note">No saved encounter presets for this campaign yet.</p>
        ) : (
          <ul aria-label="Saved encounter presets" className="bst-enc-preset-list">
            {presets.map(preset => (
              <li key={preset.id} className="bst-enc-preset-item">
                <span className="bst-enc-preset-meta">
                  <strong className="bst-enc-preset-name">{preset.name}</strong>
                  <span className="bst-note">{presetLineup(preset.combatants).join(', ')}</span>
                </span>
                <span className="bst-enc-preset-acts">
                  {asking?.id === preset.id && asking.what === 'load' ? (
                    <Question
                      text="Replace active fight?"
                      busy={busy}
                      onYes={() => answer(asking, () => onLoad(preset))}
                      onNo={() => answer(asking)}
                    />
                  ) : (
                    <button
                      ref={preset.id === askedId ? askedLoadRef : undefined}
                      type="button"
                      className="bst-plain bst-btn-secondary bst-btn-sm"
                      disabled={busy}
                      // The Enter that opened this page from the search may still
                      // be held down: its repeats must not press Load.
                      onKeyDown={ignoreHeldKey}
                      data-asks={asksKey({ id: preset.id, what: 'load' })}
                      aria-label={`Load ${preset.name}`}
                      onClick={() => {
                        if (encounterStarted) setAsking({ id: preset.id, what: 'load' })
                        else void onLoad(preset)
                      }}
                    >
                      Load
                    </button>
                  )}
                  {asking?.id === preset.id && asking.what === 'delete' ? (
                    <Question
                      text="Delete this preset?"
                      busy={busy}
                      onYes={() => answer(asking, () => onDelete(preset.id))}
                      onNo={() => answer(asking)}
                    />
                  ) : (
                    <button
                      type="button"
                      className="bst-plain bst-btn-ghost bst-btn-sm"
                      disabled={busy}
                      onKeyDown={ignoreHeldKey}
                      data-asks={asksKey({ id: preset.id, what: 'delete' })}
                      aria-label={`Delete ${preset.name}`}
                      onClick={() => setAsking({ id: preset.id, what: 'delete' })}
                    >
                      Delete
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}

/** A yes-or-no question in a row, with the focus on No. */
function Question({ text, busy, onYes, onNo }: { text: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <span role="group" aria-label={text} className="bst-confirm">
      <span className="bst-note">{text}</span>
      <button type="button" className="bst-plain bst-btn-primary bst-btn-sm" disabled={busy} onClick={onYes}>
        Yes
      </button>
      <button type="button" autoFocus className="bst-plain bst-btn-ghost" onKeyDown={ignoreHeldKey} onClick={onNo}>
        No
      </button>
    </span>
  )
}
