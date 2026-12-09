// The character sheet's action sections (`ActionList`, weapon attack rows,
// feature dice, mastery cues) and read-only `SpellList`.

import { useMemo, type ReactNode } from 'react'

import { fmtMod } from '../../../characterModel'
import type { AttackSwing, Sheet, SheetAttack, SheetFeatureDie } from '../../../characterModel'
import type { RollContext } from '../../../dice/host'
import { DamageValue, Rollable } from '../../../dice/host'
import type { RollTarget } from '../../../dice'
import { EffectPicker, PushButton, StrikeButton } from '../../../spellEffects/host'
import { toppleDc } from '../../../spellEffects'
import { SpellLink, useSpellIndex } from '../../../compendium/host'
import { ATTACK, Block, LABEL, rollContextOf } from './primitives'

/** The action-economy groups, in the order a turn spends them. */
const KINDS = ['Action', 'Bonus action', 'Reaction', 'Other'] as const
type Kind = (typeof KINDS)[number]

/** Each group's section heading (MYDND-53). */
const KIND_TITLE: Record<Kind, string> = {
  Action: 'Actions',
  'Bonus action': 'Bonus actions',
  Reaction: 'Reactions',
  Other: 'Other',
}

/**
 * Which group a row belongs in. A weapon from the inventory with no activation
 * is an attack, and an attack is an Action; a feature with none is something
 * that rides on another roll — Sneak Attack — and goes under Other.
 */
export function kindOf(activation: string | null | undefined, fromItem: boolean): Kind {
  const a = (activation ?? '').trim().toLowerCase()
  if (a === 'action' || a === '1 action') return 'Action'
  if (a.startsWith('bonus')) return 'Bonus action'
  if (a.startsWith('reaction')) return 'Reaction'
  if (!a && fromItem) return 'Action'
  return 'Other'
}

const ROW =
  'flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-background-modifier-border px-2.5 py-1.5 last:border-b-0'

/** An action row's extra cells — `MYDND-47` hangs a resource's Use button here. */
export type ActionExtra = (row: {
  name: string
  kind: Kind
  formula: string | null
  rollType?: string
  damageType?: string | null
  /** The weapon behind an attack row, for a `weapon`-predicated intervention. */
  swing?: AttackSwing | null
}) => ReactNode

/**
 * Attacks and feature dice, grouped by what they cost: Action, Bonus action,
 * Reaction. What distinguishes a Soulknife's two Psychic Blades entries is the
 * action each costs, and the group heading now says it for every row at once.
 *
 * **Each group is its own section** (MYDND-53): a `Block` heading and a card,
 * not a sub-label inside one "Actions" card. So this renders the sections
 * itself, and a caller places it where a `Block` would go rather than inside
 * one. A group with nothing in it is not drawn — except Actions when there are
 * no attacks, which says so.
 */
export function ActionList({
  sheet,
  showHitDice = false,
  extra,
}: {
  sheet: Sheet
  /** The fence lists hit dice here; the pane has them under Resources. */
  showHitDice?: boolean
  extra?: ActionExtra
}) {
  const attacks = Array.isArray(sheet.attacks) ? sheet.attacks : []
  const featureDice = Array.isArray(sheet.feature_dice) ? sheet.feature_dice : []
  const hitDice = showHitDice && Array.isArray(sheet.hit_dice) ? sheet.hit_dice : []
  const character = rollContextOf(sheet)

  const groups = new Map<Kind, ReactNode[]>(KINDS.map(k => [k, []]))
  attacks.forEach((a, i) => {
    const kind = kindOf(a.activation, a.source === 'item')
    groups
      .get(kind)
      ?.push(
        <AttackRow
          key={`a-${a.name}-${i}`}
          attack={a}
          critRange={sheet.crit_range}
          toppleDc={a.mastery === 'topple' ? toppleDc(sheet.abilities, sheet.proficiency_bonus, a.swing?.ability) : null}
          character={character}
          extra={extra?.({ name: a.name, kind, formula: a.damage, rollType: 'damage', damageType: a.damageType, swing: a.swing ?? null })}
        />,
      )
  })
  featureDice.forEach((f, i) => {
    const kind = kindOf(f.activation, false)
    groups
      .get(kind)
      ?.push(
        <FeatureDieRow
          key={`f-${f.name}-${i}`}
          die={f}
          character={character}
          extra={extra?.({ name: f.name, kind, formula: f.formula })}
        />,
      )
  })
  hitDice.forEach(hd => {
    groups.get('Other')?.push(
      <div key={`h-${hd.label}`} className={ROW}>
        <span className="flex-1 text-normal">Hit Dice ({hd.label})</span>
        <Rollable value={hd.formula} label={`${hd.label} hit dice`} character={character} />
      </div>,
    )
  })

  return (
    <>
      {KINDS.map(kind => {
        const rows = groups.get(kind) ?? []
        const noAttacks = kind === 'Action' && attacks.length === 0
        if (rows.length === 0 && !noAttacks) return null
        return (
          <Block key={kind} title={KIND_TITLE[kind]}>
            {/* Not "no weapons" — a character can attack with a feature and own nothing. */}
            {noAttacks ? <div className="text-smaller text-faint">No attacks found.</div> : null}
            {rows.length > 0 ? <div className="panel-container bg-background-secondary">{rows}</div> : null}
          </Block>
        )
      })}
    </>
  )
}

