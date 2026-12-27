import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { Notice } from 'obsidian'

import { useObsidian, usePopup } from '../../platform/host'
import { canAim } from '../obsidian/bridge'
import type { SyncVitalsCondition, SyncVitalsDamage } from '../obsidian/scene'
import {
  DELIVERIES,
  LOOKS,
  defaultEffect,
  describeEffect,
  effectFor,
  effectKey,
  type Delivery,
  type EffectKind,
  type SceneEffect,
} from '../model/sceneEffect'
import { clipName } from '../model/clip'
import { ClipBrowser, useClipLibrary } from './ClipBrowser'
import { ReactionProvider } from './ReactionPrompt'
import { reasonOf, reported } from '../../platform'

/**
 * A character's scene effects, for every row of its sheet (MYDND-319).
 *
 * The sheet page reads the character's ` ```vault-character ` fence and gives
 * the rows its `scene_effects` and the one write that changes them. A context,
 * not a prop, because the rows that need it are four components down in two
 * panels. With no provider, or no `save` (a character with no fence, the web
 * build), the rows play their defaults and draw no picker.
 */
export interface SceneEffects {
  assigned: Readonly<Record<string, SceneEffect>>
  /** Sets or clears one row's effect, in one write. Absent where nothing can be written. */
  save?: (key: string, effect: SceneEffect | null) => Promise<void>
  /** Syncs a condition applied on an Atlas PC token into its ` ```vault-vitals ` fence (MYDND-323). */
  applyVitalsCondition?: SyncVitalsCondition
  /** Deals a volley's hits on an Atlas PC token to its ` ```vault-vitals ` fence, in one write (MYDND-412). */
  applyVitalsDamage?: SyncVitalsDamage
  /** The character's feats by name, for the ones that ignore cover (MYDND-409). */
  feats?: readonly string[]
}

const NONE: SceneEffects = { assigned: {} }
const SceneEffectsContext = createContext<SceneEffects>(NONE)

export function SceneEffectsProvider({ value, children }: { value: SceneEffects; children: ReactNode }) {
  return (
    <SceneEffectsContext.Provider value={value}>
      <ReactionProvider>{children}</ReactionProvider>
    </SceneEffectsContext.Provider>
  )
}

export const useSceneEffects = (): SceneEffects => useContext(SceneEffectsContext)

/** What this row plays: its assignment, else its default, else nothing. */
export function useEffectFor(kind: EffectKind, name: string): SceneEffect | null {
  return effectFor(useSceneEffects().assigned, kind, name)
}

const FIELD = 'flex items-center justify-between gap-2 text-smaller text-normal'

/**
 * The "Effect" control on a spell, weapon or unarmed row (MYDND-319): which of
 * Atlas' looks it plays, how it travels, and in which colour.
 *
 * A small form rather than a menu, because a choice is three answers at once,
 * and native selects keep it working by keyboard with names a screen reader
 * says. Saved as one write; Reset goes back to the default. Hidden where Atlas
 * is not installed, since nothing would ever play it, and on a character whose
 * note has no choices fence to keep it in.
 */
