// The roll provider: every roll goes through it (mode, interventions, the
// engine, the Atlas roller) and lands in the log.

import { resolveRoll, rngRoller } from '@vault/derive/rollEngine.js'
import { Notice } from 'obsidian'
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

import type { ResolvedEffect } from '../../compendium'
import { useObsidian } from '../../platform/host'
import type { RollContext as Character } from '../obsidian/atlas'
import { isRollable, parseFormula, type EngineGroup } from '../model/groups'
import {
  applyAutomatic,
  applyOffer,
  offersFor,
  interventionRecord,
  offerId,
  type InterventionOffer,
  type InterventionTarget,
  type OfferCost,
  type RollState,
  type RollSwing,
} from '../model/interventions'
import { createAtlasRoller } from '../obsidian/roller'
import type { RemoteTable } from '../model/remote'
import { appendRoll, describeRoll, logEntry, newRollId, rollActivity, type RollLogEntry } from '../model/rollLog'
import { toFormula } from '../model/formula'
import { useOptionalCampaignHost } from '../../campaign/host'
import { reasonOf, reported } from '../../platform'

/**
 * Rolling, as the pane does it.
 *
 * **`rollEngine.js` owns the mechanics now.** Before this (MYDND-7) `useRoll`
 * owned advantage directly: it fired the whole formula twice and compared the
 * totals. That gives the right *number* for `1d20+5` — `max(d20+5, d20+5)` is
 * `max(d20)+5` — and stops being right the moment anything reads the dice
 * rather than the total, which is everything this phase adds. The engine
 * appends one extra d20 *group*, applies keep-highest to the faces, and records
 * the discard under `dropped`.
 *
 * So the shape is: parse the formula into groups → `resolveRoll` with an
 * Atlas-backed roller → log it → offer an intervention → apply it → log the
 * change. Every rule in that sentence belongs to the engine; this owns the
 * plumbing, the log and the prompt.
 *
 * ## Why this is a provider and `useRoll` was a hook
 *
 * The log and the prompt are shared: a roll from the vitals strip and a roll
 * from the skill list land in the same log, and only one prompt may be open.
 * A hook per rollable would give each one its own.
 */

export type RollMode = 'normal' | 'advantage' | 'disadvantage'

/** What the button knows about a roll that its formula does not say (MYDND-405). */
export interface RollTraits {
  /** A check that adds a skill or tool proficiency. */
  proficient?: boolean
  /** A familiar's or companion's roll under the character's name: no offers. */
  companion?: boolean
}

/**
 * Whose effects are registered, and how accepting an offer is paid for
 * (MYDND-405). A roll under another name — a target's save — is offered nothing.
 */
export interface RollOwner {
  name: string
  spend: (cost: OfferCost) => Promise<void>
}

export interface RollRequest {
  expr: string | number
  label?: string | null
  character?: Character | null
  /** `'attack'`, `'damage'`, `'check'`, `'save'` — matched against an effect's `scope`. */
  rollType?: string | null
  damageType?: string | null
  /** The weapon and grip, for a `weapon`-predicated intervention (MYDND-274). */
  swing?: RollSwing | null
  modifiers?: { shiftKey?: boolean; altKey?: boolean }
  traits?: RollTraits
}

/** A prompt waiting on the player. Only ever one. */
export interface PendingIntervention {
  /** Everything on offer, never empty, in the effects' own order (MYDND-405). */
  offers: readonly InterventionOffer[]
  entryId: string
  /** What the roll comes to as it stands. */
  total: number
  /**
   * Set once a `twice` offer has been thrown again (MYDND-274): both totals
   * are real, and Savage Attacker says "use either roll". `accept` then keeps
   * the second and `decline` the first. Before, the engine always kept the
   * second, so a worse re-throw cost the player the better roll.
   */
  choice?: { first: number; second: number }
  /** The first offer, with the die the engine named. */
  accept: () => void
  /** One of `offers`, and the die to reroll when the player picks it. */
  choose: (offer: InterventionOffer, target?: InterventionTarget) => void
  decline: () => void
}

