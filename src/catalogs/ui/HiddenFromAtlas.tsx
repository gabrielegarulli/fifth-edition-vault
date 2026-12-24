// Over the shelves: the monsters whose art Atlas VTT cannot see, and the button
// that shows it (MYDND-442).

import { useEffect, useState } from 'react'

import type { MonsterRow } from '../../compendium'
import type { ArtTarget } from '../model/tokenArt'
import { useCatalogs } from './context'

/**
 * Every monster given art before MYDND-442 names it in its properties alone,
 * and Atlas reads the `statblock` block. **A bar of its own, not a line in
 * `ShelfTokenArt`**, which is gone once every monster has art: exactly the
 * vault that needs this.
 *
 * Drawn only when there is one to fix, and asked twice, because it writes a
 * note per monster. Nothing is read without Atlas.
 */
export function HiddenFromAtlas({ shown }: { shown: readonly MonsterRow[] }) {
  const { tokenArt } = useCatalogs()
  const [hidden, setHidden] = useState<readonly ArtTarget[]>([])
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  // Counted up after a pass, so the notes are looked at again.
  const [passes, setPasses] = useState(0)

  useEffect(() => {
    if (!tokenArt?.atlasImportAvailable()) return
    let stale = false
    tokenArt
      .hiddenFromAtlas(shown.filter(m => m.image !== null))
      .then(found => {
        if (!stale) setHidden(found)
      })
      .catch((error: unknown) => console.warn('[my-dnd-vault] looking for art Atlas cannot see failed', error))
    return () => {
      stale = true
    }
  }, [tokenArt, shown, passes])

  if (!tokenArt || hidden.length === 0) return null
  const noun = hidden.length === 1 ? '1 monster' : `${hidden.length.toLocaleString('en-US')} monsters`

  const show = () => {
    setConfirming(false)
    setBusy(true)
    void tokenArt.showToAtlas(hidden).finally(() => {
      setBusy(false)
      setPasses(n => n + 1)
    })
  }

  return (
    <section aria-label="Art for Atlas VTT" className="bst-art-bar">
      <p className="bst-art-bar-text" aria-live="polite">
        {busy
          ? `Writing the art of ${noun}…`
          : confirming
            ? `Write the art of ${noun} into ${hidden.length === 1 ? 'its' : 'their'} stat block, where Atlas VTT reads it?`
            : `${noun} shown ${hidden.length === 1 ? 'has' : 'have'} art that Atlas VTT cannot see.`}
      </p>
      <div className="bst-art-bar-actions">
        {confirming ? (
          <>
            <button type="button" className="bst-plain bst-btn-secondary" onClick={show}>
              Write {noun}
            </button>
            <button type="button" className="bst-plain bst-btn-ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="bst-plain bst-btn-secondary" disabled={busy} onClick={() => setConfirming(true)}>
            {hidden.length === 1 ? 'Show it to Atlas…' : 'Show them to Atlas…'}
          </button>
        )}
      </div>
    </section>
  )
}
