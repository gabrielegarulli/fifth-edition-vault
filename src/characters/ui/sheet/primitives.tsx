// Shared layout breakpoints, formatting helpers, and structural primitives
// (`Block`, `SheetHeader`, `Avatar`, `StatGrid`, `ProfMark`, `RollHint`) for
// the character sheet.

import type { ReactNode } from 'react'

import { fmtMod } from '../../../characterModel'
import type { Sheet, WildShapeForm } from '../../../characterModel'
import type { RollContext } from '../../../dice/host'
import { useRollPlace, Rollable, type RollPlace } from '../../../dice/host'
import type { RollTarget } from '../../../dice'
import { MovementSpeedCell } from '../../../spellEffects/host'

/**
 * Where the six ability cards stop fitting in one row, and where the skill list
 * gains a second and third column.
 *
 * **Measured from the sheet, not from the window.** Tailwind's `sm:`/`md:` are
 * media queries against the *screen*, which is wide while this pane is 380px.
 * The pane is the viewport here, so the branch is made in React off a
 * `ResizeObserver`. Six cards need more room since the save moved into each
 * card, and the 16px floor sets how small a card can get.
 *
 * Since MYDND-53 a card is wide rather than tall — name and score beside a
 * mod/save pair — and its narrowest is about 165px: "STR" over the score, then
 * the dot, "save" and a two-digit chip, at the 16px floor. Six of those, their
 * gaps and the panel's padding make the one-row width; three make the other.
 */
export const ABILITIES_ONE_ROW = 1060
export const ABILITIES_THREE_COLUMNS = 560
/** Two ~165px cards and their gap; narrower (an Atlas card in a note, ~320px) stacks them. */
export const ABILITIES_TWO_COLUMNS = 350
export const SKILLS_TWO_COLUMNS = 420
export const SKILLS_THREE_COLUMNS = 760

/**
 * The narrowest a stat-grid cell gets before the grid falls back to rows of
 * three: "INITIATIVE", the longest label word that cannot wrap, at the 16px
 * floor, plus the cell's padding. Longer labels — "SPELL DC (CHA)" — wrap at
 * their spaces instead.
 */
export const STAT_CELL_MIN = 120

/** A small caps label over or beside a value. */
export const LABEL = 'text-smallest font-semibold uppercase tracking-wide text-faint'

/** Every attack roll is one target for the roll-mode markers (MYDND-45). */
export const ATTACK: RollTarget = { kind: 'attack' }

/** A spell attack, and whose spell: what `spell_attack_advantage` reaches (MYDND-438). */
export const spellAttackTarget = (casting: { class?: string } | null | undefined): RollTarget => ({
  kind: 'attack',
  spell: { class: casting?.class || null },
})

const ABILITY_NAMES: Record<string, string> = {
  STR: 'Strength',
  DEX: 'Dexterity',
  CON: 'Constitution',
  INT: 'Intelligence',
  WIS: 'Wisdom',
  CHA: 'Charisma',
}

export function abilityName(code: string): string {
  return ABILITY_NAMES[code.toUpperCase()] ?? code
}

export function rollContextOf(sheet: Sheet): RollContext {
  return { name: sheet.name, notePath: sheet.notePath }
}

/** A section: a bold heading, an optional hint on the right, and its body. */
export function Block({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <h2 className="m-0 text-smaller font-bold text-normal">{title}</h2>
        {hint ? <span className="ml-auto text-smallest text-faint">{hint}</span> : null}
      </div>
      {children}
    </section>
  )
}

/** The fence's portrait, name and class line. The pane draws its own in the strip. */
export function SheetHeader({ sheet }: { sheet: Sheet }) {
  const bits = [sheet.race, sheet.classes, sheet.background].filter(Boolean).join(' · ')
  return (
    <div className="flex items-center gap-3">
      <Avatar sheet={sheet} size="h-12 w-12" />
      <div className="min-w-0">
        <div className="truncate text-ui-larger font-bold text-normal">{sheet.name || 'Unnamed'}</div>
        {bits ? <div className="truncate text-smaller text-muted">{bits}</div> : null}
      </div>
    </div>
  )
}

