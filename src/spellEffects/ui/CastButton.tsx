// The Cast button: a spell's options at each slot level, aimed at an Atlas
// token or area.

import { useEffect, useRef, useState } from 'react'
import { Notice } from 'obsidian'

import { rollParts, rollText, type CastCost } from '../../characterModel'
import type { RollContext } from '../../dice/host'
import { useRoll, useRollMode } from '../../dice/host'
import { useObsidian, MenuButton, type MenuEntry, usePopup } from '../../platform/host'
import { attackCount } from '../model/attack'
import { spellAnimation, type SpellAnimation } from '../model/animation'
import { areaEffectFor, defaultAreaLook, followsCaster, isPersistentDuration, type AreaLook } from '../model/area'
import type { SpellConditionSpec } from '../model/condition'
import { featIgnoresCover, spellIgnoresCover } from '../model/cover'
import { spellPull } from '../model/push'
import { strikeCount } from '../model/spellStrike'
import { targetsAt } from '../model/targets'
import { laterLine, placesNothing } from '../model/areaTiming'
import { aimArea, readSpellCastInfo, type AreaPlacementResult } from '../obsidian/areaBridge'
import { aimSpell, playAura, type ReadyAim } from '../obsidian/bridge'
import { aimCounterspell } from '../obsidian/counterspell'
import { canDrawFx } from '../obsidian/pixiFx'
import { effectKey, type SceneEffect } from '../model/sceneEffect'
import { hasOpenMap } from '../obsidian/scene'
import { executeAimedCast } from './aimedCast'
import { executeAreaCast, placementPrompt, type AreaAiming } from './areaCast'
import { AreaMenuPanel, TargetMenuPanel } from './castMenus'
import { isAimed, mayStop, refusalOf, wantedPicks, type Aiming, type CastOption } from './castOptions'
import { costWhenCountered, resolveCounterspell } from './counterspell'
import { useEffectFor, useSceneEffects } from './EffectPicker'
import { useAwaitPick } from './MapPicks'
import { useReactionHost } from './ReactionPrompt'
import { useSpellAnimations } from './SpellAnimations'
import { reported } from '../../platform'

export { castOptions, type CastOption } from './castOptions'

/**
 * The verb a spell row was missing (MYDND-46).
 *
 * Before this, casting meant finding the slot pips in the rank's heading —
 * which had no label, hover or cursor saying they could be clicked — and
 * remembering separately that the spell needed concentration. Now the row
 * says Cast, and one click pays for it and starts concentrating.
 *
 * ## One click casts at the lowest rank that has a slot
 *
 * That is the cast a player means nine times in ten. The ▾ beside it opens the
 * other choices — every higher rank with a slot left, and a ritual cast where
 * the spell allows one — so upcasting is a deliberate second click, never a
 * menu in the way of the common case. A spell with no choice to make has no ▾.
 *
 * Any levelled spell may be cast with a higher slot, whether or not it gains
 * anything, so every rank with a slot is offered rather than guessing which
 * spells "upcast".
 *
 * ## It rolls what the rank rolls (MYDND-49)
 *
 * Each option carries the dice for its rank — Fireball's `9d6` at 4th — read
 * from the spell note's derived keys, and shown in the ▾ menu beside the slots
 * left. The cast pays first and rolls second, so a cast that could not be paid
 * for rolls nothing. A heal adds the spellcasting modifier where the spell says
 * so. A spell with no dice (Haste, or a note exported before the keys existed)
 * casts without a roll.
 *
 * ## It can ask who at, before anything is paid (MYDND-172)
 *
 * With an Atlas map open, the caster's token on it and a bolt for the spell
 * (`boltOf`), Cast asks who it is aimed at, then pays, draws the bolt from one
 * token to the other as one of Atlas' own effects (MYDND-211), and rolls.
 * Backing out of the question spends nothing. A spell that rolls to hit asks once per attack, and each one rolls
 * against its target's AC, with damage on a hit (`spellEffects/model/attack.ts`). Whenever
 * any of that is missing, Cast is the one click it
 * always was. See `spellEffects/obsidian/bridge.ts`.
 *
 * ## A hit can push (MYDND-179)
 *
 * With Repelling Blast on the spell, each judged hit pushes its target straight
 * away, last of all, after the damage. The rule says "can", so the list has a
 * switch for it, on until pressed: it stands for the whole cast, because asking
 * after every beam would stop the dice four times at 17th level. It happens as
 * the bolt strikes, not as it is thrown (`BOLT_SHOWN_MS`).
 *
 * ## Any spell with an effect, and a pull (MYDND-319)
 *
 * What it draws is the character's choice for this row (`EffectPicker`), or
 * the bolt `boltOf` gives the nine, so any spell a player gives an effect asks
 * who at. Thorn Whip pulls on a hit, as Repelling Blast pushes; Lightning Lure
 * pulls on the failed save its cast rolls (MYDND-413), so it has no switch.
 *
 * ## A smite adds to a hit already rolled (MYDND-417)
 *
 * It asks who was hit and takes its dice off that token, with no attack of its
 * own. No roll here knows whether that hit was critical, so the list has a
 * switch for it, off until pressed.
 *
 * ## Several targets, each with its own save (MYDND-419)
 *
 * Where the note has more than one target at this rank (Chain Lightning's bolts,
 * Hold Person upcast), it asks for one after another. A token is asked for once,
 * and one standing too far from the others is refused; the player may stop with
 * fewer. It is still one cast: one slot, one roll of damage, a save each.
 *
 * ## It can be countered (MYDND-409)
 *
 * With an opponent that has Counterspell within 60 feet on the map, every cast
 * stops at `unlessCountered` first: the GM is asked, and the slot is spent only
 * once nobody counters it or the character's save holds.
 */

