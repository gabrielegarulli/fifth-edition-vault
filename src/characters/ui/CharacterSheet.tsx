// The character sheet's body: `CharacterSheet`, `AbilityCards`, `SkillList`,
// and `PassiveLine`, plus named re-exports of the primitives and action sections
// (`./sheet/*`).

import type { ReactNode } from 'react'

import { fmtMod } from '../../characterModel'
import type { Sheet } from '../../characterModel'
import { NoRolls, Rollable } from '../../dice/host'
import { useElementWidth } from '../../platform/host'
import {
  ABILITIES_ONE_ROW,
  ABILITIES_THREE_COLUMNS,
  ABILITIES_TWO_COLUMNS,
  Block,
  LABEL,
  ProfMark,
  RollHint,
  SKILLS_THREE_COLUMNS,
  SKILLS_TWO_COLUMNS,
  SheetHeader,
  StatGrid,
  abilityName,
  rollContextOf,
  type Proficiency,
} from './sheet/primitives'
import { ActionList, SpellList } from './sheet/actions'

/**
 * The character sheet's sections, and the sheet a note's `charsheet` fence draws.
 *
 * Ported from `obsidian-vault-characters`' section 6 (MYDND-7), which drew the
 * same eight sections as plain DOM. The arithmetic was already done — **the
 * fence is the sheet**, and this reads it and nothing else, so hand-editing a
 * number in a note still works and still survives until the next re-sync.
 *
 * ## Two compositions, one set of sections (MYDND-44)
 *
 * The pane's sheet page arranges these sections into a pinned strip and tabs,
 * around the writes (`HpPanel`, `SpellPanel`, the inventory). A note's own
 * fence has none of that — no vitals, no tabs, nothing to scroll inside — so
 * `CharacterSheet` below stacks the same sections flat. Splitting the
 * *sections* rather than the page is what keeps the two from drifting apart.
 *
 * ## One look per kind of thing
 *
 * Every number a player rolls is a `Rollable` — the sheet's only accent. A
 * value you just read (AC, a DC, the proficiency bonus) is plain text with no
 * frame, because a framed tile reads as a control. Two decisions carried over
 * unchanged because they are decisions, not styling:
 *
 * - **A spell save DC is not rollable.** It is a number the *target* rolls
 *   against.
 * - **"No attacks found", not "no weapons".** A character can attack with a
 *   class feature and own nothing, which is true of both characters this was
 *   built against.
 */

export {
  ABILITIES_ONE_ROW,
  ABILITIES_THREE_COLUMNS,
  ABILITIES_TWO_COLUMNS,
  spellAttackTarget,
  Avatar,
  Block,
  LABEL,
  ProfMark,
  RollHint,
  SKILLS_THREE_COLUMNS,
  SKILLS_TWO_COLUMNS,
  STAT_CELL_MIN,
  SheetHeader,
  StatGrid,
  abilityName,
  rollContextOf,
  type Proficiency,
} from './sheet/primitives'
export {
  ActionList,
  SpellList,
  attackTraits,
  critTraits,
  kindOf,
  type ActionExtra,
} from './sheet/actions'

/**
 * The fence: every section, stacked. Review draws the same stack (MYDND-155)
 * for a character not saved yet, so with `rolls` off, and hands it the Features
 * tab's list as `children`.
 */
