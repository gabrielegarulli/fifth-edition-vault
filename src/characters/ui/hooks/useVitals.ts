// One character's `vault-vitals` for the sheet: the projection, its effects, and
// every action that writes the fence, each one transform and one write.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'

import { useCompendium } from '../../../compendium/host'
import { useCharacters } from '../context'
import { noticeNoConcentration } from '../concentrationNotice'
import { resolveFeatEffects, type FeatEffects } from '../../../compendium'
import {
  projectVitals,
  type ProjectedVitals,
  shortRestPlan,
  addXp,
  castSpell,
  castWithoutConcentration,
  clearDefense,
  emptyVitals,
  endConcentration,
  featNamesOf,
  heal as healVitals,
  hurtFamiliar,
  longRest as longRestVitals,
  payFor,
  recordDeathSave,
  restRecovery,
  resolveDeathSave,
  refundSlot,
  refundUse,
  restoreUses,
  rollEffects,
  revertShape,
  setDefense,
  setExhaustion,
  setInspiration,
  setTemp as setTempVitals,
  setXp,
  shapeInto,
  shortRest as shortRestVitals,
  spendableRerolls,
  spendHitDie as spendHitDieVitals,
  spendPoints,
  spendSlot,
  spendUse,
  takeDamage,
  toggleCondition,
  toggleEffect,
  type CastCost,
  type PactSlots,
  refundPact,
  settlePact,
  slotTable,
  spendPact,
  type DefenseType,
  type Vitals,
  type WildShapeForm,
} from '../../../characterModel'
import type { OfferCost } from '../../../dice'
import { useRollActions } from '../../../dice/host'
import type { Sheet } from '../../../characterModel'
import type { HpPanelActions } from '../HpPanel'
import { reasonOf, reported } from '../../../platform'

/**
 * One character's mutable vitals, its feat effects, and the actions that change
 * them.
 *
 * ## Loading is derived, not a boolean
 *
 * Same shape as `useDetail` and `useRoster`, and for the same reason: a separate
 * `loading` flag has to be set true, set false and reset on every path out, and
 * the path somebody forgets leaves a spinner up forever. "The response in hand
 * belongs to an older generation" and "still loading" are one statement.
 *
 * ## The write is the signal
 *
 * Nothing is kept in React after a mutation. Every action writes the note and
 * returns; the vault's own change event bumps `useVaultGeneration`, this
 * re-reads, and the sheet redraws. So there is no second copy of a character's
 * hit points that could disagree with the file — which is the whole argument of
 * ADR 0003, applied to a component.
 *
 * `busy` exists to stop a double-click issuing two writes for one intent.
 *
 * ## A failed read locks the character
 *
 * With no vitals in hand `vitals` is the empty set, which reads as full health
 * with every slot and use unspent. So a page asks `error` first and draws no
 * numbers, and `busy` stays true until the note is read (MYDND-459).
 */

export interface VitalsState {
  vitals: Vitals
  projected: ProjectedVitals
  effects: FeatEffects
  actions: HpPanelActions & {
    awardXp: (delta: number) => void
    startTrackingXp: () => void
    toggle: (key: string) => void
    /** Declare or clear a condition (MYDND-45). */
    toggleCondition(name: string): void
    /** Gain or spend Heroic Inspiration (MYDND-45). */
    setInspiration(on: boolean): void
    /** Exhaustion to a level, clamped 0–6 (MYDND-310). */
    setExhaustion(level: number): void
  } & SpellSlotActions
  loading: boolean
  busy: boolean
  /** Why the note's vitals could not be read. `vitals` means nothing then. */
  error: string | null
}

/** The spell panel's writes (MYDND-36). Each is one write to `vault-vitals`. */
export interface SpellSlotActions {
  spendSlot(rank: number, max: number): void
  refundSlot(rank: number): void
  /** Spend or give back a Pact Magic slot (MYDND-401). */
  spendPact(pact: PactSlots): void
  refundPact(pact: PactSlots): void
  spendUse(key: string, max: number): void
  refundUse(key: string): void
  /** Spend what a cast costs and start concentrating, in one write (MYDND-46). */
  cast: (cost: CastCost) => void
  endConcentration(): void
  /** Spend several points of a pool (MYDND-47). */
  spendPoints(key: string, amount: number, max: number): void
  /** Refill one pool. */
  restoreUses(key: string): void
  /** Set or withdraw a hand-set defence (MYDND-48). */
  setDefense: (value: string, type: DefenseType) => void
  clearDefense: (value: string) => void
  /** Take a beast form, spending a use of Wild Shape when the sheet counts them (MYDND-51). */
  shapeInto: (form: WildShapeForm, tempHp: number, uses: number | null) => void
  revertShape: () => void
  /** Damage (positive) or heal (negative) a familiar, within its maximum. */
  hurtFamiliar: (featureId: string, delta: number, max: number) => void
}