function AttackRow({
  attack: a,
  critRange,
  toppleDc: attackToppleDc = null,
  character,
  extra,
}: {
  attack: SheetAttack
  /** The sheet's `crit_range`, when a feature lowers it below 20 (MYDND-279). */
  critRange?: number
  /** Topple mastery CON save DC when this character has mastered a Topple weapon (MYDND-323). */
  toppleDc?: number | null
  character: RollContext
  extra?: ReactNode
}) {
  // The line's own disadvantage (unproficient armour) joins the sheet's mode.
  const target = useMemo<RollTarget>(
    () => (a.disadvantage?.length ? { kind: 'attack', disadvantage: a.disadvantage } : ATTACK),
    [a.disadvantage],
  )
  const traits = [...critTraits(critRange), ...attackTraits(a)]
  const cue = a.mastery ? MASTERY_CUE[a.mastery] : undefined
  return (
    <div className={ROW}>
      <span className={`min-w-0 flex-1 ${a.equipped ? 'font-medium text-normal' : 'text-muted'}`}>
        {a.name}
        {a.range ? <span className="text-smallest text-muted"> · {a.range}</span> : null}
        {traits.length > 0 || a.ammo ? (
          // What the weapon is (MYDND-278): its properties, and how much it has
          // to shoot. `toAttacks` always worked these out; nothing drew them.
          <span className="block text-smallest font-normal text-muted">
            {[...traits, ...(a.ammo ? [`${a.ammo.quantity} ${a.ammo.name}`] : [])].join(' · ')}
          </span>
        ) : null}
        {a.mastery ? (
          <span className="block text-smallest font-normal text-muted">
            <span className="font-semibold">{titleCase(a.mastery)}</span>
            {cue ? <>: {cue}</> : null}
          </span>
        ) : null}
      </span>
      {typeof a.attack === 'number' ? (
        <span className="flex items-center gap-1">
          <span className={LABEL}>hit</span>
          <Rollable
            value={fmtMod(a.attack)}
            label={`${a.name} attack`}
            character={character}
            rollType="attack"
            swing={a.swing ?? null}
            target={target}
            what="attack rolls"
          />
        </span>
      ) : null}
      {a.damage ? (
        <span className="flex items-center gap-1">
          <span className={LABEL}>dmg</span>
          <DamageValue damage={a.damage} damageType={a.damageType} label={a.name} character={character} swing={a.swing ?? null} />
        </span>
      ) : null}
      {(a.extraDamage ?? []).map((x, i) => (
        // A Flame Tongue's 2d6 fire is its own roll (MYDND-278): it was a word
        // in `properties` that nothing drew.
        <span key={`x-${i}`} className="flex items-center gap-1">
          <span className={LABEL}>+</span>
          <DamageValue damage={x.formula} damageType={x.type} label={`${a.name} extra`} character={character} swing={a.swing ?? null} />
        </span>
      ))}
      {typeof a.attack === 'number' && a.damage ? (
        // At a token on the Atlas map (MYDND-319): the chips' rolls, judged
        // against its AC, taken off its hit points. The chips stay for a roll by hand.
        <StrikeButton
          name={a.name}
          bonus={a.attack}
          damage={[
            { formula: a.damage, type: a.damageType ?? null },
            ...(a.extraDamage ?? []).map(x => ({ formula: x.formula, type: x.type ?? null })),
          ]}
          critFrom={critRange}
          range={a.range}
          swing={a.swing ?? null}
          rollTarget={target}
          character={character}
          pushFeet={a.push ?? null}
          toppleDc={attackToppleDc}
        />
      ) : null}
      {a.push ? <PushButton weapon={a.name} feet={a.push} character={character} /> : null}
      {typeof a.attack === 'number' ? <EffectPicker kind="attack" name={a.name} /> : null}
      {extra}
    </div>
  )
}

