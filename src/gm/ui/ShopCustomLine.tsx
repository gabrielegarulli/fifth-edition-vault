// Collapsible custom-line form for ad-hoc goods and services at the shop till (MYDND-313).

import { useId, type Dispatch, type SetStateAction } from 'react'

import { COIN_UNITS, parsePriceToCp, shelfPriceLabel, type CoinUnit } from '../model/shopShelf'

export interface CustomLineDraft {
  name: string
  unitCp: number
  quantity: number
  addToInventory: boolean
}

/** What is typed in the form, and whether its fold is open. */
export interface CustomLineForm {
  open: boolean
  name: string
  amount: string
  unit: CoinUnit
  qtyText: string
  addToInventory: boolean
}

export const EMPTY_CUSTOM_LINE: CustomLineForm = {
  open: false,
  name: '',
  amount: '',
  unit: 'gp',
  qtyText: '1',
  addToInventory: false,
}

interface ShopCustomLineProps {
  form: CustomLineForm
  onForm: Dispatch<SetStateAction<CustomLineForm>>
  disabled: boolean
  onAdd: (draft: CustomLineDraft) => void
}

/**
 * Lets the GM ring up any ad-hoc good or service (inn stay, rations, repair,
 * spellcasting, custom gear) directly into the till.
 *
 * `Add to pack` defaults off so services deduct coin and write the activity log
 * without cluttering `vault-inventory`; ticking it adds an ad-hoc item row on
 * settle before taking the coin.
 *
 * **The page holds the form**, not this component: the narrow board unmounts it
 * on Sell, and a resize between narrow and wide moves it, and either lost a
 * half-typed line (MYDND-462).
 */
export function ShopCustomLine({ form, onForm, disabled, onAdd }: ShopCustomLineProps) {
  const idPrefix = useId()
  const { name, amount, unit, qtyText, addToInventory } = form
  const change = (part: Partial<CustomLineForm>): void => onForm(prev => ({ ...prev, ...part }))

  const trimmedName = name.trim()
  const unitCp = parsePriceToCp(amount, unit)
  const parsedQty = Number(qtyText)
  const validQty = Number.isInteger(parsedQty) && parsedQty >= 1
  const canSubmit = !disabled && trimmedName.length > 0 && unitCp !== null && validQty

  // Every reason the button is disabled is said in words, not only by the
  // disabled button (WCAG 3.3.1), and announced as it changes (4.1.3).
  const problem =
    amount.trim().length > 0 && unitCp === null
      ? 'Enter a positive whole-copper price (e.g. 5 gp, 2.5 gp, 15 cp).'
      : !validQty
        ? 'Enter a whole quantity of 1 or more.'
        : unitCp !== null && trimmedName.length === 0
          ? 'Name the item or service.'
          : null
  const priceHint =
    problem ?? (unitCp !== null && parsedQty > 1 ? `Total: ${shelfPriceLabel(unitCp * parsedQty, '0 cp')}` : null)
  const hintId = `${idPrefix}-hint`

  const handleSubmit = (): void => {
    if (!canSubmit || unitCp === null) return
    onAdd({
      name: trimmedName,
      unitCp,
      quantity: parsedQty,
      addToInventory,
    })
    // The coin and Add to pack stay, for the next line.
    change({ name: '', amount: '', qtyText: '1' })
  }

  return (
    <details className="bst-sh-custom" open={form.open} onToggle={e => change({ open: e.currentTarget.open })}>
      <summary className="bst-sh-custom-sum">
        <span className="bst-sh-custom-title">Custom item or service</span>
        <span className="bst-note">ring up ad-hoc goods, lodging, repairs, or fees</span>
      </summary>
      <form
        className="bst-sh-custom-form"
        onSubmit={e => {
          e.preventDefault()
          handleSubmit()
        }}
      >
        <div className="bst-sh-custom-fields">
          <div className="bst-sh-custom-field bst-sh-custom-field--name">
            <label className="bst-sh-custom-label" htmlFor={`${idPrefix}-name`}>
              Item or service
            </label>
            <input
              id={`${idPrefix}-name`}
              aria-describedby={hintId}
              type="text"
              className="bst-input bst-sh-custom-input"
              placeholder="e.g. Inn stay, Silvered dagger…"
              value={name}
              onChange={e => change({ name: e.target.value })}
            />
          </div>
          <div className="bst-sh-custom-field bst-sh-custom-field--price">
            <label className="bst-sh-custom-label" htmlFor={`${idPrefix}-price`}>
              Price
            </label>
            <span className="bst-sh-custom-price">
              <input
                id={`${idPrefix}-price`}
                aria-describedby={hintId}
                type="text"
                inputMode="decimal"
                className="bst-input bst-sh-custom-input bst-sh-custom-num"
                placeholder="0"
                value={amount}
                onChange={e => change({ amount: e.target.value })}
              />
              <select
                aria-label="Coin unit"
                className="bst-select bst-select--compact bst-sh-custom-unit"
                value={unit}
                onChange={e => change({ unit: e.target.value as CoinUnit })}
              >
                {COIN_UNITS.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <div className="bst-sh-custom-field bst-sh-custom-field--qty">
            <label className="bst-sh-custom-label" htmlFor={`${idPrefix}-qty`}>
              Qty
            </label>
            <input
              id={`${idPrefix}-qty`}
              aria-describedby={hintId}
              type="number"
              min={1}
              step={1}
              className="bst-input bst-sh-custom-input bst-sh-custom-qty"
              value={qtyText}
              onChange={e => change({ qtyText: e.target.value })}
            />
          </div>
        </div>
        <div className="bst-sh-custom-foot">
          <label className="bst-sh-custom-check">
            <input
              type="checkbox"
              checked={addToInventory}
              onChange={e => change({ addToInventory: e.target.checked })}
            />
            <span>Add to pack</span>
          </label>
          <span className="bst-spacer" />
          <button
            type="submit"
            className="bst-plain bst-sh-btn bst-sh-btn--buy bst-sh-custom-submit"
            disabled={!canSubmit}
            aria-describedby={hintId}
          >
            Add to till
          </button>
        </div>
        {/* Always mounted, so the live region exists before its text changes. */}
        <p
          id={hintId}
          aria-live="polite"
          className={problem ? 'bst-note bst-note--warn bst-sh-custom-hint' : 'bst-note bst-sh-custom-hint'}
        >
          {priceHint}
        </p>
      </form>
    </details>
  )
}