const emptyEffects: FeatEffects = { effects: [], resolved: [], unknown: [] }

export function useVitals(notePath: string | null, sheet: Sheet | null, generation: number): VitalsState {
  const { feats } = useCompendium()
  const { vitals: store } = useCharacters()
  const { setEffects, clearEffects } = useRollActions()

  const [loaded, setLoaded] = useState<{ key: string; vitals: Vitals; effects: FeatEffects; error: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  // The feat list is in the vitals fence, and the sheet also carries one from
  // D&D Beyond. Both are read; the fence wins on duplicates because it is where
  // a GM corrects a name DDB spelled differently.
  //
  // **The sheet half did nothing until MYDND-15.** `Sheet` had no `feats` key and
  // `src/ddb/` never read `payload.feats`, so this was defensive about a field
  // nothing wrote: `fromSheet` was permanently `[]`, and the only feats that ever
  // reached the catalog were hand-typed into a vitals fence. `buildFeats` fills it
  // now, which is what makes `resolveFeatEffects` reachable on an imported
  // character at all. The coercion stays — a fence is editable, so `feats:` may
  // be anything by the time it is read back.
  const featNames = useMemo(() => featNamesOf([], sheet?.feats), [sheet])

  const key = `${notePath ?? ''}:${generation}`

  useEffect(() => {
    // No note is not a load — it is the absence of one, so the effect does
    // nothing and `ready` below *derives* that case. Setting empty state here
    // instead is what trips `react-hooks/set-state-in-effect`, and the rule is
    // right: it would be a render to say what the props already say.
    if (!notePath) return
    const path = notePath
    let cancelled = false
    // A local async function rather than an async effect: an effect must return
    // its cleanup, and an async one returns a promise React cannot call.
    async function run() {
      try {
        const vitals = await store.read(path)
        const names = featNamesOf(vitals.feats, featNames)
        const fromCatalog = names.length === 0 ? emptyEffects : await resolveFeatEffects(feats, names)
        const effects: FeatEffects = { ...fromCatalog, effects: rollEffects(sheet, vitals, fromCatalog.effects) }
        if (!cancelled) setLoaded({ key, vitals, effects, error: null })
      } catch (err) {
        if (cancelled) return
        const error = reported('SST8YZ', `Could not read the hit points and resources in ${path}: ${reasonOf(err)}`, err)
        setLoaded({ key, vitals: emptyVitals(), effects: emptyEffects, error })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [notePath, key, store, feats, featNames, sheet])

  // Three statements in one: no note means ready with nothing, and otherwise
  // "the response in hand belongs to an older generation" *is* "still loading".
  const answered = notePath === null || loaded?.key === key
  const error = notePath !== null && loaded?.key === key ? loaded.error : null
  const ready = answered && error === null
  const vitals = (notePath === null ? null : loaded?.vitals) ?? emptyVitals()
  const effects = (notePath === null ? null : loaded?.effects) ?? emptyEffects

  // The provider holds the effects in a ref so a click reads them fresh. Pushed
  // from an effect rather than during render, because this writes to another
  // component's store and `set-state-in-effect` is about *this* component's.
  useEffect(() => {
    // While the note is re-read after a write there is nothing to register, and
    // what is registered still holds: a roll in that moment keeps its offers.
    // Nor after a failed read, whose empty vitals would offer spent re-rolls.
    if (!ready) return
    // **Paid straight to the store, not through `mutate`** (MYDND-405): the roll
    // awaits the payment before it resolves, and `mutate` returns nothing to await
    // and ignores a call made while another write is in flight.
    const spend = async (cost: OfferCost): Promise<void> => {
      if (notePath) await store.mutate(notePath, v => payFor(v, cost))
    }
    setEffects(
      [...effects.effects, ...spendableRerolls(sheet, vitals)],
      vitals.activeEffects,
      sheet ? { name: sheet.name, spend } : undefined,
    )
  }, [setEffects, effects, vitals, sheet, notePath, store, ready])

  // Off when the sheet closes or shows another character, or a monster rolled
  // next would be offered this one's features. Its own effect: the one above
  // re-runs on every write, and clearing there would close an open prompt.
  useEffect(() => clearEffects, [clearEffects, notePath])

  /** One write. Answers whether it landed, for a box that keeps its text until then (MYDND-474). */
  const write = useCallback(
    async (transform: (v: Vitals, s: Sheet | null) => Vitals): Promise<boolean> => {
      if (!notePath || busy || error) return false
      setBusy(true)
      try {
        await store.mutate(notePath, transform)
        return true
      } catch (err) {
        // Surfaced, never swallowed: `parseNote` throws on frontmatter it
        // refuses to overwrite, and that is exactly the case a GM must see
        // rather than have silently skipped.
        new Notice(reported('9BS3F3', `Could not update ${notePath}: ${reasonOf(err)}`, err))
        return false
      } finally {
        setBusy(false)
      }
    },
    [notePath, busy, error, store],
  )
  /** The same write, for a control with nothing typed to keep. */
  const mutate = useCallback((transform: (v: Vitals, s: Sheet | null) => Vitals): void => void write(transform), [write])

  const actions = useMemo(
    () => ({
      damage: (amount: number, critical = false) =>
        write((v, s) => takeDamage(v, s?.hp?.max ?? null, amount, { critical })),
      heal: (amount: number) => write((v, s) => healVitals(v, s?.hp?.max ?? null, amount)),
      setTemp: (amount: number) => write(v => setTempVitals(v, amount)),
      // The sheet decides what comes back — a pact-only caster's slots, a
      // short-rest free cast — so the plan is worked out inside the write,
      // against the sheet in the same file.
      shortRest: () => mutate((v, s) => shortRestVitals(v, shortRestPlan(s))),
      longRest: () => mutate((v, s) => longRestVitals(v, restRecovery(s, 'long_rest'))),
      spendHitDie: (label: string, rolled: number) => mutate((v, s) => spendHitDieVitals(v, s, label, rolled)),
      deathSave: (kind: 'success' | 'failure') => mutate(v => recordDeathSave(v, kind)),
      // Resolved inside the write, against the maximum in the same file (MYDND-396).
      deathSaveRolled: (face: number, total: number) =>
        mutate((v, s) => resolveDeathSave(v, s?.hp?.max ?? null, face, total)),
      // The table's ruling undoes an instant death too, as healing does.
      clearDeathSaves: () => mutate(v => ({ ...v, deathSaves: { successes: 0, failures: 0 }, instantDeath: false })),
      awardXp: (delta: number) => mutate(v => addXp(v, delta)),
      startTrackingXp: () => mutate(v => setXp(v, 0)),
      toggle: (k: string) => mutate(v => toggleEffect(v, k)),
      toggleCondition: (name: string) => mutate(v => toggleCondition(v, name)),
      setInspiration: (on: boolean) => mutate(v => setInspiration(v, on)),
      setExhaustion: (level: number) => mutate(v => setExhaustion(v, level)),
      spendSlot: (rank: number, max: number) => mutate(v => spendSlot(v, rank, max)),
      // Settled first: a note from before pact slots were counted apart may hold
      // more spent at this rank than it has, and giving back the excess would
      // show no change.
      refundSlot: (rank: number) => mutate((v, s) => refundSlot(settlePact(v, s && slotTable(s)?.pact), rank)),
      spendPact: (pact: PactSlots) => mutate(v => spendPact(v, pact)),
      refundPact: (pact: PactSlots) => mutate(v => refundPact(v, pact)),
      spendUse: (key: string, max: number) => mutate(v => spendUse(v, key, max)),
      refundUse: (key: string) => mutate(v => refundUse(v, key)),
      cast: (cost: CastCost) => {
        // A cantrip or at-will cast with no slot, no use, and no concentration
        // changes nothing in `vault-vitals` — skip the write so casting
        // Eldritch Blast or Fire Bolt triggers zero disk I/O and zero vault churn.
        if (!cost.slot && !cost.use && !cost.concentration?.trim()) return
        // Judged inside the write, against the conditions in the note as it is then.
        const cast = { unheld: false }
        void write((v, s) => {
          const max = s?.hp?.max ?? null
          cast.unheld = castWithoutConcentration(v, cost, max)
          return castSpell(v, cost, max)
        }).then(paid => {
          if (paid && cast.unheld) noticeNoConcentration(cost.concentration ?? '')
        })
      },
      endConcentration: () => mutate(v => endConcentration(v)),
      spendPoints: (key: string, amount: number, max: number) => mutate(v => spendPoints(v, key, amount, max)),
      restoreUses: (key: string) => mutate(v => restoreUses(v, key)),
      setDefense: (value: string, type: DefenseType) => mutate(v => setDefense(v, value, type)),
      clearDefense: (value: string) => mutate(v => clearDefense(v, value)),
      shapeInto: (form: WildShapeForm, tempHp: number, uses: number | null) =>
        mutate(v => shapeInto(v, form, { tempHp, uses })),
      revertShape: () => mutate(v => revertShape(v)),
      hurtFamiliar: (featureId: string, delta: number, max: number) =>
        mutate(v => hurtFamiliar(v, featureId, delta, max)),
    }),
    [mutate, write],
  )

  return {
    vitals,
    projected: projectVitals(sheet, vitals),
    effects,
    actions,
    loading: !ready,
    busy: busy || error !== null,
    error,
  }
}