/**
 * What a roll came to, for a caller that needs the number.
 *
 * **Added in MYDND-16, and the reason that ticket is one ticket.** A clickable
 * number does not care what it rolled — `Rollable` ignores this entirely. A
 * harvest check, an initiative order and a quirk draw all *do*, and before this
 * the only way to get a number back was to call `rollInScene` directly, which is
 * what `PartyInitiativeButton` did: no engine, no log, no advantage, no reveal
 * wait, no fallback. One roll path is worth more than five workarounds.
 *
 * `faces` is every die thrown **including the one advantage discarded**, in
 * group order — so a caller that wants to show its working can, and
 * `assembleHarvestRoll`'s `[12, 4] → 4` detail string is reproducible.
 */
export interface RollOutcome {
  /** After the modifier, and after an accepted intervention. */
  total: number
  /** Kept faces, group by group. */
  faces: number[]
  /** What advantage or disadvantage set aside. Empty on a normal roll. */
  dropped: number[]
  modifier: number
  mode: RollMode
  /** `true` when no Atlas scene answered and the engine's RNG stood in. */
  simulated: boolean
}

export interface RollHost {
  /**
   * Rolls, and resolves to what it came to — or `null` when there was nothing
   * to roll. **Resolves after an intervention is settled**, not before, so the
   * total a caller reads is the total the log shows.
   */
  roll: (request: RollRequest) => Promise<RollOutcome | null>
  log: readonly RollLogEntry[]
  clearLog: () => void
  pending: PendingIntervention | null
  /** The effects interventions are drawn from, set by whatever page knows. */
  setEffects: (effects: readonly ResolvedEffect[], activeKeys: readonly string[], owner?: RollOwner) => void
  /**
   * The sheet closed (MYDND-405). Its effects go, so the next monster is not
   * offered a Halfling's Luck, and an open prompt keeps the roll as it stands.
   */
  clearEffects: () => void
}

export interface RollActions {
  roll: RollHost['roll']
  setEffects: RollHost['setEffects']
  clearEffects: RollHost['clearEffects']
}

interface RollSourceState {
  effects: readonly ResolvedEffect[]
  activeKeys: readonly string[]
  owner: RollOwner | null
}

const NO_SOURCE: RollSourceState = { effects: [], activeKeys: [], owner: null }

const RollCtx = createContext<RollHost | null>(null)
const RollActionsCtx = createContext<RollActions | null>(null)
const RemoteTableCtx = createContext<RemoteTable | null>(null)

export function modeOf(modifiers?: { shiftKey?: boolean; altKey?: boolean }): RollMode {
  if (modifiers?.shiftKey) return 'advantage'
  if (modifiers?.altKey) return 'disadvantage'
  return 'normal'
}