export function CastButton({
  name,
  options,
  busy,
  onCast,
  noneLeft,
  character,
  range,
  attack,
  pushFeet = null,
  spellPath = null,
  damageTypes = null,
  duration = null,
  saveDc = null,
}: {
  name: string
  options: readonly CastOption[]
  busy: boolean
  onCast: (cost: CastCost) => void
  /** Why there is nothing to cast with — the disabled button's tooltip. */
  noneLeft?: string
  /** Whose roll it is, for the log and the effects. */
  character?: RollContext | null
  /** The spell's range as its note writes it, to mark a target beyond it. */
  range?: string | null
  /** The caster's spell attack, without which a spell cannot roll to hit; `class` is whose spell it is, if a class's. */
  attack?: { bonus: number; characterLevel: number; class?: string } | null
  /** How far a hit pushes (Repelling Blast), or null for a spell that does not. */
  pushFeet?: number | null
  /** The spell note's vault path, read on demand for area & save spells (MYDND-322). */
  spellPath?: string | null
  /** The spell's damage types, for the default Atlas area look when unassigned. */
  damageTypes?: readonly string[] | null
  /** The spell's duration, so persistent areas default to staying on the map. */
  duration?: string | null
  /** The caster's spell save DC, for area saving throws (MYDND-322). */
  saveDc?: number | null
}) {
  const roll = useRoll()
  const app = useObsidian()
  const { open, toggle, close, rootRef, triggerRef } = usePopup<HTMLSpanElement>()
  const [aiming, setAiming] = useState<Aiming | null>(null)
  const [areaAiming, setAreaAiming] = useState<AreaAiming | null>(null)
  // Attacks are rolled one after another; a second cast must not start among them.
  const [firing, setFiring] = useState(false)
  const attackMode = useRollMode({ kind: 'attack', spell: { class: attack?.class ?? null } })?.mode ?? null
  const { assigned, applyVitalsCondition, applyVitalsDamage, feats = [] } = useSceneEffects()
  const { askReaction, askCounterspell } = useReactionHost()
  const conMode = useRollMode({ kind: 'save', ability: 'CON' })?.mode ?? null
  const effect = useEffectFor('spell', name)
  const animates = useSpellAnimations()
  const awaitPick = useAwaitPick()
  const pull = spellPull(name)

  // Answering from the list pays, and paying disables this button in the very
  // commit that closes the list, so `usePopup` cannot hand focus back: a disabled
  // button refuses it, and focus falls to <body>. It is handed back here instead,
  // once the write is done.
  const focusOwed = useRef(false)
  useEffect(() => {
    const el = triggerRef.current
    if (busy || firing || !focusOwed.current || !el) return
    focusOwed.current = false
    const { activeElement, body } = el.ownerDocument
    if (!activeElement || activeElement === body) el.focus()
  }, [busy, firing, triggerRef])

  /**
   * Casts, unless somebody on the map counters it first. Nothing is paid until
   * `go`, which runs at once where nobody near could. `undo` takes back what a
   * cast that never happened has already put on the map.
   */
  const unlessCountered = (option: CastOption, go: () => void, undo?: () => void): void => {
    const aim = askCounterspell ? aimCounterspell(app, character) : null
    if (!aim || !askCounterspell) {
      go()
      return
    }
    setFiring(true)
    void resolveCounterspell({ aim, spell: name, cost: option.cost, character, ask: askCounterspell, roll, mode: conMode })
      // A scene that will not answer must not stop the cast.
      .catch(() => 'none' as const)
      .then(outcome => {
        setFiring(false)
        if (outcome === 'none') {
          go()
          return
        }
        undo?.()
        const owed = outcome === 'countered' ? costWhenCountered(option.cost) : null
        if (owed) onCast(owed)
      })
  }

  const commit = (option: CastOption, play?: () => Promise<void> | void | null): void =>
    unlessCountered(option, () => payAndPlay(option, play))

  const payAndPlay = (option: CastOption, play?: () => Promise<void> | void | null): void => {
    onCast(option.cost)
    const played = play?.()
    const finish = (): void => {
      if (option.roll) {
        const { kind } = option.roll
        const what = kind === 'heal' ? 'healing' : 'damage'
        // One after another, as the dice land on the map: two kinds of damage are two rolls (MYDND-441).
        void rollParts(option.roll).reduce<Promise<unknown>>(
          (before, part, i) =>
            // A heal is not damage: a damage-scoped effect must not reach it.
            before.then(() => roll(part.formula, `${name} ${i === 0 ? what : 'extra damage'}`, character, undefined, kind === 'damage' ? 'damage' : null, part.type)),
          Promise.resolve(),
        )
      } else {
        // Said, because a cast that rolls nothing and needs no concentration
        // changes nothing else on screen but a pip.
        new Notice(`${name}: ${option.label.toLowerCase()}${option.cost.slot ? ' — slot spent' : ''}`)
      }
    }
    // Wait for the spell effect to finish before launching Atlas dice so 3D
    // dice throws never contend with the animation (matching `executeAreaCast`).
    if (played) void Promise.resolve(played).catch(() => undefined).then(finish)
    else finish()
  }

  const castSingleTarget = (option: CastOption, conditionSpec: SpellConditionSpec | null = null, drawn: SceneEffect | null = effect, note: string | null = null): void => {
    const aim = aimSpell(app, character, drawn, range, {
      allowNoEffect: conditionSpec !== null,
      syncVitals: applyVitalsCondition,
      syncDamage: applyVitalsDamage,
    })
    if (aim.kind === 'ready') {
      const attacks = attack ? (attackCount(name, option.rank, attack.characterLevel) ?? (conditionSpec?.attack ? strikeCount(conditionSpec.attack, option.rank, attack.characterLevel) : null)) : null
      const saving = attacks === null && conditionSpec?.targets ? targetsAt(conditionSpec.targets, option.rank, aim.targets.length) : 1
      setAreaAiming(null)
      setAiming({
        option,
        aim,
        attacks,
        several: saving > 1 ? saving : null,
        picks: [],
        pushing: pushFeet !== null || conditionSpec?.push !== undefined,
        critical: false,
        pulling: pull?.on === 'hit',
        condition: conditionSpec,
        applyingCondition: conditionSpec !== null,
        chosenCondition: conditionSpec?.choices?.[0] ?? null,
        cover: (note !== null && spellIgnoresCover(note)) || featIgnoresCover(feats, attacks !== null ? 'spell' : null) ? 'none' : 'map',
      })
      if (!open) toggle()
      return
    }
    // Said, because the map staying still would otherwise read as a fault.
    if (aim.kind === 'no-caster') new Notice(`${character?.name ?? 'This character'} has no token on this map, so nothing plays there.`)
    if (aim.kind === 'no-targets') new Notice(`Nobody else is on this map for ${name} to hit.`)
    commit(option)
  }

  /**
   * The spell's animation spec at this rank, read from its note, or null where
   * the open map cannot draw it, the spell neither harms nor heals, or the
   * host turns animations off (`SpellAnimations`).
   */
  const procedural = (option: CastOption, note: string | null): SpellAnimation | null => {
    if (!animates || !note || !canDrawFx(app)) return null
    return spellAnimation({
      name,
      note,
      range,
      damageTypes,
      healDice: option.roll?.kind === 'heal' ? option.roll.formula : null,
      ...(option.rank > 0 ? { rank: option.rank } : {}),
      ...(attack ? { characterLevel: attack.characterLevel } : {}),
    })
  }

  // The note is read before the menu opens: a second press meanwhile must not open it twice.
  const readingArea = useRef(false)

  const cast = (option: CastOption): void => {
    if (spellPath && hasOpenMap(app)) {
      if (readingArea.current) return
      readingArea.current = true
      void readSpellCastInfo(app, spellPath, name, range).then(({ area, condition, note }) => {
        readingArea.current = false
        // The spell's own animation (MYDND-339) wins over the row's Atlas look,
        // which stays as the fallback (a hidden caster, no stage). Only a clip
        // the player chose for the row wins over it.
        const animation = assigned[effectKey('spell', name)]?.clip ? null : procedural(option, note)
        if (!area) {
          // A spell cast on yourself that attacks still asks who at (Produce Flame's row in the table).
          if (animation?.shape === 'self' && !condition && attackCount(name, option.rank, 1) === null) {
            commit(option, () => playAura(app, character, animation))
            return
          }
          const fallback: SceneEffect = effect ?? { delivery: 'beam', ...defaultAreaLook([animation?.type ?? 'force']) }
          castSingleTarget(option, condition, animation ? { ...fallback, fx: { type: animation.type, types: animation.types } } : effect, note)
          return
        }
        // A glyph waits (MYDND-418), and a breath is another action's (MYDND-440): there is no area to place yet.
        const { later } = area
        if (later && placesNothing(later)) {
          unlessCountered(option, () => {
            onCast(option.cost)
            new Notice(`${name}: nothing lands yet. ${laterLine(later, saveDc, option.roll?.kind === 'damage' ? rollText(option.roll) : null)}`)
          })
          return
        }
        const look: AreaLook = areaEffectFor(assigned, name, damageTypes)
        const areaAim = aimArea(
          app,
          character,
          area,
          animation ? { ...look, fx: { type: animation.type, types: animation.types } } : look,
          range,
          applyVitalsCondition,
          applyVitalsDamage,
          followsCaster(area, duration),
        )
        if (areaAim.kind === 'ready') {
          setAiming(null)
          setAreaAiming({
            option,
            area,
            aim: areaAim,
            keep: isPersistentDuration(duration),
            pushing: area.pushFeet !== null,
            applyingCondition: area.conditions.length > 0,
            chosenCondition: area.conditionChoices?.[0] ?? null,
            includeCaster: false,
            cover: note !== null && spellIgnoresCover(note) ? 'none' : 'map',
          })
          if (!open) toggle()
          return
        }
        if (areaAim.kind === 'no-caster') {
          new Notice(`${character?.name ?? 'This character'} has no token on this map, so nothing plays there.`)
        }
        commit(option)
      })
      return
    }
    castSingleTarget(option)
  }

  const runArea = (current: AreaAiming, placement: AreaPlacementResult): void =>
    unlessCountered(current.option, () => payAndResolve(current, placement), placement.remove)

  const payAndResolve = (current: AreaAiming, placement: AreaPlacementResult): void => {
    onCast(current.option.cost)
    setFiring(true)
    void executeAreaCast({ name, current, placement, saveDc, character, roll })
      // Said, because the slot is already spent: a silent stop would read as nothing having happened.
      .catch((error: unknown) => new Notice(reported('33RFMK', `${name} stopped partway: check the map and the hit points.`, error)))
      .finally(() => setFiring(false))
  }

  const placeAreaOnMap = (current: AreaAiming): void => {
    const prompt = new Notice(placementPrompt(name, current.area), 0)
    awaitPick(
      current.aim.placeOnMap({
        keep: current.keep,
        onConfirm: placement => {
          prompt.hide()
          runArea(current, placement)
        },
        onCancel: () => prompt.hide(),
      }),
    )
  }

  const play = (aim: ReadyAim, targetId: string, miss = false): Promise<void> | null => {
    const bolt = aim.play(targetId, miss)
    if (!bolt) new Notice(`${name} could not play: that token has left the map.`)
    return bolt
  }

  const fire = (current: Aiming, picks: readonly string[]): void => unlessCountered(current.option, () => {
    executeAimedCast({
      name,
      aiming: current,
      picks,
      attack,
      attackMode,
      range,
      pushFeet,
      pull,
      saveDc,
      character,
      roll,
      onCast,
      setFiring,
      commit: payAndPlay,
      play,
      askReaction,
    })
  })

  /** One more target chosen: either the last one, or on to the next. */
  const choose = (current: Aiming, targetId: string): void => {
    const next = { ...current, picks: [...current.picks, targetId] }
    if (isAimed(next)) fire(current, next.picks)
    else setAiming(next)
  }

  /**
   * Chooses on the map, one attack or target at a time. Escape drops the whole
   * cast; Enter casts a spell of several targets at those it has. The prompt is a
   * notice that stays until the pick ends, either way.
   */
  const pickOnMap = (current: Aiming): void => {
    const { picks, aim } = current
    const total = wantedPicks(current)
    const which = total > 1 ? ` (${picks.length + 1} of ${total})` : ''
    const stoppable = mayStop(current)
    const prompt = new Notice(`${name}: click the target on the map${which}. ${stoppable ? `Enter to cast at the ${picks.length} chosen, ` : ''}Esc to stop.`, 0)
    const stop = aim.pickOnMap(
      id => {
        prompt.hide()
        const refused = refusalOf(current, id)
        if (refused !== null) {
          new Notice(`${name}: ${aim.targets.find(t => t.id === id)?.label ?? 'that token'} is ${refused}.`)
          pickOnMap(current)
          return
        }
        const next = { ...current, picks: [...picks, id] }
        if (isAimed(next)) fire(current, next.picks)
        else pickOnMap(next)
      },
      () => prompt.hide(),
      stoppable
        ? () => {
            prompt.hide()
            fire(current, picks)
          }
        : undefined,
    )
    awaitPick(stop)
  }

  if (options.length === 0) {
    return (
      <button type="button" disabled title={noneLeft ?? 'Nothing left to cast it with'}>
        Cast
      </button>
    )
  }

  const [first, ...rest] = options
  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        disabled={busy || firing}
        title={first.roll ? `${first.label} — rolls ${rollText(first.roll)}` : first.label}
        aria-label={`Cast ${name}`}
        aria-expanded={open}
        onClick={() => (open ? close() : cast(first))}
      >
        Cast
      </button>
      {rest.length > 0 ? (
        <MenuButton
          label={`Cast ${name} at another rank`}
          align="left"
          disabled={busy || firing}
          items={options.map<MenuEntry>(o => ({ label: o.label, detail: o.detail, onSelect: () => cast(o) }))}
        >
          ▾
        </MenuButton>
      ) : null}
      {open && aiming ? (
        <TargetMenuPanel
          name={name}
          current={aiming}
          pull={pull}
          pushFeet={pushFeet}
          setAiming={setAiming}
          onFocusOwed={owed => { focusOwed.current = owed }}
          choose={choose}
          fire={fire}
          pickOnMap={pickOnMap}
          commit={commit}
          close={close}
        />
      ) : null}
      {open && areaAiming ? (
        <AreaMenuPanel
          name={name}
          current={areaAiming}
          character={character}
          setAreaAiming={setAreaAiming}
          onFocusOwed={owed => { focusOwed.current = owed }}
          runArea={runArea}
          placeAreaOnMap={placeAreaOnMap}
          commit={commit}
          close={close}
        />
      ) : null}
    </span>
  )
}