export function CharacterSheet({
  sheet,
  rolls = true,
  children,
}: {
  sheet: Sheet
  rolls?: boolean
  children?: ReactNode
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>()

  const sections = (
    <div ref={ref} className="flex flex-col gap-4">
      <SheetHeader sheet={sheet} />
      <StatGrid sheet={sheet} width={width} showHitPoints />
      <AbilityCards sheet={sheet} width={width} />
      <Block title="Skills">
        <SkillList sheet={sheet} width={width} />
      </Block>
      <PassiveLine sheet={sheet} />
      <ActionList sheet={sheet} showHitDice />
      <SpellList sheet={sheet} />
      {children}
      {rolls ? <RollHint /> : null}
    </div>
  )
  return rolls ? sections : <NoRolls>{sections}</NoRolls>
}

/**
 * The six abilities, each with its save inside it — the web sheet's layout.
 * The name and score sit on the left; on the right the modifier rolls the
 * check and the save under it rolls the save (MYDND-53). That frees a whole
 * section, and proficiency is a filled dot and bold text instead of an accent
 * border.
 */
export function AbilityCards({ sheet, width }: { sheet: Sheet; width: number }) {
  if (!Array.isArray(sheet.abilities) || sheet.abilities.length === 0) return null
  const character = rollContextOf(sheet)
  const saves = new Map((Array.isArray(sheet.saves) ? sheet.saves : []).map(s => [s.label, s]))
  // `width === 0` is the first render, before the observer has measured. Two
  // columns is the safe guess: correct in a narrow pane, merely tall for one
  // frame in a wide one.
  const columns =
    width >= ABILITIES_ONE_ROW
      ? 'grid-cols-6'
      : width >= ABILITIES_THREE_COLUMNS
        ? 'grid-cols-3'
        : width > 0 && width < ABILITIES_TWO_COLUMNS
          ? 'grid-cols-1'
          : 'grid-cols-2'

  return (
    <div className={`grid gap-1.5 ${columns}`}>
      {sheet.abilities.map(a => {
        const save = saves.get(a.label)
        return (
          <div
            key={a.label}
            className="flex items-center justify-between gap-2 rounded-obs-m border border-background-modifier-border bg-background-secondary px-2 py-2"
          >
            <div className="flex flex-col items-start gap-0.5">
              <span className={LABEL}>{a.label}</span>
              <span className="font-mono text-ui-medium font-semibold tabular-nums text-normal">{a.score}</span>
            </div>
            {/* Three columns — the proficiency dot, the word, the chip — so the
                two chips line up whether or not the save has a dot. */}
            <div className="grid grid-cols-[auto_auto_auto] items-center gap-x-1 gap-y-1">
              <span />
              <span className="justify-self-end text-smallest text-muted">mod</span>
              <Rollable
                value={fmtMod(a.mod)}
                label={`${a.label} check`}
                character={character}
                rollType="check"
                target={{ kind: 'check', ability: a.label }}
                what={`${abilityName(a.label)} checks`}
              />
              {save ? (
                <>
                  <span className="flex" title={save.proficient ? 'Proficient in this save' : 'Saving throw'}>
                    <ProfMark kind={save.proficient ? 'proficient' : 'none'} />
                  </span>
                  <span
                    className={`justify-self-end text-smallest ${save.proficient ? 'font-semibold text-normal' : 'text-muted'}`}
                  >
                    save
                  </span>
                  <Rollable
                    value={fmtMod(save.total)}
                    label={`${save.label} save`}
                    character={character}
                    rollType="save"
                    target={{ kind: 'save', ability: save.label }}
                    what={`${abilityName(save.label)} saves`}
                  />
                </>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const SKILL_RANK: Record<Proficiency, number> = { expertise: 0, proficient: 1, none: 2 }

/**
 * Skills, the proficient ones first and in bold, the rest dimmed — so the
 * numbers a character is built around are the ones the eye lands on.
 */
export function SkillList({ sheet, width }: { sheet: Sheet; width: number }) {
  if (!Array.isArray(sheet.skills) || sheet.skills.length === 0) return null
  const character = rollContextOf(sheet)
  const columns =
    width >= SKILLS_THREE_COLUMNS ? 'grid-cols-3' : width >= SKILLS_TWO_COLUMNS ? 'grid-cols-2' : 'grid-cols-1'
  const kindOf = (s: { proficient: boolean; expertise: boolean }): Proficiency =>
    s.expertise ? 'expertise' : s.proficient ? 'proficient' : 'none'
  const ordered = [...sheet.skills].sort(
    (a, b) => SKILL_RANK[kindOf(a)] - SKILL_RANK[kindOf(b)] || a.name.localeCompare(b.name),
  )

  return (
    <div className={`grid gap-x-4 ${columns}`}>
      {ordered.map(s => {
        const kind = kindOf(s)
        return (
          <div key={s.name} className="flex items-center gap-2 border-b border-background-modifier-border py-1">
            <ProfMark kind={kind} />
            {/* Just the skill name — the ability is implied by context on a sheet. */}
            <span className={`min-w-0 flex-1 truncate ${kind === 'none' ? 'text-faint' : 'font-semibold text-normal'}`}>
              {s.name}
            </span>
            {/* A skill check is an ability check, so it inherits the ability's mode. */}
            <Rollable
              value={fmtMod(s.total)}
              label={s.name}
              character={character}
              rollType="check"
              target={{ kind: 'check', ability: (s.ability ?? '').toUpperCase(), skill: s.name, proficient: kind !== 'none' }}
              what={`${s.name} checks`}
            />
          </div>
        )
      })}
    </div>
  )
}

/** Passive scores: read by the GM, never rolled, so one quiet line. */
export function PassiveLine({ sheet }: { sheet: Sheet }) {
  const p = sheet.passives
  if (!p) return null
  const items = (
    [
      ['Perception', p.perception],
      ['Insight', p.insight],
      ['Investigation', p.investigation],
    ] as [string, number | undefined][]
  ).filter((c): c is [string, number] => typeof c[1] === 'number')
  if (items.length === 0) return null

  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className={LABEL}>Passive</span>
      {items.map(([label, value]) => (
        <span key={label} className="flex items-baseline gap-1 text-muted">
          <span>{label}</span>
          <span className="font-mono font-semibold tabular-nums text-normal">{value}</span>
        </span>
      ))}
    </div>
  )
}