export function EffectPicker({ kind, name }: { kind: EffectKind; name: string }) {
  const app = useObsidian()
  const { assigned, save } = useSceneEffects()
  const { open, toggle, close, rootRef, triggerRef } = usePopup<HTMLSpanElement>()
  const key = effectKey(kind, name)
  const own = assigned[key] ?? null
  const current = own ?? defaultEffect(kind, name)
  const [draft, setDraft] = useState<SceneEffect>(
    () => current ?? { delivery: kind === 'attack' ? 'melee' : 'beam', look: 'fire', color: LOOKS[0].color },
  )
  const [busy, setBusy] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const library = useClipLibrary()
  // Not from the name: a spell on two rows, or `Fire!` and `Fire?`, would share
  // one, and a label would then name the other row's field.
  const id = useId()
  if (!save || !canAim(app)) return null
  // A clip already chosen stays visible, and removable, with no library to browse.
  const clips = library !== null || Boolean(draft.clip)

  const write = async (effect: SceneEffect | null): Promise<void> => {
    setBusy(true)
    try {
      await save(key, effect)
      close()
    } catch (error) {
      new Notice(reported('K8ABFQ', `Could not save the effect for ${name}: ${reasonOf(error)}`, error))
    } finally {
      setBusy(false)
    }
  }

  const press = (): void => {
    if (!open) {
      setDraft(current ?? draft)
      setBrowsing(false)
    }
    toggle()
  }

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Effect for ${name}`}
        aria-expanded={open}
        title={`Effect on the Atlas map: ${describeEffect(current)}${own ? '' : current ? ' (default)' : ''}`}
        onClick={press}
      >
        {own ? '✦' : '✧'}
      </button>
      {/* Hangs `left-0`, growing rightward: the trigger sits near the row's
          left edge, so `right-0` pushed the form off the pane (MYDND-328). */}
      {open ? (
        <div
          role="group"
          aria-label={`Effect for ${name}`}
          className={`absolute top-full left-0 z-menu mt-1 flex min-w-64 flex-col gap-2 rounded-obs-m border border-background-modifier-border bg-background-primary p-2 shadow-lg ${browsing ? 'w-72' : ''}`}
        >
          <label className={FIELD} htmlFor={`${id}-delivery`}>
            How it travels
            <select
              id={`${id}-delivery`}
              className="dropdown"
              value={draft.delivery}
              onChange={e => setDraft({ ...draft, delivery: e.target.value as Delivery })}
            >
              {DELIVERIES.map(d => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD} htmlFor={`${id}-look`}>
            Look
            <select
              id={`${id}-look`}
              className="dropdown"
              value={draft.look}
              onChange={e => {
                const look = LOOKS.find(l => l.value === e.target.value) ?? LOOKS[0]
                // A new look takes its own colour; the colour field can change it after.
                // None has no colour of its own: an area's outline keeps the one it had.
                setDraft({ ...draft, look: look.value, color: look.value === 'none' ? draft.color : look.color })
              }}
            >
              {LOOKS.map(l => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD} htmlFor={`${id}-color`}>
            Colour
            <input
              id={`${id}-color`}
              type="color"
              value={draft.color}
              onChange={e => setDraft({ ...draft, color: e.target.value.toLowerCase() })}
            />
          </label>
          {clips ? (
            <div className="flex flex-col gap-2 border-t border-background-modifier-border pt-2">
              <span className={FIELD}>
                <span>
                  Clip:{' '}
                  <span className="text-muted" title={draft.clip ?? undefined}>
                    {draft.clip ? clipName(draft.clip) : 'none'}
                  </span>
                </span>
                <span className="flex gap-1">
                  {draft.clip ? (
                    <button
                      type="button"
                      aria-label={`Remove the clip from ${name}`}
                      onClick={() =>
                        // With no clip, None would draw nothing at all: back to Atlas' first look.
                        setDraft(
                          draft.look === 'none'
                            ? { delivery: draft.delivery, look: LOOKS[0].value, color: LOOKS[0].color }
                            : { delivery: draft.delivery, look: draft.look, color: draft.color },
                        )
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                  {library ? (
                    <button type="button" aria-expanded={browsing} onClick={() => setBrowsing(b => !b)}>
                      {browsing ? 'Hide clips' : 'Choose…'}
                    </button>
                  ) : null}
                </span>
              </span>
              {library && browsing ? (
                <ClipBrowser
                  library={library}
                  current={draft.clip ?? null}
                  onPick={clip => {
                    // A clip plays alone by default: Atlas' look under it is a choice (MYDND-328).
                    setDraft({ ...draft, clip, look: 'none' })
                    setBrowsing(false)
                  }}
                />
              ) : null}
            </div>
          ) : null}
          <span className="flex justify-end gap-2">
            {own ? (
              <button type="button" disabled={busy} onClick={() => void write(null)}>
                Reset
              </button>
            ) : null}
            <button type="button" className="mod-cta" disabled={busy} onClick={() => void write(draft)}>
              Save
            </button>
          </span>
        </div>
      ) : null}
    </span>
  )
}
