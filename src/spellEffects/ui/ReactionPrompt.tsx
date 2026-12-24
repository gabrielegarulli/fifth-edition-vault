// Pinned reaction prompt for Shield and reaction-AC effects (MYDND-324).
// Mirrors `InterventionPrompt`: at most one pending prompt per sheet, holding
// `fireShots` open until the GM accepts a reaction or lets the hit land. A
// Counterspell asks in the same place, before the cast is paid for (MYDND-409).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { ReactionOutcome } from '../model/attack'
import { applicableReactions, type AcReaction, type AttackKind } from '../model/reaction'
import type { ReadyAim } from '../obsidian/bridge'

export interface ReactionRequest {
  targetLabel: string
  attackName: string
  total: number
  ac: number
  reactions: readonly AcReaction[]
}

export type AskReaction = (request: ReactionRequest) => Promise<AcReaction | null>

export interface CounterspellRequest {
  /** Who would cast it, as the map names them. */
  label: string
  caster: string
  spell: string
  feet: number
  dc: number | null
  /** How often it can, as its statblock writes it. */
  usage: string | null
}

/** Answers whether it is cast. */
export type AskCounterspell = (request: CounterspellRequest) => Promise<boolean>

type PendingReaction =
  | (ReactionRequest & { kind: 'ac'; accept: (reaction: AcReaction) => void; decline: () => void })
  | (CounterspellRequest & { kind: 'counterspell'; accept: () => void; decline: () => void })

interface ReactionHost {
  pending: PendingReaction | null
  askReaction: AskReaction | null
  askCounterspell: AskCounterspell | null
}

const NO_HOST: ReactionHost = { pending: null, askReaction: null, askCounterspell: null }
const ReactionContext = createContext<ReactionHost>(NO_HOST)

/**
 * Holds at most one pending reaction prompt for a sheet, wrapped inside
 * `SceneEffectsProvider` so every `CastButton`, `StrikeButton`, and `PlayStrip`
 * on the sheet shares one slot without extra provider nesting.
 */
export function ReactionProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingReaction | null>(null)
  const declineRef = useRef<(() => void) | null>(null)

  /** Puts one prompt up and answers what is chosen on it, or `declined`. */
  const ask = useCallback(
    <T,>(declined: T, prompt: (answer: (choice: T) => void) => PendingReaction): Promise<T> => {
      // Only one prompt at a time: any earlier unanswered prompt declines cleanly.
      declineRef.current?.()
      return new Promise<T>(resolve => {
        const answer = (choice: T): void => {
          declineRef.current = null
          setPending(null)
          resolve(choice)
        }
        declineRef.current = () => answer(declined)
        setPending(prompt(answer))
      })
    },
    [],
  )

  // Unmounting mid-prompt declines cleanly so an in-flight volley never hangs.
  useEffect(() => () => declineRef.current?.(), [])

  const askReaction = useCallback<AskReaction>(
    request =>
      ask<AcReaction | null>(null, answer => ({ ...request, kind: 'ac', accept: answer, decline: () => answer(null) })),
    [ask],
  )
  const askCounterspell = useCallback<AskCounterspell>(
    request =>
      ask<boolean>(false, answer => ({
        ...request,
        kind: 'counterspell',
        accept: () => answer(true),
        decline: () => answer(false),
      })),
    [ask],
  )

  const value = useMemo<ReactionHost>(
    () => ({ pending, askReaction, askCounterspell }),
    [pending, askReaction, askCounterspell],
  )
  return <ReactionContext.Provider value={value}>{children}</ReactionContext.Provider>
}

export const useReactionHost = (): ReactionHost => useContext(ReactionContext)

/**
 * Builds the `fireShots` `react` callback shared by `CastButton` and `StrikeButton`.
 * Returns `undefined` when no `ReactionProvider` is mounted (e.g. standalone button tests).
 */
export function makeReactionCheck({
  aim,
  attackName,
  askReaction,
}: {
  aim: Pick<ReadyAim, 'reactionsOf' | 'playReaction'>
  attackName: string
  askReaction: AskReaction | null
}):
  | ((hit: {
      targetId: string
      label: string
      total: number
      ac: number
      attackKind?: AttackKind
    }) => Promise<ReactionOutcome | null>)
  | undefined {
  if (!askReaction) return undefined
  return async ({ targetId, label, total, ac, attackKind }) => {
    const all = await aim.reactionsOf(targetId)
    const eligible = applicableReactions(all, total, ac, attackKind)
    if (eligible.length === 0) return null
    const chosen = await askReaction({ targetLabel: label, attackName, total, ac, reactions: eligible })
    if (!chosen) {
      return {
        accepted: false,
        name: eligible[0].name,
        bonus: eligible[0].bonus,
        untilNextTurn: eligible[0].untilNextTurn,
      }
    }
    // The look is decoration: a draw this Atlas refuses must not stop a volley
    // the GM has already answered, after its rolls and before its misses land.
    // Its settlement is returned so later hits wait for the ring to clear
    // before any tracked write lands (MYDND-329).
    let settled: Promise<void> | undefined
    try {
      settled = aim.playReaction(targetId, chosen.look)?.catch(() => undefined)
    } catch {
      // nothing drawn; the hit still turns into a miss
    }
    return {
      accepted: true,
      name: chosen.name,
      bonus: chosen.bonus,
      untilNextTurn: chosen.untilNextTurn,
      ...(settled && { settled }),
    }
  }
}

/**
 * Pinned reaction prompt rendered in `PlayStrip` beside `InterventionPrompt`.
 * Shows the target, attack total vs AC, and one button per eligible reaction
 * plus "Let it hit"; or who could counter the spell being cast, and whether
 * they do.
 */
export function ReactionPrompt() {
  const { pending } = useReactionHost()
  if (!pending) return null

  if (pending.kind === 'counterspell') {
    const { label, caster, spell, feet, dc, usage } = pending
    return (
      <div role="alert" aria-label="Reaction prompt" className="panel-container flex flex-col gap-2 border-obs-blue p-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="badge text-obs-blue">Reaction</span>
          <span className="text-smaller font-medium text-normal">
            <strong>{label}</strong> is within {feet} ft and can counter {caster}’s {spell}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="btn-ui-primary" onClick={pending.accept}>
            Use Counterspell ({dc === null ? 'no DC in its note' : `DC ${dc} CON`}){usage ? ` · ${usage}` : ''}
          </button>
          <button type="button" className="btn-ui-link" onClick={pending.decline}>
            Let it be cast
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      role="alert"
      aria-label="Reaction prompt"
      className="panel-container flex flex-col gap-2 border-obs-blue p-3"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="badge text-obs-blue">Reaction</span>
        <span className="text-smaller font-medium text-normal">
          <strong>{pending.targetLabel}</strong> — {pending.attackName} rolled{' '}
          <span className="font-mono font-semibold tabular-nums">{pending.total}</span> vs AC{' '}
          <span className="font-mono font-semibold tabular-nums">{pending.ac}</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {pending.reactions.map((reaction, index) => (
          <button
            key={reaction.name}
            type="button"
            className={index === 0 ? 'btn-ui-primary' : 'btn-ui-link'}
            onClick={() => pending.accept(reaction)}
          >
            Use {reaction.name} (+{reaction.bonus} AC → {pending.ac + reaction.bonus})
            {reaction.detail ? ` · ${reaction.detail}` : ''}
          </button>
        ))}
        <button type="button" className="btn-ui-link" onClick={pending.decline}>
          Let it hit
        </button>
      </div>
    </div>
  )
}
