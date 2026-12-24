import { useState } from 'react'
import { Notice } from 'obsidian'

import type { RollContext } from '../../dice/host'
import { useRoll, useRollMode, useRollsOff } from '../../dice/host'
import type { RollTarget } from '../../dice'
import { useObsidian, MenuPanel, type MenuEntry, usePopup } from '../../platform/host'
import { aimStrike, canAim, type ReadyAim } from '../obsidian/bridge'
import { fireShots, volleySummary, type DamagePart } from '../model/attack'
import { chosenCover, featIgnoresCover, type CoverChoice } from '../model/cover'
import { strikeAttackKind } from '../model/reaction'
import { coverDetail, coverMenuEntry } from './castMenus'
import { useEffectFor, useSceneEffects } from './EffectPicker'
import { useAwaitPick } from './MapPicks'
import { makeReactionCheck, useReactionHost } from './ReactionPrompt'
import { rollTargetSave } from './rollTargetSave'
import { reported } from '../../platform'

type Swing = Parameters<ReturnType<typeof useRoll>>[6]

/**
 * A weapon or an unarmed strike, rolled at a token (MYDND-319).
 *
 * Until now a weapon's rolls were chips that knew nothing of tokens, so nothing
 * could say it hit, and Push was a button the player pressed after reading the
 * dice (MYDND-179). Strike is the cast loop for a weapon: say who, roll to hit
 * against the token's AC, draw the row's effect, roll the damage, take it off
 * the token's hit points after its defences, then push where the mastery
 * allows. The chips stay, for a roll the GM wants by hand.
 *
 * **The rolls are the chips' rolls**: the same `swing`, so Great Weapon
 * Fighting and every weapon predicate still apply, and the row's own mode
 * (unproficient armour's disadvantage) joins the sheet's. A Flame Tongue's
 * fire is its own damage part, which meets the target's defences on its own.
 *
 * It needs Atlas, as Push does, and hides where Atlas is not installed.
 */