/** The portrait, or the initials when there is none — the strip always has a face. */
export function Avatar({ sheet, size }: { sheet: Sheet; size: string }) {
  if (sheet.avatar) {
    return (
      <img
        src={sheet.avatar}
        alt=""
        className={`${size} shrink-0 rounded-full border border-background-modifier-border object-cover`}
      />
    )
  }
  const initials = (sheet.name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '')
    .join('')
  return (
    <span
      aria-hidden="true"
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-obs-base-30 font-bold text-normal`}
    >
      {initials}
    </span>
  )
}

/** One cell of the stat grid: a label over a value, which may be a roll. */
function StatCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 bg-background-secondary px-2.5 py-2">
      <span className={LABEL}>{label}</span>
      <span className="font-mono text-ui-medium font-semibold tabular-nums text-normal">{children}</span>
    </div>
  )
}

/**
 * The six numbers read every turn. Initiative and spell attack roll; AC, speed,
 * the proficiency bonus and the save DC are only read, and look it — no frame,
 * no fill, no colour.
 *
 * `showHitPoints` is the fence's: the pane has `HpPanel` in its strip, and two
 * hit-point readouts where one is static is the one somebody would click.
 */
export function StatGrid({
  sheet,
  width,
  showHitPoints = false,
  form = null,
}: {
  sheet: Sheet
  width: number
  showHitPoints?: boolean
  /**
   * A Wild Shape form in play (MYDND-51): its AC and walking speed stand in for
   * the character's, as the web sheet's `applyWildShape` has it, and the cells
   * say so.
   */
  form?: WildShapeForm | null
}) {
  const character = rollContextOf(sheet)
  const hp = sheet.hp
  const hpText = showHitPoints && hp ? `${hp.current ?? '—'} / ${hp.max ?? '—'}` : null
  const ac = form?.ac ?? sheet.ac
  const speed = form?.walkSpeed ?? sheet.speed

  const cells: ReactNode[] = []
  if (typeof ac === 'number')
    cells.push(
      <StatCell key="ac" label={form?.ac != null ? `AC (${form.name})` : 'AC'}>
        {ac}
      </StatCell>,
    )
  if (hpText) {
    cells.push(
      <StatCell key="hp" label="Hit Points">
        {hp?.temp ? `${hpText} +${hp.temp}` : hpText}
      </StatCell>,
    )
  }
  if (typeof sheet.initiative === 'number') {
    cells.push(
      <StatCell key="init" label="Initiative">
        {/* Initiative is a Dexterity check (2024), so what changes one changes it. */}
        <Rollable
          value={fmtMod(sheet.initiative)}
          label="Initiative"
          character={character}
          rollType="initiative"
          target={{ kind: 'check', ability: 'DEX', initiative: true }}
          what="initiative"
        />
      </StatCell>,
    )
  }
  if (typeof speed === 'number' || Object.keys(sheet.speeds ?? {}).length > 0)
    cells.push(
      <StatCell key="speed" label={form?.walkSpeed != null ? `Speed (${form.name})` : 'Speed'}>
        <MovementSpeedCell walk={speed} speeds={sheet.speeds} />
      </StatCell>,
    )
  if (typeof sheet.proficiency_bonus === 'number') {
    cells.push(
      <StatCell key="prof" label="Prof.">
        {fmtMod(sheet.proficiency_bonus)}
      </StatCell>,
    )
  }
  if (sheet.spellcasting) {
    // The DC is a number the *target* rolls against, so it is not rollable.
    cells.push(
      <StatCell key="dc" label={`Spell DC (${sheet.spellcasting.ability})`}>
        {sheet.spellcasting.dc}
      </StatCell>,
    )
    cells.push(
      <StatCell key="atk" label="Spell atk">
        <Rollable
          value={fmtMod(sheet.spellcasting.attack)}
          label="Spell attack"
          character={character}
          rollType="attack"
          target={spellAttackTarget(sheet.spellcasting)}
          what="attack rolls"
        />
      </StatCell>,
    )
  }
  if (cells.length === 0) return null

  // A hairline grid: the gap shows the border colour through, so the cells
  // read as one block rather than six framed tiles.
  //
  // One row whenever the cells fit (MYDND-53), as many columns as there are
  // cells — four without spellcasting, seven in the fence. A fixed six left
  // border-coloured holes in the first and wrapped the seventh.
  const columns =
    width >= cells.length * STAT_CELL_MIN
      ? 'grid-flow-col auto-cols-fr'
      : width > 0 && width < 3 * STAT_CELL_MIN
        ? 'grid-cols-2'
        : 'grid-cols-3'
  return (
    <div
      className={`grid ${columns} gap-px overflow-hidden rounded-obs-m border border-background-modifier-border bg-background-modifier-border`}
    >
      {cells}
    </div>
  )
}

export type Proficiency = 'none' | 'proficient' | 'expertise'

/**
 * Proficiency as a shape, not a colour: hollow, filled, or a filled diamond for
 * expertise. Sized to sit beside 16px text — the old ○ ● ◆ glyphs were the
 * smallest, faintest thing on the sheet, which is why a scan could not find
 * Arcana +14 among the +1s.
 */
export function ProfMark({ kind, title }: { kind: Proficiency; title?: string }) {
  const label = title ?? (kind === 'expertise' ? 'Expertise' : kind === 'proficient' ? 'Proficient' : 'Not proficient')
  if (kind === 'expertise') {
    return (
      <span role="img" aria-label={label} title={label} className="inline-block h-2 w-2 shrink-0 rotate-45 bg-normal" />
    )
  }
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={
        kind === 'proficient'
          ? 'inline-block h-2 w-2 shrink-0 rounded-full border border-normal bg-normal'
          : 'inline-block h-2 w-2 shrink-0 rounded-full border border-faint'
      }
    />
  )
}

/** Where rolls go, and what the modifier keys do — or that there is nowhere yet. */
export function RollHint({ notePath }: { notePath?: string }) {
  const place = useRollPlace(notePath)
  return <p className={place === 'none' ? 'text-smallest text-warning' : 'text-smallest text-faint'}>{ROLL_HINTS[place]}</p>
}

const ROLL_HINTS: Record<RollPlace, string> = {
  scene: 'Click a number to roll it in the open Atlas scene. Shift = advantage, Alt = disadvantage.',
  table: 'Click a number to roll it at the GM’s table. Shift = advantage, Alt = disadvantage.',
  elsewhere: 'Click a number to roll it here. While the GM is live, your rolls land on their table. Shift = advantage, Alt = disadvantage.',
  none: 'No Atlas VTT scene open — rolls have nowhere to go yet.',
}
