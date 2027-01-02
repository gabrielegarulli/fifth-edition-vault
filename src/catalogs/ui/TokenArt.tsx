// A monster's token art, and the handover to Atlas VTT (MYDND-290): the row in
// the open monster's footer, and the bar over the shelves for every monster
// shown without art. Both draw nothing without the slot (the web build).

import { useId, useRef, useState } from 'react'

import type { MonsterRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { focusFirstButton, useFocusReturn } from '../../platform/host'
import type { TypeArtReport } from '../model/tokenArt'
import { useCatalogs } from './context'

/** Where the picker looks: the bestiary, the homebrew folder, and Atlas's own library (ADR 0013: named folders only). */
function useArtFolders(): string[] {
  const compendium = useCompendium()
  return [compendium.ruleFolder('bestiary'), compendium.homebrewFolder(), 'atlas-vtt'].filter(f => f !== '')
}

/** Atlas VTT's *Create tokens* dialog, named for what it opens: the bulk path. */
const ATLAS_DIALOG = 'Open Atlas’s token import…'

/**
 * The open monster's art: pick an image, or, when it has none, its type's
 * default token. Then Atlas: "Import to Atlas" gives it art if it has none and
 * makes its linked token in one click (MYDND-300), or, where that command is
 * missing, Atlas's dialog. A note with art does not offer the type token, so a
 * curated token is replaced only by a choice. The same goes for a token already
 * in Atlas whose art is older: updating it is asked first (MYDND-513).
 */
export function MonsterTokenArt({ monster }: { monster: MonsterRow }) {
  const { tokenArt } = useCatalogs()
  const folders = useArtFolders()
  const [busy, setBusy] = useState(false)
  const question = useId()
  const [asking, setAsking] = useState(false)
  const [importing, setImporting] = useState(false)
  const importButton = useRef<HTMLButtonElement>(null)
  // The button is disabled, then replaced by the question: focus comes back to it after both.
  useFocusReturn(asking || importing, importButton)
  if (!tokenArt) return null

  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work().finally(() => setBusy(false))
  }
  // One click when Atlas can make this note's token itself (MYDND-300); its
  // dialog otherwise, which wants the note to have art already.
  const oneClick = tokenArt.atlasOneClickAvailable(monster)
  const atlas = !oneClick && monster.image !== null && tokenArt.atlasImportAvailable()
  const withAtlas = (work: () => Promise<unknown>) => {
    setImporting(true)
    run(() => work().finally(() => setImporting(false)))
  }
  const importToAtlas = () =>
    tokenArt.importToAtlas(monster).then(outcome => {
      if (outcome === 'behind') setAsking(true)
    })

  if (asking) {
    return (
      <div role="group" aria-label="Token art" className="bst-foot-row bst-foot-row--wrap">
        <p id={question} className="bst-art-bar-text">
          {monster.name} already has a token in Atlas VTT, and its art here is newer. Update the token’s image? It changes wherever that image is used: on
          maps, in encounters and in notes.
        </p>
        <div ref={focusFirstButton} role="group" aria-labelledby={question} className="bst-art-bar-actions">
          <button type="button" className="bst-plain bst-btn-ghost" onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button
            type="button"
            className="bst-plain bst-btn-secondary"
            onClick={() => {
              setAsking(false)
              withAtlas(() => tokenArt.updateAtlasToken(monster))
            }}
          >
            Update the token
          </button>
        </div>
      </div>
    )
  }

  return (
    <div role="group" aria-label="Token art" className="bst-foot-row bst-foot-row--wrap">
      <button type="button" className="bst-plain bst-btn-secondary" disabled={busy} onClick={() => run(() => tokenArt.pickArt(monster, folders))}>
        {monster.image ? 'Change token art…' : 'Choose token art…'}
      </button>
      {!monster.image && (
        <button
          type="button"
          className="bst-plain bst-btn-secondary"
          disabled={busy}
          onClick={() => run(() => tokenArt.typeArt([monster], { replace: false }))}
        >
          Use the type token
        </button>
      )}
      {oneClick && (
        <button ref={importButton} type="button" className="bst-plain bst-btn-secondary" disabled={busy} onClick={() => withAtlas(importToAtlas)}>
          Import to Atlas
        </button>
      )}
      {atlas && (
        <button type="button" className="bst-plain bst-btn-secondary" onClick={() => tokenArt.openAtlasImport()}>
          {ATLAS_DIALOG}
        </button>
      )}
    </div>
  )
}

/**
 * Over the shelves: how many of the monsters shown have no art, a button that
 * gives each its type's token, asked twice because it writes one note per
 * monster, and, after a pass, Atlas's import. It follows the filters, so a GM
 * can give art to one book or one tier at a time.
 */
export function ShelfTokenArt({ shown }: { shown: readonly MonsterRow[] }) {
  const { tokenArt } = useCatalogs()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<TypeArtReport | null>(null)
  if (!tokenArt) return null

  const artless = shown.filter(m => m.image === null)
  if (artless.length === 0 && report === null) return null
  const atlas = tokenArt.atlasImportAvailable()
  const noun = (n: number) => (n === 1 ? '1 monster' : `${n.toLocaleString('en-US')} monsters`)

  const give = () => {
    setConfirming(false)
    setBusy(true)
    void tokenArt
      .typeArt(artless, { replace: false })
      .then(setReport)
      .finally(() => setBusy(false))
  }

  return (
    <section aria-label="Token art" className="bst-art-bar">
      <p className="bst-art-bar-text" aria-live="polite">
        {busy
          ? `Drawing type tokens for ${noun(artless.length)}…`
          : confirming
            ? `Write a type token into images/ beside each of ${noun(artless.length)}, and set its image:?`
            : report && artless.length === 0
              ? `${report.written === 1 ? '1 monster has' : `${report.written.toLocaleString('en-US')} monsters have`} type tokens now.${atlas ? ' Atlas VTT can make their tokens.' : ''}`
              : `${noun(artless.length)} shown ${artless.length === 1 ? 'has' : 'have'} no token art.`}
      </p>
      <div className="bst-art-bar-actions">
        {confirming ? (
          <>
            <button type="button" className="bst-plain bst-btn-secondary" onClick={give}>
              Write {noun(artless.length)}
            </button>
            <button type="button" className="bst-plain bst-btn-ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          artless.length > 0 && (
            <button type="button" className="bst-plain bst-btn-secondary" disabled={busy} onClick={() => setConfirming(true)}>
              Give them type tokens…
            </button>
          )
        )}
        {atlas && !confirming && (
          <button type="button" className="bst-plain bst-btn-ghost" disabled={busy} onClick={() => tokenArt.openAtlasImport()}>
            {ATLAS_DIALOG}
          </button>
        )}
      </div>
    </section>
  )
}