export function RollProvider({
  children,
  remote,
}: {
  children: ReactNode
  /** Where rolls are thrown when not here (MYDND-431): the web build's live table. Stable, like `app`. */
  remote?: RemoteTable
}) {
  const app = useObsidian()
  const [log, setLog] = useState<readonly RollLogEntry[]>([])
  const [pending, setPending] = useState<PendingIntervention | null>(null)

  // Refs, not state: a roll handler reads these at click time and must never
  // see a stale closure, and nothing renders from them.
  const sourceRef = useRef<RollSourceState>(NO_SOURCE)
  // Declines whatever prompt is open, so a promise is never left unresolved.
  const openRef = useRef<(() => void) | null>(null)
  // Counts closed sheets, for a roll still in the air when one closes.
  const epochRef = useRef(0)

  // Where a settled roll is written (MYDND-27). A dependency of `roll`, not a
  // ref: the host changes only when the campaign does, and a new `roll` then is
  // exactly right — the next roll should land in the new campaign's log.
  const platform = useOptionalCampaignHost()

  const setEffects = useCallback<RollHost['setEffects']>((effects, activeKeys, owner) => {
    sourceRef.current = { effects, activeKeys, owner: owner ?? null }
  }, [])

  const clearEffects = useCallback(() => {
    sourceRef.current = NO_SOURCE
    epochRef.current += 1
    openRef.current?.()
  }, [])

  /** Show a prompt and wait for its answer: the offer taken, or `null` to keep the roll. */
  const ask = useCallback(
    (prompt: Pick<PendingIntervention, 'offers' | 'entryId' | 'total' | 'choice'>): Promise<InterventionOffer | null> => {
      // Only one is ever open. A newer roll answers an older one "keep it".
      openRef.current?.()
      return new Promise(resolve => {
        const answer = (offer: InterventionOffer | null): void => {
          openRef.current = null
          setPending(null)
          resolve(offer)
        }
        openRef.current = () => answer(null)
        setPending({
          ...prompt,
          accept: () => answer(prompt.offers[0]),
          choose: (offer, target) => answer(target ? { ...offer, targets: [target] } : offer),
          decline: () => answer(null),
        })
      })
    },
    [],
  )

  const roll = useCallback(
    async (request: RollRequest): Promise<RollOutcome | null> => {
      const formula = toFormula(request.expr)
      const label = request.label || formula
      const { dice, modifier } = parseFormula(formula, request.damageType ?? null)

      // A dice expression the caller wrote is refused unless `isRollable` reads
      // it whole (MYDND-382): a term the parser does not read is dropped, so
      // `4d6kh3` came out as 4d6 + 3, and `1d20-1d4` as a d20. A *modifier*
      // `toFormula` put a d20 in front of still rolls the d20 the player
      // clicked, as MYDND-16 decided (`1d20+nonsense` rolls 1d20).
      const written = formula === String(request.expr).replace(/\s+/g, '')
      if (dice.length === 0 || (written && !isRollable(formula))) {
        new Notice(`Nothing to roll in "${formula}".`)
        return null
      }

      openRef.current?.()
      // Read when the roll starts and held: the sheet registers nothing for the
      // moment it re-reads its note, and a payment is exactly what makes it.
      const source = sourceRef.current
      const epoch = epochRef.current
      const theirs = !request.traits?.companion && (!source.owner || source.owner.name === request.character?.name)
      const effects = theirs ? source.effects : []

      const mode = modeOf(request.modifiers)
      // Advantage is only a d20 thing — Shift-clicking a damage expression
      // rolls it once. The engine would append a d20 to a 2d6 bundle otherwise.
      const effectiveMode = dice.some(d => d.sides === 20) ? mode : 'normal'

      // The modifier rides with the dice so Atlas' popup shows the total
      // (MYDND-75); the engine still totals from the faces it reads back.
      const advantage = effectiveMode === 'normal' ? null : effectiveMode
      const notePath = request.character?.notePath ?? null
      const table = remote?.thrower({ label, notePath, modifier, advantage }) ?? null
      const roller = table
        ? (groups: EngineGroup[]) => table.roll(groups)
        : createAtlasRoller(app, label, request.character ?? null, { modifier, advantage })

      // The campaign is taken when the roll starts, not when it settles: a
      // roll belongs to the session it was thrown in, even if the GM switches
      // campaign while an intervention prompt is open.
      const target = platform
      // A player on the web build may not write the log (MYDND-431): trying
      // told them so on every roll made while no session was live.
      const campaignId = target && !target.campaignsReadOnly ? target.activeCampaignId : null

      /**
       * The one place a roll leaves for `/gm/log` — **one write per roll**.
       * Every path out of `run` goes through here exactly once, after the
       * intervention (if any) is answered, so an accepted reroll is one line
       * with `from` on it rather than two lines that disagree.
       *
       * No campaign, no write — the log is per campaign and every other writer
       * skips the same way. A failed write is said and swallowed: the roll has
       * already happened, and the caller is owed its outcome regardless.
       */
      const settle = (final: RollLogEntry, outcome: RollOutcome): RollOutcome => {
        // Thrown at the GM's table, which writes the line itself (MYDND-431).
        if (table && !final.simulated) {
          table.settle(final)
          return outcome
        }
        if (target && campaignId) {
          target.activity.append(campaignId, rollActivity(final)).catch((error: unknown) => {
            new Notice(reported('GTG4Z9', `Could not write the roll to the session log: ${reasonOf(error)}`, error))
          })
        }
        return outcome
      }

      async function run(): Promise<RollOutcome | null> {
        // `resolveRoll` falls back to `rngRoller` when the roller declines, by
        // design — so a roll always happens. The only way to know which
        // answered is to ask Atlas separately, which is what `simulated` is.
        let simulated = false
        const watched = async (groups: Parameters<typeof roller>[0]) => {
          const result = await roller(groups)
          if (result === null) simulated = true
          return result
        }

        // `resolveRoll` answers the groups it was given with their results; the
        // adapter's `RollState` is its own, stricter spelling of the same object.
        const resolved = {
          ...(await resolveRoll({ dice, mode: effectiveMode, modifier }, { roller: watched })),
          mode: effectiveMode,
        } as RollState

        const context = {
          rollType: request.rollType ?? null,
          swing: request.swing ?? null,
          activeKeys: source.activeKeys,
          proficient: request.traits?.proficient === true,
        }
        const entryId = newRollId()
        const at = Date.now()
        const accepted: InterventionOffer[] = []

        /** The roll as it stands: `state` with the automatic floors on, and its one log entry. */
        const standing = (state: RollState): { roll: RollState; entry: RollLogEntry } => {
          const { roll: final, sources } = applyAutomatic(state, effects, context)
          const used = [...accepted, ...sources.map(name => ({ mode: 'floor', source: name }))]
          const entry = logEntry({
            id: entryId,
            label,
            dice: final.dice,
            // Not the request's: Indomitable's reroll adds to it.
            modifier: final.modifier,
            total: final.total,
            mode: effectiveMode,
            character: request.character?.name ?? null,
            simulated,
            intervention: interventionRecord(used, resolved, final),
            at,
          })
          return { roll: final, entry }
        }

        let state = resolved
        let now = standing(state)
        setLog(current => appendRoll(current, now.entry))

        if (simulated) {
          // Said once, here, rather than by every call site. The roll is real;
          // it just did not land on a table.
          const why = table ? 'not thrown at the GM’s table' : remote ? 'not at the GM’s table' : 'no Atlas scene'
          new Notice(`${describeRoll(now.entry)} — ${why}, rolled locally.`)
        } else if (effectiveMode !== 'normal' || now.entry.intervention) {
          new Notice(describeRoll(now.entry))
        }

        // The ~400ms reveal wait has already happened inside the roller, so
        // anything from here on arrives after the player can see the faces.
        // That ordering is this phase's done-when and it is structural.
        //
        // **The promise is held open across the prompts** (MYDND-16). An
        // intervention changes the total, so resolving before the player has
        // answered would hand a caller a number the log then contradicts — and
        // the one thing the roll log exists to guarantee is that what it shows
        // is what happened. A declined offer resolves with the roll as it stands.
        //
        // Asked again after each one (MYDND-405): a Halfling's 1 rerolled into a
        // 2 may still be worth Heroic Inspiration. Each is used once per roll.
        const usedIds = new Set<string>()
        for (;;) {
          // The sheet closed under the roll: nobody is left to answer or to pay.
          if (epochRef.current !== epoch) break
          const offers = offersFor(state, effects, { ...context, modifier: state.modifier }).filter(
            o => !o.automatic && !usedIds.has(offerId(o)),
          )
          if (offers.length === 0) break

          const answer = await ask({ offers, entryId, total: now.roll.total })
          if (!answer) break
          usedIds.add(offerId(answer))

          const next = await rethrown(answer, state)
          if (!next) {
            new Notice(table ? 'The GM’s table did not re-throw it — the roll stands.' : 'No Atlas scene to re-throw in — the roll stands.')
            continue
          }
          let kept = next
          if (answer.mode === 'twice') {
            // Both bundles are on the table now; the player keeps either
            // (MYDND-274). Keeping the first still logs the intervention, so the
            // log says a second throw happened.
            const second = await ask({
              offers: [answer],
              entryId,
              total: now.roll.total,
              choice: { first: state.total, second: next.total },
            })
            if (!second) kept = state
          }
          const before = now.roll.total
          state = kept
          accepted.push(answer)
          now = standing(state)
          const { entry } = now
          // Replaced in place rather than appended: it is the same roll,
          // and two entries would make one attack look like two.
          setLog(current => current.map(e => (e.id === entryId ? entry : e)))
          new Notice(`${answer.source ?? 'Intervention'}: ${before} → ${now.roll.total}`)
          await pay(answer)
        }
        return settle(now.entry, outcomeOf(now.roll, effectiveMode, simulated))

        /** Throw the offer's dice again, where the first ones landed. `null` when that is gone. */
        async function rethrown(offer: InterventionOffer, from: RollState): Promise<RollState | null> {
          // A whole bundle again is a roll with a total to show, and so is a lone
          // d20. One die out of several plus the modifier would put a number on
          // the table that is nobody's total.
          const lone = from.dice.length === 1 && from.dice[0].count === 1 && !from.dice[0].dropped?.length
          const what = `${label} — ${offer.source ?? 'reroll'}`
          const added = offer.mode === 'twice' ? from.modifier : lone ? from.modifier + offer.bonus : 0
          // Where the first ones landed: the GM's table, if it was that. The
          // session may have ended since, and then the roll stands.
          const again = table
            ? async (groups: EngineGroup[]) => (await remote?.thrower({ label: what, notePath, modifier: added, advantage: null })?.roll(groups)) ?? null
            : createAtlasRoller(app, what, request.character ?? null, { modifier: added })
          // A roll made with no scene is rerolled with none: its entry already
          // says `local`, and the web build has no Atlas at all (MYDND-405). One
          // that landed on a table is never quietly finished off it.
          const { roll: next, applied } = await applyOffer(
            from,
            offer,
            simulated ? groups => Promise.resolve(rngRoller(groups.map(g => ({ ...g, damageType: g.damageType ?? null })))) : again,
          )
          return applied ? next : null
        }
      }

      /** Awaited before the roll resolves, so a caller's own write lands after it. */
      async function pay(offer: InterventionOffer): Promise<void> {
        if (!offer.spends || !source.owner) return
        try {
          await source.owner.spend(offer.spends)
        } catch (error) {
          new Notice(reported('SYK6B2', `Could not spend ${offer.source ?? 'it'}: ${reasonOf(error)}`, error))
        }
      }

      return await run()
    },
    [app, platform, ask, remote],
  )

  const clearLog = useCallback(() => setLog([]), [])

  const actions = useMemo<RollActions>(
    () => ({ roll, setEffects, clearEffects }),
    [roll, setEffects, clearEffects],
  )

  const host = useMemo<RollHost>(
    () => ({ roll, log, clearLog, pending, setEffects, clearEffects }),
    [roll, log, clearLog, pending, setEffects, clearEffects],
  )

  return (
    <RollActionsCtx.Provider value={actions}>
      <RemoteTableCtx.Provider value={remote ?? null}>
        <RollCtx.Provider value={host}>{children}</RollCtx.Provider>
      </RemoteTableCtx.Provider>
    </RollActionsCtx.Provider>
  )
}

