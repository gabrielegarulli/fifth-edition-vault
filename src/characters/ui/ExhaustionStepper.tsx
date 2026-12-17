import { MAX_EXHAUSTION } from '../../characterModel'
import { Icon } from '../../platform/host'

const CHIP = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5'
const STEP = 'inline-flex min-h-6 min-w-6 items-center justify-center h-auto border-none bg-transparent p-0 shadow-none text-muted'

/** What a level does, for the chip's title: the 2024 rules, in one line. */
export function exhaustionSummary(level: number): string {
  if (level <= 0) return 'No Exhaustion.'
  if (level >= MAX_EXHAUSTION) return `Exhaustion ${level}: the character dies.`
  return `Exhaustion ${level}: −${2 * level} to every d20 roll, −${5 * level} ft speed. A long rest removes one level.`
}

/**
 * Exhaustion as a −/+ stepper (MYDND-310), on the sheet's state row and on each
 * `/gm/party` row.
 *
 * **A level, not a condition chip.** The 2024 rules' Exhaustion is a number from
 * 0 to 6 — −2 per level to every d20 Test, −5 ft speed per level, death at 6 —
 * so it has its own control and leaves the "Add a condition" menu. The value is
 * text inside a labelled group, the two buttons name what they do, and each is
 * at least 24px; colour is never the only signal, since the number says it.
 */
export function ExhaustionStepper({
  level,
  onChange,
  disabled = false,
  who,
  canvas = false,
}: {
  level: number
  onChange: (level: number) => void
  disabled?: boolean
  /** Whose level it is, for a page that shows several (`/gm/party`). */
  who?: string
  /**
   * Drawn in a `.bst` canvas's own palette (`/gm/party`) rather than Obsidian's:
   * the party page's chips are `bst-pchip`, and a theme colour there would be
   * measured against the wrong background.
   */
  canvas?: boolean
}) {
  const name = who ? `${who}'s Exhaustion` : 'Exhaustion'
  const tone = level > 0 ? 'border-obs-yellow/40 bg-obs-yellow/15 text-obs-yellow' : 'border-background-modifier-border text-muted'
  const step = canvas ? 'bst-plain bst-pstep' : STEP
  return (
    <span
      role="group"
      aria-label={name}
      title={exhaustionSummary(level)}
      className={canvas ? `bst-pchip bst-pchip--stepper${level > 0 ? ' bst-pchip--down' : ''}` : `${CHIP} ${tone}`}
    >
      <span>Exhaustion</span>
      <button
        type="button"
        className={step}
        aria-label={`Lower ${name}`}
        title="Remove one level"
        disabled={disabled || level <= 0}
        onClick={() => onChange(level - 1)}
      >
        <Icon name="minus" />
      </button>
      <span
        className={canvas ? 'bst-pstep-value' : 'min-w-4 text-center font-mono font-semibold tabular-nums text-normal'}
        aria-live="polite"
      >
        {level}
        {/* Said, not coloured: level 6 is death, and the number alone does not say so. */}
        {level >= MAX_EXHAUSTION ? ' · dead' : null}
      </span>
      <button
        type="button"
        className={step}
        aria-label={`Raise ${name}`}
        title="Add one level"
        disabled={disabled || level >= MAX_EXHAUSTION}
        onClick={() => onChange(level + 1)}
      >
        <Icon name="plus" />
      </button>
    </span>
  )
}
