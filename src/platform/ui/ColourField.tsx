// A colour picked for the look (MYDND-357): a palette, a hex, and the gate's verdict.
import { useId, useState } from 'react'

import { checkColour, normaliseHex, type ThemeBase } from '../model/look'

/**
 * Colours that read at 3:1 on every theme's page, dark and light: each is a
 * hue at the lightness the gate allows everywhere, so a pick from here never
 * comes back refused, whatever theme is chosen later.
 */
export const PALETTE: readonly string[] = [
  '#d24b3f',
  '#cf511b',
  '#ac6a2a',
  '#927517',
  '#688136',
  '#388851',
  '#288674',
  '#3480a5',
  '#3876dc',
  '#5876c3',
  '#8362e7',
  '#c34e8f',
  '#797981',
]

/**
 * A colour setting: the palette as buttons, a hex field, and a way back to the
 * built-in colour. **A colour the gate refuses is not saved**: the field keeps
 * what was typed and says why, so the page never draws an unreadable colour,
 * not even for a moment. `glyph`: a white glyph is drawn on it.
 */
export function ColourField({
  label,
  value,
  fallback,
  onChange,
  theme,
  glyph = false,
  resetLabel = 'Built-in',
}: {
  label: string
  /** The colour set now, or `null` for the built-in one. */
  value: string | null
  /** The built-in colour, shown when nothing is set. `null` where it follows the theme. */
  fallback: string | null
  onChange: (next: string | null) => void
  theme: ThemeBase
  glyph?: boolean
  resetLabel?: string
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const shown = value ?? fallback

  const offer = (raw: string) => {
    const hex = normaliseHex(raw)
    const verdict = checkColour(hex ?? raw, theme, { glyph })
    if (!verdict.ok) {
      setRefusal(verdict.reason)
      return
    }
    setRefusal(null)
    setDraft(null)
    onChange(hex)
  }

  return (
    <fieldset className="lk-colour" aria-describedby={refusal ? `${id}-why` : undefined}>
      <legend className="lk-colour__label">
        {label}
        {shown ? <span aria-hidden="true" className="lk-colour__current" style={{ background: shown }} /> : null}
        <span className="lk-colour__value">{value ?? (fallback ? `${resetLabel.toLowerCase()} ${fallback}` : resetLabel.toLowerCase())}</span>
      </legend>
      <div className="lk-colour__swatches">
        {PALETTE.map(hex => (
          <button
            key={hex}
            type="button"
            className="bst-plain lk-swatch"
            aria-label={hex}
            aria-pressed={value === hex}
            style={{ background: hex }}
            onClick={() => offer(hex)}
          />
        ))}
      </div>
      <div className="lk-colour__row">
        <label className="lk-colour__hex" htmlFor={`${id}-hex`}>
          Hex<span className="sr-only"> for {label}</span>
        </label>
        <input
          id={`${id}-hex`}
          className="bst-input lk-colour__input"
          spellCheck={false}
          value={draft ?? value ?? ''}
          placeholder={fallback ?? '#rrggbb'}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => draft !== null && draft.trim() && offer(draft)}
          onKeyDown={e => {
            if (e.key === 'Enter' && draft !== null && draft.trim()) {
              e.preventDefault()
              offer(draft)
            }
          }}
        />
        <button
          type="button"
          className="bst-plain bst-btn-secondary bst-btn-sm lk-colour__reset"
          disabled={value === null}
          onClick={() => {
            setDraft(null)
            setRefusal(null)
            onChange(null)
          }}
        >
          {resetLabel}
        </button>
      </div>
      {refusal ? (
        <p id={`${id}-why`} role="alert" className="bst-st-problem lk-colour__why">
          Not used: {refusal}
        </p>
      ) : null}
    </fieldset>
  )
}
