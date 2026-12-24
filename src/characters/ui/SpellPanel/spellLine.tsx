import type { ReactNode } from 'react'
import { LEVEL_LABEL } from '@vault/derive/spellUtils.js'

import { SpellLink, useCompendium } from '../../../compendium/host'
import { spellResolution, type SpellRow } from '../../../compendium'
import { fmtMod, MAX_RANK, slotCounts, slotTable, spellDamageBonus, spellPushFeet, spellRiderBonus, type SpellRoll, spellRoll } from '../../../characterModel'
import type { SheetSpellcasting } from '../../../characterModel'
import { CastButton, castOptions, EffectPicker } from '../../../spellEffects/host'
import { Rollable, type RollContext } from '../../../dice/host'
import { useDetail } from '../../../platform/host'
import { abilityName, spellAttackTarget } from '../sheet/primitives'

import type { SpellPanelProps } from './types'
import { ROW } from './shared'

// One spell's line, and the cast button and dice it gets.
// One file of the sheet's spell panel (MYDND-197); index.ts says what the panel is.

/**
 * `1 reaction` → `reaction`, `1 bonus` → `bonus action`, `60 feet` → `60 ft`:
 * the row's right-hand end is read at a glance, so it says the short thing
 * (MYDND-53). The exporter writes a bonus action as `1 bonus` on 120 notes.
 */
export function shortCastingTime(t: string | null): string | null {
  if (!t) return null
  const s = t.trim()
  if (/^1 reaction\b/i.test(s)) return 'reaction'
  if (/^1 bonus\b/i.test(s)) return 'bonus action'
  return s
}

export function shortRange(r: string | null): string | null {
  return r ? r.trim().replace(/\b(\d+)\s*feet\b/i, '$1 ft').replace(/\b(\d+)\s*miles?\b/i, '$1 mi') : null
}

/** Concentration, ritual, and how it is cast — off the note's frontmatter, so free. */
function SpellMeta({ row }: { row: SpellRow | null }) {
  if (!row) return null
  const bits = [shortCastingTime(row.castingTime), shortRange(row.range)].filter(Boolean).join(' · ')
  return (
    <>
      {row.concentration ? (
        <span className="badge" title="Concentration">
          C
        </span>
      ) : null}
      {row.ritual ? (
        <span className="badge" title="Ritual">
          R
        </span>
      ) : null}
      {bits ? <span className="font-mono text-smaller text-muted">{bits}</span> : null}
    </>
  )
}

/**
 * What a target is up against: `to hit +13` as a roll, or `DEX save DC 18`
 * (MYDND-414). The play strip has both numbers, but not which of them a spell
 * uses, nor the ability its targets save with.
 *
 * Read from the note's prose (`spellResolution`), so it appears a moment after
 * the row does, and not at all for a spell with neither. Set off by a margin:
 * beside the range, "60 ft to hit" read as one phrase. `casting` is the line
 * the spell casts off, which a granted spell may have to itself.
 */
export function SpellAgainst({
  name,
  row,
  casting,
  character,
}: {
  name: string
  row: SpellRow
  casting: SheetSpellcasting
  character: RollContext
}) {
  const { detail, error } = useDetail(useCompendium().spells, row.id)
  if (error) {
    return (
      <span role="alert" className="ml-2 text-smaller text-error">
        {error}
      </span>
    )
  }
  if (!detail) return null
  const { attack, saves } = spellResolution(detail.prose)
  return (
    <>
      {attack ? (
        <span className="ml-2 flex items-center gap-1.5">
          <span className="font-mono text-smaller text-muted">to hit</span>
          <Rollable
            value={fmtMod(casting.attack)}
            label={`${name} spell attack`}
            character={character}
            rollType="attack"
            target={spellAttackTarget(casting)}
            what="attack rolls"
          />
        </span>
      ) : null}
      {saves.length > 0 ? (
        <span
          className="ml-2 font-mono text-smaller text-muted"
          title={`${saves.map(abilityName).join(' or ')} saving throw against DC ${casting.dc}`}
        >
          {saves.join('/')} save <span className="font-semibold text-normal">DC {casting.dc}</span>
        </span>
      ) : null}
    </>
  )
}

/** What a spell rolls, to roll without casting: two kinds of damage are two rolls (MYDND-441). */
export function SpellDice({ name, roll, character }: { name: string; roll: SpellRoll; character: RollContext }) {
  const { extra } = roll
  const first = (
    <Rollable
      value={roll.formula}
      label={`${name} ${roll.kind === 'heal' ? 'healing' : 'damage'}`}
      character={character}
      rollType={roll.kind === 'damage' ? 'damage' : null}
      damageType={roll.damageType}
    />
  )
  if (!extra) return first
  return (
    <span className="flex items-center gap-1">
      {first}
      <span className="font-mono text-smaller text-muted">+</span>
      <Rollable value={extra.formula} label={`${name} extra damage`} character={character} rollType="damage" damageType={extra.type} />
    </span>
  )
}