/**
 * A line's properties as the row draws them: the weapon's own and "Not
 * proficient". Extra damage has its chips and disadvantage its arrow, so the
 * strings `toAttacks` keeps for Atlas are left out here.
 */
export function attackTraits(a: Pick<SheetAttack, 'properties'>): string[] {
  return (Array.isArray(a.properties) ? a.properties : []).filter(
    p => typeof p === 'string' && !p.startsWith('+') && !p.startsWith('Disadvantage:'),
  )
}

/**
 * Champion's Improved Critical as the row reads it (MYDND-279): "Crit 19–20".
 * Nothing for 20, which every character has, or for a value that is no face.
 */
export function critTraits(critRange: number | undefined): string[] {
  return typeof critRange === 'number' && Number.isInteger(critRange) && critRange >= 2 && critRange < 20
    ? [`Crit ${critRange}–20`]
    : []
}

const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * What each mastery lets the wielder do, as a cue beside the weapon
 * (MYDND-278). The sheet cannot see a hit, so these are reminders; Push alone
 * has a button, because it moves a token.
 */
export const MASTERY_CUE: Record<string, string> = {
  cleave: 'on a hit, attack a second creature within 5 ft, without your ability modifier to damage (once per turn)',
  graze: 'on a miss, deal damage equal to your ability modifier',
  nick: 'the Light extra attack is part of the Attack action',
  push: 'on a hit, push a Large or smaller target up to 10 ft away',
  sap: 'on a hit, the target has Disadvantage on its next attack roll before your next turn',
  slow: 'on a hit that deals damage, the target’s Speed drops by 10 ft until your next turn',
  topple: 'on a hit, the target makes a Constitution save (DC 8 + ability modifier + PB) or falls Prone',
  vex: 'on a hit that deals damage, you have Advantage on your next attack against it before your next turn ends',
}

function FeatureDieRow({
  die: f,
  character,
  extra,
}: {
  die: SheetFeatureDie
  character: RollContext
  extra?: ReactNode
}) {
  return (
    <div className={ROW}>
      <span className="min-w-0 flex-1 text-normal">{f.name}</span>
      <Rollable value={f.formula} label={f.name} character={character} />
      {extra}
    </div>
  )
}

/**
 * The spells as the fence lists them, each name a link to its note (MYDND-36).
 * Read-only — this is what a note's own `charsheet` block draws; the pane's
 * Spells tab is `SpellPanel`.
 */
export function SpellList({ sheet }: { sheet: Sheet }) {
  const index = useSpellIndex()
  const groups = Array.isArray(sheet.spells) ? sheet.spells : []
  if (groups.length === 0) return null

  return (
    <Block title="Spells Known">
      {groups.map(g => (
        <div key={g.level} className="flex gap-2 py-0.5">
          <span className="w-24 shrink-0 font-medium text-muted">
            {g.level === 0 ? 'Cantrips' : `Level ${g.level}`}
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap gap-x-2 gap-y-1 text-normal">
            {(g.spells || []).map((name, i) => (
              <SpellLink key={`${name}-${i}`} name={name} row={index?.find(name) ?? null} />
            ))}
          </span>
        </div>
      ))}
    </Block>
  )
}