/** The table rolls may go to instead of a scene here, where the host has one. */
export function useRemoteTable(): RemoteTable | null {
  return useContext(RemoteTableCtx)
}

/**
 * The roll actions alone (`roll` and `setEffects`), split from `log` and
 * `pending` so settling a roll re-renders only `<RollLog>` and
 * `<InterventionPrompt>`, not every `<Rollable>`, `<CastButton>` and
 * `useVitals` mounted on a character sheet.
 */
export function useRollActions(): RollActions {
  return useContext(RollActionsCtx) ?? FALLBACK_ACTIONS
}

/**
 * The roll host.
 *
 * Falls back to a **no-op host** rather than throwing when there is no provider,
 * which is the opposite of the domain hooks (`useCompendium`, `useCharacters`,
 * …) — and deliberately so. Those answer "is the plugin wired up"; a missing `RollProvider` would
 * take out every catalog page that happens to contain a number, and a catalog is
 * not about rolling. The fallback refuses rather than pretending, so a test that
 * exercises a roll without a provider sees nothing happen rather than a pass.
 */
export function useRollHost(): RollHost {
  const host = useContext(RollCtx)
  return host ?? FALLBACK
}

const FALLBACK: RollHost = {
  // `null`, not a fabricated outcome: refusing is the point of the fallback, and
  // a caller that reads a total must not be handed a plausible one from a host
  // that never rolled anything.
  roll: () => Promise.resolve(null),
  log: [],
  clearLog: () => {},
  pending: null,
  setEffects: () => {},
  clearEffects: () => {},
}

const FALLBACK_ACTIONS: RollActions = {
  roll: FALLBACK.roll,
  setEffects: FALLBACK.setEffects,
  clearEffects: FALLBACK.clearEffects,
}

/**
 * A resolved roll, as a caller sees it.
 *
 * `faces` flattens the groups because a caller asking for a number is not
 * asking about grouping — the log keeps the structure. `dropped` stays separate
 * from `faces` for the reason the log keeps them separate: a discarded die was
 * thrown and set aside, and adding it to the faces would make a disadvantaged
 * d20 look like 2d20.
 */
function outcomeOf(state: RollState, mode: RollMode, simulated: boolean): RollOutcome {
  return {
    total: state.total,
    faces: state.dice.flatMap(group => group.results),
    dropped: state.dice.flatMap(group => group.dropped ?? []),
    modifier: state.modifier,
    mode,
    simulated,
  }
}