export function SpellLine({
  name,
  row,
  dim = false,
  cast,
  against,
  dice,
  concentrating = false,
  children,
}: {
  name: string
  row: SpellRow | null
  /** An unprepared spell in a book: listed, but not ready to cast. */
  dim?: boolean
  /** The row's Cast control, first on the row — the verb (MYDND-46). */
  cast?: ReactNode
  /** Its attack bonus or the save it asks for, a `SpellAgainst` (MYDND-414). */
  against?: ReactNode
  /** What it rolls at its own rank, as a roll — Fireball's 8d6 (MYDND-49). */
  dice?: ReactNode
  /** This is the spell being concentrated on now. */
  concentrating?: boolean
  children?: ReactNode
}) {
  // Cast and the name on the left; everything read about the spell on the
  // right (MYDND-53). The concentration row is washed in amber from the left.
  return (
    <div
      className={`${ROW} ${dim ? 'bg-background-secondary/50 text-muted' : ''} ${concentrating ? 'bg-linear-to-r from-obs-yellow/15 to-transparent' : ''}`}
    >
      {cast}
      <SpellLink name={name} row={row} />
      <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {concentrating ? <span className="text-smallest text-obs-yellow">concentrating</span> : null}
        <SpellMeta row={row} />
        {against}
        {dice}
        {children}
      </span>
    </div>
  )
}

/**
 * The Cast control for one row, wired to this character's slots (MYDND-46).
 * `level` is the spell's own level — the rank heading it sits under for a D&D
 * Beyond list, the pick's or the note's for a Vault one.
 */
export function castFor(
  props: SpellPanelProps,
  name: string,
  row: SpellRow | null,
  level: number,
  prepared = true,
  ritualAllowed = true,
  /**
   * The line this spell casts off when it is not the sheet's one: its own
   * class's on a multiclass caster (MYDND-401, `classCasting`), or a granted
   * spell's whose feat chose its own ability (MYDND-274, `grantCasting`).
   */
  casting: SheetSpellcasting | null = null,
): { cast: ReactNode; against: ReactNode; dice: ReactNode } {
  const { sheet } = props
  const table = slotTable(sheet)
  const max = table?.ordinary ?? Array.from({ length: MAX_RANK }, () => 0)
  const pact = slotCounts(table, props.vitals).find(c => c.pact)
  const characterLevel = sheet.level ?? 1
  const line = casting ?? sheet.spellcasting ?? null
  const spellMod = line?.mod ?? 0
  const riders = spellRiderBonus(sheet.spell_riders, row)
  const damageBonus = spellDamageBonus(sheet.spell_damage_bonuses, name, row?.id) + riders.damage
  const options = castOptions({
    name,
    level,
    concentration: !!row?.concentration,
    ritual: !!row?.ritual && ritualAllowed,
    prepared,
    max,
    used: props.vitals.spellSlotsUsed,
    pact: pact?.pact ? { slots: pact.pact, left: pact.left } : null,
    row,
    characterLevel,
    spellMod,
    damageBonus,
    extraBonus: riders.extra,
    healBonus: riders.heal,
  })
  const character = { name: sheet.name, notePath: props.notePath }
  // The roll at the spell's own rank, shown on the row whether or not a slot is
  // left: it is what the spell does, and rolling it without casting is allowed.
  const base = row ? spellRoll(
        { ...row, level },
        { rank: level, characterLevel, spellMod, damageBonus, extraBonus: riders.extra, healBonus: riders.heal(level, level > 0) },
      ) : null
  return {
    cast: (
      <>
      <CastButton
        name={name}
        options={options}
        busy={props.busy}
        onCast={props.actions.cast}
        character={character}
        range={row?.range}
        pushFeet={spellPushFeet(sheet.spell_pushes, name, row?.id)}
        attack={line ? { bonus: line.attack, characterLevel, class: line.class } : null}
        spellPath={row?.path}
        damageTypes={row?.damageTypes}
        duration={row?.duration}
        saveDc={line?.dc ?? null}
        noneLeft={`No ${LEVEL_LABEL(level)} slot or higher left`}
      />
      <EffectPicker kind="spell" name={name} />
      </>
    ),
    against: row && line ? <SpellAgainst name={name} row={row} casting={line} character={character} /> : null,
    dice: base ? <SpellDice name={name} roll={base} character={character} /> : null,
  }
}

// ---------------------------------------------------------------------------
// D&D Beyond: the sheet's list, slots, links
// ---------------------------------------------------------------------------
