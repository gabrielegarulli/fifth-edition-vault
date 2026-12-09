// Pinned reaction prompt for Shield and reaction-AC effects (MYDND-324).
// Mirrors `InterventionPrompt`: at most one pending prompt per sheet, holding
// `fireShots` open until the GM accepts a reaction or lets the hit land.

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

interface PendingReaction extends ReactionRequest {
  accept: (reaction: AcReaction) => void
  decline: () => void
}

interface ReactionHost {
  pending: PendingReaction | null
  askReaction: AskReaction | null
}

const NO_HOST: ReactionHost = { pending: null, askReaction: null }
const ReactionContext = createContext<ReactionHost>(NO_HOST)

/**
 * Holds at most one pending reaction prompt for a sheet, wrapped inside
 * `SceneEffectsProvider` so every `CastButton`, `StrikeButton`, and `PlayStrip`
 * on the sheet shares one slot without extra provider nesting.
 */
export function ReactionProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingReaction | null>(null)
  const resolveRef = useRef<((choice: AcReaction | null) => void) | null>(null)

  const settle = useCallback((choice: AcReaction | null) => {
    const finish = resolveRef.current
    resolveRef.current = null
    setPending(null)
    finish?.(choice)
  }, [])

  // Unmounting mid-prompt declines cleanly so an in-flight volley never hangs.
  useEffect(() => () => settle(null), [settle])

  const askReaction = useCallback<AskReaction>(
    request => {
      // Only one prompt at a time: any earlier unanswered prompt declines cleanly.
      settle(null)
      return new Promise<AcReaction | null>(resolve => {
        resolveRef.current = resolve
        setPending({
          ...request,
          accept: reaction => settle(reaction),
          decline: () => settle(null),
        })
      })
    },
    [settle],
  )

  const value = useMemo<ReactionHost>(() => ({ pending, askReaction }), [pending, askReaction])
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
 * plus "Let it hit".
 */
export function ReactionPrompt() {
  const { pending } = useReactionHost()
  if (!pending) return null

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
