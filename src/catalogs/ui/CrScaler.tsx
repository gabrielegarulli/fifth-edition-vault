// Inline Challenge Rating scaler tray for `BestiaryDetail` (MYDND-301).
//
// Renders right under `.bst-chips` so AC, HP, abilities, saves and actions stay
// visible and update live as the GM drags the slider, with zero overflow down
// to 320px. Pointer drags preview locally and commit once on release so an
// encounter-backed rescaler does one atomic vault write instead of dropping
// ticks while busy.

import { useRef } from 'react'

import { CR_STEPS, crToString } from '../../compendium'
import { crGlyph } from '../model/bestiary'

/** Small three-bar icon matching the CR scale affordance on the CR chip. */
export function CrScaleIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="bst-cr-icon">
      <rect x="2" y="9" width="3" height="5" rx="0.75" />
      <rect x="6.5" y="6" width="3" height="8" rx="0.75" />
      <rect x="11" y="2" width="3" height="12" rx="0.75" />
    </svg>
  )
}

export function CrScalerTray({
  baseCr,
  activeCr,
  isScaled,
  busy,
  onPreview,
  onCommit,
}: {
  baseCr: number
  activeCr: number
  isScaled: boolean
  busy: boolean
  onPreview: (cr: number) => void
  onCommit: (cr: number | null) => void
}) {
  const dragging = useRef(false)
  const latest = useRef(activeCr)
  const idx = Math.max(0, CR_STEPS.indexOf(activeCr))

  const stepBy = (delta: number): void => {
    const nextIdx = Math.max(0, Math.min(CR_STEPS.length - 1, idx + delta))
    const nextCr = CR_STEPS[nextIdx]
    latest.current = nextCr
    onCommit(nextCr === baseCr ? null : nextCr)
  }

  return (
    <div role="region" aria-label="Scale challenge rating" className="bst-cr-tray">
      <div className="bst-cr-controls">
        <button
          type="button"
          className="bst-plain bst-cr-step"
          aria-label="Decrease CR"
          disabled={busy || idx <= 0}
          onClick={() => stepBy(-1)}
        >
          −
        </button>
        <input
          type="range"
          min={0}
          max={CR_STEPS.length - 1}
          step={1}
          value={idx}
          disabled={busy}
          aria-label="Challenge rating"
          aria-valuetext={`CR ${crToString(activeCr)}`}
          className="bst-cr-slider"
          onPointerDown={() => {
            dragging.current = true
          }}
          onPointerUp={() => {
            if (!dragging.current) return
            dragging.current = false
            onCommit(latest.current === baseCr ? null : latest.current)
          }}
          onPointerCancel={() => {
            if (!dragging.current) return
            dragging.current = false
            onCommit(latest.current === baseCr ? null : latest.current)
          }}
          onChange={e => {
            const nextIdx = Number(e.target.value)
            const nextCr = CR_STEPS[nextIdx]
            if (nextCr === undefined) return
            latest.current = nextCr
            if (dragging.current) {
              onPreview(nextCr)
            } else {
              onCommit(nextCr === baseCr ? null : nextCr)
            }
          }}
        />
        <button
          type="button"
          className="bst-plain bst-cr-step"
          aria-label="Increase CR"
          disabled={busy || idx >= CR_STEPS.length - 1}
          onClick={() => stepBy(1)}
        >
          +
        </button>
        <span className="bst-cr-readout" aria-live="polite">
          CR {crGlyph(activeCr)}
        </span>
      </div>
      <div className="bst-cr-meta">
        <span>0</span>
        {isScaled ? (
          <span className="bst-cr-meta-mid">
            Scaled from CR {crGlyph(baseCr)}{' '}
            <button
              type="button"
              className="bst-plain bst-scaled-reset"
              disabled={busy}
              onClick={() => {
                latest.current = baseCr
                onCommit(null)
              }}
            >
              Reset
            </button>
          </span>
        ) : (
          <span>Base CR {crGlyph(baseCr)}</span>
        )}
        <span>30</span>
      </div>
    </div>
  )
}