export function StrikeButton({
  name,
  bonus,
  damage,
  critFrom = 20,
  range,
  swing,
  rollTarget,
  character,
  pushFeet = null,
  toppleDc = null,
}: {
  name: string
  /** The attack's bonus to hit. */
  bonus: number
  damage: readonly DamagePart[]
  critFrom?: number
  range?: string | null
  swing?: Swing
  rollTarget: RollTarget
  character: RollContext
  /** The Push mastery's distance, or null. */
  pushFeet?: number | null
  /** The Topple mastery's CON save DC (8 + PB + attack mod), or null (MYDND-323). */
  toppleDc?: number | null
}) {
  const app = useObsidian()
  const off = useRollsOff()
  const awaitPick = useAwaitPick()
  const roll = useRoll()
  const mode = useRollMode(rollTarget)?.mode ?? null
  const { applyVitalsCondition, applyVitalsDamage, feats = [] } = useSceneEffects()
  const { askReaction } = useReactionHost()
  const effect = useEffectFor('attack', name)
  const { open, toggle, close, rootRef, triggerRef } = usePopup<HTMLSpanElement>()
  const [aim, setAim] = useState<ReadyAim | null>(null)
  const [pushing, setPushing] = useState(pushFeet !== null)
  const [toppling, setToppling] = useState(toppleDc !== null)
  const [cover, setCover] = useState<CoverChoice>('map')
  const [firing, setFiring] = useState(false)
  if (off || !canAim(app)) return null

  const press = (): void => {
    if (open) {
      close()
      return
    }
    const next = aimStrike(app, character, effect, range, applyVitalsCondition, applyVitalsDamage)
    if (next.kind === 'ready') {
      setAim(next)
      setPushing(pushFeet !== null)
      setToppling(toppleDc !== null)
      setCover(featIgnoresCover(feats, strikeAttackKind(swing, range) === 'ranged' ? 'ranged-weapon' : null) ? 'none' : 'map')
      toggle()
    } else if (next.kind === 'no-caster') new Notice(`${character.name ?? 'This character'} has no token on this map.`)
    else if (next.kind === 'no-targets') new Notice(`Nobody else is on this map to strike with ${name}.`)
    else new Notice(`Open an Atlas map to strike at a token with ${name}.`)
  }

  const strike = (ready: ReadyAim, targetId: string): void => {
    setFiring(true)
    const modifiers = { shiftKey: mode === 'advantage', altKey: mode === 'disadvantage' }
    void fireShots({
      spell: name,
      shots: [
        {
          id: targetId,
          label: ready.targets.find(t => t.id === targetId)?.label ?? 'the target',
          ac: ready.acOf(targetId),
          cover: chosenCover(cover, ready.coverOf(targetId)),
        },
      ],
      damage,
      critFrom,
      attackKind: strikeAttackKind(swing, range),
      attack: label => roll(bonus, label, character, modifiers, 'attack', null, swing ?? null),
      rollDamage: (formula, label, type) => roll(formula, label, character, undefined, 'damage', type, swing ?? null),
      play: (id, miss) => ready.play(id, miss) ?? undefined,
      hurt: (id, strikes) => ready.hurt(id, strikes),
      push: pushing && pushFeet !== null ? id => ready.push(id, pushFeet) : undefined,
      condition:
        toppling && toppleDc !== null
          ? { conditions: ['prone'], save: { ability: 'CON', dc: toppleDc }, source: 'Topple' }
          : null,
      // A mastery's save, not a spell's: Magic Resistance does not reach it.
      saveOf: (id, ability) => ready.saveOf(id, ability, false),
      rollSave: (target, ability, dc) => rollTargetSave(roll, target, ability, dc),
      inflict: (id, conds) => ready.inflict(id, conds),
      react: makeReactionCheck({ aim: ready, attackName: name, askReaction }),
    })
      .then(volley => new Notice(volleySummary(name, volley)))
      // Said, because a silent stop partway through the rolls would read as nothing having happened.
      .catch((error: unknown) => new Notice(reported('ZZZB8Q', `${name} stopped partway: check the map, the hit points and the conditions.`, error)))
      .finally(() => setFiring(false))
  }

  const entries = (ready: ReadyAim): MenuEntry[] => [
    ...ready.targets.map<MenuEntry>(target => {
      const beyond = ready.range !== null && target.feet > ready.range
      return {
        label: target.label,
        detail: [`${Math.round(target.feet)} ft`, target.hidden ? 'hidden' : null, beyond ? 'out of range' : null, coverDetail(cover, ready.coverOf(target.id))]
          .filter(Boolean)
          .join(' · '),
        onSelect: () => strike(ready, target.id),
      }
    }),
    {
      label: 'Click a token on the map',
      onSelect: () => {
        const prompt = new Notice(`${name}: click the target on the map. Esc to stop.`, 0)
        awaitPick(
          ready.pickOnMap(
            id => {
              prompt.hide()
              strike(ready, id)
            },
            () => prompt.hide(),
          ),
        )
      },
    },
    ...(pushFeet !== null
      ? [
          {
            label: `Push ${pushFeet} ft on a hit`,
            detail: pushing ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setPushing(p => !p),
          },
        ]
      : []),
    ...(toppleDc !== null
      ? [
          {
            label: `Topple (DC ${toppleDc} CON → Prone)`,
            detail: toppling ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setToppling(t => !t),
          },
        ]
      : []),
    coverMenuEntry(cover, setCover),
  ]

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        disabled={firing}
        title={`Roll ${name} at a token on the Atlas map`}
        aria-label={`Strike with ${name}`}
        aria-expanded={open}
        onClick={press}
      >
        Strike
      </button>
      {open && aim ? <MenuPanel label={`Strike with ${name} at`} items={entries(aim)} close={close} /> : null}
    </span>
  )
}
