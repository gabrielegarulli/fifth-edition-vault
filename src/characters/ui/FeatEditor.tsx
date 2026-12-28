import { useState } from 'react'

import { EPIC_BOON_LEVEL, isAsiFeat, unmetText, type FeatOffer } from '../../choices'
import { useFeatOffer } from '../../choices/host'
import type { FeatRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import type { Sheet, VaultCharacterJson } from '../../characterModel'
import { ReadFailed, useCatalogRows } from '../../platform/host'
import { useCharacters } from './context'
import { isSheetKeyOf, removableFeats, withFeatAdded, withFeatRemoved } from '../../characterModel'
import { featDraft, sheetScores } from '../model/featDraft'
import { FeatQuestions, useFeatQuestions } from './FeatQuestions'

/**
 * Add and remove a Vault character's feats from the Features tab (MYDND-58) —
 * the web sheet's feat controls. A D&D Beyond character's feats are D&D
 * Beyond's, so this is not offered there.
 *
 * Every change is one `saveVaultCharacter`, the builder's own save: the choices
 * are rewritten and the sheet re-baked in the same write, so a feat's effects
 * (Tough's hit points, an ability increase) land with it and leave with it.
 *
 * **It asks what the builder asks** (MYDND-274, shared via `FeatQuestions` in
 * MYDND-276): Magic Initiate's list, ability and spells, Skilled's three
 * proficiencies, through the builder's own `OriginFeatChoices`. Before, a feat
 * added here was saved with no answer and granted nothing its choices decide.
 * And a feat whose note says Repeatable can be taken again once held, as the
 * builder's background step allows.
 *
 * **It marks what the builder marks** (MYDND-402, `useFeatOffer`): a feat held
 * from anywhere, the background's included, is listed as taken and refused, and
 * one whose prerequisite is not met says so and is added all the same. A
 * Fighting Style is offered only to a character with that feature.
 */

/** A feat in the list: taken, or its prerequisite and whether it is met. */
function optionLabel(feat: FeatRow, offer: FeatOffer): string {
  if (offer.taken.has(feat.id)) return `${feat.name} (taken)`
  if (!feat.prerequisite) return feat.name
  return `${feat.name} (${feat.prerequisite}${offer.unmet(feat) ? ', not met' : ''})`
}

export function FeatEditor({ json, notePath, sheet }: { json: VaultCharacterJson; notePath: string; sheet: Sheet }) {
  const compendium = useCompendium()
  const { saveVaultCharacter } = useCharacters()
  const featRows = useCatalogRows(() => compendium.feats.list(), compendium.feats)
  const [adding, setAdding] = useState(false)
  const [pickId, setPickId] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const removable = removableFeats(json)
  const heldIds = [...new Set(removable.map(f => f.id))]
  const { offer, loading, error: offerError } = useFeatOffer(featDraft(json), sheetScores(sheet))
  // An Epic Boon is a feat of level 19 and up; anything else is offered at any
  // level, bar the ASI's own note, which models nothing.
  const pool = featRows
    .filter(f => !isAsiFeat(f) && offer.stylable(f) && (f.kind !== 'epic_boon' || offer.level >= EPIC_BOON_LEVEL))
    .sort((a, b) => a.name.localeCompare(b.name))

  const picked = featRows.find(f => f.id === pickId) ?? null
  const questions = useFeatQuestions(picked, json, sheet)
  const unmet = picked ? offer.unmet(picked) : null
  const unread = offerError ?? questions.error
  const ready = !loading && questions.complete && !!picked && !offer.taken.has(picked.id)

  function reset(): void {
    setAdding(false)
    setPickId('')
    questions.reset()
  }

  /** Whether it was saved: a refused save has said why in a notice, and answers `null`. */
  async function save(next: VaultCharacterJson): Promise<boolean> {
    setBusy(true)
    try {
      return (await saveVaultCharacter(next, notePath, json)) !== null
    } finally {
      setBusy(false)
    }
  }

  async function add(): Promise<void> {
    if (!picked) return
    const saved = await save(
      withFeatAdded(
        json,
        { id: picked.id, name: picked.name, source: picked.source },
        questions.addition(heldIds.includes(picked.id)),
      ),
    )
    // Refused, the answers stay in the form to try again.
    if (saved) reset()
  }

  /**
   * True when a feature (an Ability Score Improvement) took the feat, not the
   * sheet. Any of the sheet's own keys, not only the first: a repeatable feat's
   * second copy is `feat_<id>_2`.
   */
  const takenAtFeature = (featId: string) =>
    Object.entries((json.featureChoices as Record<string, { featId?: string } | null> | undefined) ?? {}).some(
      ([key, v]) => v?.featId === featId && !isSheetKeyOf(key, featId),
    )

  return (
    <div className="flex flex-col gap-2">
      {removable.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {removable.map((f, i) => (
            <li key={`${f.id}-${i}`} className="flex flex-wrap items-center gap-2 text-smaller">
              <span className="flex-1 text-normal">{f.name}</span>
              {confirming === (f.key ?? f.id) ? (
                <>
                  <span className="text-muted">
                    {!f.key && takenAtFeature(f.id)
                      ? 'Remove it? The Ability Score Improvement that took it will be unanswered again.'
                      : 'Remove it?'}
                  </span>
                  <button type="button" disabled={busy} onClick={() => setConfirming(null)}>
                    Keep
                  </button>
                  <button
                    type="button"
                    className="mod-warning"
                    disabled={busy}
                    onClick={() => void save(withFeatRemoved(json, f.id, f.key)).then(saved => {
                      if (saved) setConfirming(null)
                    })}
                  >
                    {busy ? 'Saving…' : `Remove ${f.name}`}
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => setConfirming(f.key ?? f.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {adding ? (
        <section
          aria-label="Add a feat"
          className="flex flex-col gap-2 rounded-obs-m border border-background-modifier-border p-3"
        >
          <label className="flex flex-col gap-1 text-smaller text-muted">
            Feat
            <select
              className="dropdown w-full"
              aria-label="Feat"
              value={pickId}
              onChange={e => {
                setPickId(e.target.value)
                questions.reset()
              }}
            >
              <option value="">{pool.length === 0 ? 'No feats exported' : '— Choose a feat'}</option>
              {pool.map(f => (
                <option key={f.id} value={f.id} disabled={offer.taken.has(f.id)}>
                  {optionLabel(f, offer)}
                </option>
              ))}
            </select>
          </label>

          {picked && unmet ? (
            <p role="status" className="m-0 text-smaller text-warning">
              {unmetText(picked.name, unmet)}. It can still be added.
            </p>
          ) : null}

          {unread ? <ReadFailed error={unread} /> : null}

          <FeatQuestions questions={questions} sheet={sheet} training={offer.training} />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={reset}
            >
              Cancel
            </button>
            <button type="button" className="mod-cta" disabled={busy || !ready} onClick={() => void add()}>
              {busy ? 'Saving…' : picked ? `Add ${picked.name}` : 'Add feat'}
            </button>
          </div>
        </section>
      ) : (
        <div>
          <button type="button" disabled={busy} onClick={() => setAdding(true)}>
            + Add feat
          </button>
        </div>
      )}
    </div>
  )
}
