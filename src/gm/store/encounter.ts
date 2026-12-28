// The active encounter store (`encounters/<campaign>.md`) and pure combatant transforms.

import {
  addCombatants,
  EMPTY_ENCOUNTER,
  makeCombatant,
} from '@vault/derive/combatant.js'
import { timerUntil } from '@vault/derive/encounterTimers.js'
import {
  applyDamage,
  applyHealing,
  nextTurn,
  previousTurn,
  removeCombatant,
  placeCombatant,
  repositionCombatant,
  sortCombatants,
  swapCombatants,
} from '@vault/derive/initiative.js'

import { cannotConcentrate, endsConcentration } from '../../characterModel'
import {
  extractFence,
  fromYaml,
  mappingForWrite,
  mappingListForWrite,
  parseNote,
  readFenceForWrite,
  serialiseNote,
  setFence,
} from '../../platform'
import type { StateVault } from '../../platform'
import {
  mutateCampaignPresets,
  readCampaignPresets,
  type EncounterPreset,
} from './encounterPresets'

/**
 * The encounter — one note per campaign, replaced in place.
 *
 * ## It decides nothing
 *
 * Every rule is `@vault/derive`'s: `makeCombatant` normalises a row,
 * `addCombatants` deduplicates, `sortCombatants` is the turn order,
 * `nextTurn`/`previousTurn` walk it, `removeCombatant` keeps the pointer
 * straight when the active combatant dies. This module is storage, and if
 * something here starts looking like a rule it belongs upstream.
 *
 * ## One note, overwritten — not a note per encounter
 *
 * The opposite choice from the harvest log, and for the opposite reason. A
 * harvest is a *record*: it happened, and the point is to still have it in six
 * months. An encounter is *working state* — a pointer into a turn order that is
 * meaningless once the fight ends — so a note per encounter would be a folder
 * filling with half-finished initiative lists nobody will read.
 *
 * What is worth keeping about a fight goes in the activity log, which is where
 * `/gm/log` reads it from.
 *
 * ## `publicCombatant` is not used, and that is the single-player decision
 *
 * It exists to strip a monster's hit points before players see them. With one
 * seat there is nobody to hide them from, so the GM view is the only view. It is
 * still the right place to ask the question, so nothing here reimplements it —
 * and if Atlas ever ships an online mode, that is the function to reach for.
 */

export const ENCOUNTERS_FOLDER = 'encounters'
export const ENCOUNTER_FENCE = 'vault-encounter'

/** How long something on a row still lasts (MYDND-509); the rules are `encounterTimers.js`'s. */
export interface EncounterTimer {
  id: string
  what: string
  /** The combatant whose turn it is counted on. */
  by: string
  at: 'start' | 'end'
  /** The round it ends in. */
  until: number
}

export interface NewTimer extends Pick<EncounterTimer, 'what' | 'by' | 'at'> {
  /** How many of `by`'s turns from now. */
  turns: number
}

/** A monster's legendary actions and resistances (MYDND-509). */
export interface LegendaryPools {
  actions: number
  lairActions: number
  resistances: number
  lairResistances: number
  lair: boolean
  actionsUsed: number
  /** Spent before its turn gave the actions back, so Back can put it back. */
  actionsBefore: number
  resistancesUsed: number
}

export interface Combatant {
  id: string
  name: string
  kind: 'pc' | 'monster' | 'other'
  characterId: string | null
  monsterId: string | null
  tokenId: string | null
  scaledCr: number | null
  initiative: number | null
  dexMod: number
  hp: number
  maxHp: number
  tempHp: number
  ac: number | null
  conditions: string[]
  concentration: string | null
  /** Disadvantage on Initiative (MYDND-404); absent in an older note, which reads as false. */
  surprised: boolean
  /** Both absent in an older note, which reads as none. */
  timers: EncounterTimer[]
  legendary: LegendaryPools | null
  imageUrl: string | null
}

export interface EncounterState {
  combatants: Combatant[]
  turnIndex: number
  round: number
  started: boolean
}

export interface EncounterStore {
  read(campaignId: string): Promise<EncounterState>
  /** Apply a pure transform and write it. One mutation, one file write. */
  mutate(campaignId: string, transform: (state: EncounterState) => EncounterState): Promise<EncounterState>
  /** Read saved encounter presets for this campaign (`encounters/presets/<campaign>.md`). */
  readPresets(campaignId: string): Promise<EncounterPreset[]>
  /** Apply a pure transform to this campaign's saved presets. One mutation, one file write. */
  mutatePresets(
    campaignId: string,
    transform: (presets: EncounterPreset[]) => EncounterPreset[],
  ): Promise<EncounterPreset[]>
}

export const emptyEncounter = (): EncounterState => ({
  ...EMPTY_ENCOUNTER,
  combatants: [],
})

/**
 * Read an encounter fence.
 *
 * **A reader degrades.** A malformed fence is an empty encounter rather than an
 * exception: a tracker that refuses to open mid-fight is worse than one that has
 * forgotten the order, and the GM can re-add the party in two clicks.
 */
export function parseEncounter(text: string | null | undefined): EncounterState {
  if (!text) return emptyEncounter()
  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch {
    return emptyEncounter()
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyEncounter()

  const raw = parsed as Record<string, unknown>
  const list: unknown[] = Array.isArray(raw.combatants) ? raw.combatants : []
  // Through `makeCombatant`, so every field is present even when null — the
  // reason that function exists, and what stops every reader guarding each key.
  const combatants = list.map(c => makeCombatant(c ?? {}))
  const round = Number(raw.round)
  const turnIndex = Number(raw.turn_index ?? raw.turnIndex)

  return {
    combatants,
    // Clamped to the list, because a pointer past the end is how a tracker
    // shows nobody's turn and gives no way back.
    turnIndex:
      Number.isFinite(turnIndex) && combatants.length > 0
        ? Math.max(0, Math.min(combatants.length - 1, Math.floor(turnIndex)))
        : 0,
    round: Number.isFinite(round) && round > 0 ? Math.floor(round) : 1,
    started: raw.started === true,
  }
}

export function serialiseEncounter(state: EncounterState): Record<string, unknown> {
  return {
    round: state.round,
    turn_index: state.turnIndex,
    started: state.started,
    combatants: state.combatants.map(c => ({ ...c })),
  }
}

/** The encounter, for the reader. **Never inside a write**: see `extractEncounterForWrite`. */
export function extractEncounterFromNote(markdown: string): EncounterState {
  return parseEncounter(extractFence(markdown, ENCOUNTER_FENCE))
}

/**
 * The encounter, for the write that replaces it: refuses what `parseEncounter`
 * degrades (ADR 0003 rule 2, MYDND-369).
 *
 * Throws when the fence is not YAML, is not a set of keys, or has `combatants`
 * that is not a list of mappings. The reader opens those as an empty fight, or
 * a bare `-` as a blank combatant, and the GM's next click would save that over
 * the fight. Absent is an empty encounter.
 */
export function extractEncounterForWrite(markdown: string, where?: string): EncounterState {
  const raw = readFenceForWrite(markdown, ENCOUNTER_FENCE, where)
  if (raw === null) return parseEncounter(null)
  const root = mappingForWrite(raw, ENCOUNTER_FENCE, 'the block', where)
  mappingListForWrite(root?.combatants, ENCOUNTER_FENCE, '`combatants`', where)
  return parseEncounter(extractFence(markdown, ENCOUNTER_FENCE))
}

export function createEncounters(vault: StateVault): EncounterStore {
  const pathFor = (campaignId: string): string => `${ENCOUNTERS_FOLDER}/${campaignId}.md`

  const read = async (campaignId: string): Promise<EncounterState> => {
    const markdown = await vault.read(pathFor(campaignId))
    return extractEncounterFromNote(markdown ?? '')
  }

  const mutate = async (
    campaignId: string,
    transform: (state: EncounterState) => EncounterState,
  ): Promise<EncounterState> => {
    let result: EncounterState | null = null
    await vault.write(pathFor(campaignId), markdown => {
      const next = transform(extractEncounterForWrite(markdown, pathFor(campaignId)))
      result = next
      const doc = parseNote(markdown)
      return serialiseNote({
        frontmatter: {
          ...doc.frontmatter,
          title: campaignId,
          campaign: campaignId,
          // Flat and filterable, so a Base can answer "is a fight running" from
          // frontmatter alone, with no fence parsing.
          round: next.round,
          started: next.started,
          combatant_count: next.combatants.length,
        },
        body: setFence(doc.body, ENCOUNTER_FENCE, serialiseEncounter(next)),
      })
    })
    if (result === null) throw new Error(`Nothing was written to ${pathFor(campaignId)}`)
    return result
  }

  return {
    read,
    mutate,
    readPresets: campaignId => readCampaignPresets(vault, campaignId),
    mutatePresets: (campaignId, transform) => mutateCampaignPresets(vault, campaignId, transform),
  }
}

// ---------------------------------------------------------------------------
// The transforms. All pure, all over `@vault/derive`'s rules.
// ---------------------------------------------------------------------------

/**
 * Add combatants. Before Start they are appended (Start sorts); once the fight
 * is under way each joiner takes its place by initiative and the acting
 * combatant keeps the turn (MYDND-378), so a monster that rolls 19 in round 3
 * no longer acts after everyone.
 */
export function addToEncounter(state: EncounterState, incoming: Partial<Combatant>[]): EncounterState {
  const all = addCombatants(state.combatants, incoming) as Combatant[]
  if (!state.started) return { ...state, combatants: all }
  // `addCombatants` keeps the existing rows and appends the new ones.
  let placed = { combatants: state.combatants, turnIndex: state.turnIndex }
  for (const joiner of all.slice(state.combatants.length)) {
    placed = placeCombatant(placed.combatants, joiner, placed.turnIndex)
  }
  return { ...state, combatants: placed.combatants, turnIndex: placed.turnIndex }
}

export function removeFromEncounter(state: EncounterState, id: string): EncounterState {
  // `removeCombatant` returns the corrected pointer as well as the list, which
  // is the whole reason not to splice the array here: removing the combatant
  // whose turn it is has to move the pointer, and removing one *before* them has
  // to move it too, by one, or the turn silently jumps.
  const next = removeCombatant(state.combatants, id, state.turnIndex)
  const round = state.started && next.newRound ? state.round + 1 : state.round
  const after = { ...state, combatants: next.combatants, turnIndex: next.turnIndex, round }
  // The acting combatant gone, the next one's turn starts here and not on Next.
  return state.started && state.combatants[state.turnIndex]?.id === id ? beginTurn(after) : after
}

/**
 * Set one initiative. Once the fight is under way the row moves to its new
 * place and the acting combatant keeps the turn, even when it is their own
 * number that changed (MYDND-378).
 */
export function setInitiative(state: EncounterState, id: string, initiative: number | null): EncounterState {
  const combatants = state.combatants.map(c => (c.id === id ? { ...c, initiative } : c))
  if (!state.started) return { ...state, combatants }
  const moved = repositionCombatant(combatants, id, state.turnIndex)
  return { ...state, combatants: moved.combatants, turnIndex: moved.turnIndex }
}

/** Two combatants trade places and numbers; whoever is in the acting slot now acts (MYDND-404). */
export function swapInitiative(state: EncounterState, id: string, otherId: string): EncounterState {
  return { ...state, combatants: swapCombatants(state.combatants, id, otherId) }
}

/** Mark one combatant surprised, or not. It changes the next roll, never a number already rolled. */
export function setSurprised(state: EncounterState, id: string, surprised: boolean): EncounterState {
  return { ...state, combatants: state.combatants.map(c => (c.id === id ? { ...c, surprised } : c)) }
}

export function setCombatantHp(state: EncounterState, id: string, hp: number): EncounterState {
  if (!Number.isFinite(hp)) return state
  return {
    ...state,
    combatants: state.combatants.map(c => {
      if (c.id !== id) return c
      const nextHp = Math.max(0, Math.min(c.maxHp > 0 ? c.maxHp : Math.floor(hp), Math.floor(hp)))
      return {
        ...c,
        hp: nextHp,
        // Dropping to 0 HP makes a creature Incapacitated, ending concentration outright (no save).
        concentration: c.maxHp > 0 && nextHp <= 0 ? null : c.concentration,
      }
    }),
  }
}

export function damageCombatant(state: EncounterState, id: string, amount: number): EncounterState {
  const n = Number.isFinite(amount) ? Math.floor(amount) : 0
  if (n <= 0) return state
  return {
    ...state,
    combatants: state.combatants.map(c => {
      if (c.id !== id) return c
      const damaged = applyDamage(c, n)
      return {
        ...damaged,
        concentration: damaged.maxHp > 0 && damaged.hp <= 0 ? null : damaged.concentration,
      }
    }),
  }
}

export function healCombatant(state: EncounterState, id: string, amount: number): EncounterState {
  const n = Number.isFinite(amount) ? Math.floor(amount) : 0
  if (n <= 0) return state
  return {
    ...state,
    combatants: state.combatants.map(c => (c.id === id ? applyHealing(c, n) : c)),
  }
}

export function toggleCombatantCondition(
  state: EncounterState,
  id: string,
  condition: string,
  on?: boolean,
): EncounterState {
  const name = condition.trim()
  if (!name) return state
  const key = name.toLowerCase()
  return {
    ...state,
    combatants: state.combatants.map(c => {
      if (c.id !== id) return c
      const has = c.conditions.some(x => x.toLowerCase() === key)
      const want = on ?? !has
      const without = c.conditions.filter(x => x.toLowerCase() !== key)
      const next = { ...c, conditions: want ? [...without, name] : without }
      // Incapacitated and its kin end Concentration, as a PC's vitals do (MYDND-393).
      return want && endsConcentration(name) ? { ...next, concentration: null } : next
    }),
  }
}

export function setCombatantConcentration(
  state: EncounterState,
  id: string,
  spell: string | null,
): EncounterState {
  const trimmed = typeof spell === 'string' ? spell.trim() : ''
  const next = trimmed === '' ? null : trimmed
  return {
    ...state,
    combatants: state.combatants.map(c => {
      if (c.id !== id) return c
      // As a PC's vitals refuse it (MYDND-501). Ending it is never refused.
      if (next !== null && cannotConcentrate(c.conditions, c.maxHp > 0 && c.hp <= 0)) return c
      return { ...c, concentration: next }
    }),
  }
}

/**
 * Rescale one monster combatant in place (MYDND-301).
 *
 * Preserves damage already taken when hurt (`maxHp - hp`), sets full HP when
 * unhurt, updates `dexMod` for future rolls, and leaves already-rolled
 * `initiative` untouched so combat order does not jump unexpectedly.
 */
export function rescaleCombatant(
  state: EncounterState,
  id: string,
  patch: {
    scaledCr: number | null
    name: string
    maxHp: number | null
    ac: number | null
    dexMod: number | null
  },
): EncounterState {
  return {
    ...state,
    combatants: state.combatants.map(c => {
      if (c.id !== id) return c
      const scaledMax =
        patch.maxHp !== null && Number.isFinite(patch.maxHp) && patch.maxHp > 0 ? Math.floor(patch.maxHp) : null
      const damageTaken = c.maxHp > 0 ? Math.max(0, c.maxHp - c.hp) : 0
      const nextMaxHp = scaledMax ?? c.maxHp
      const nextHp = scaledMax !== null ? Math.max(0, nextMaxHp - damageTaken) : c.hp
      return {
        ...c,
        scaledCr: patch.scaledCr,
        name: patch.name,
        hp: nextHp,
        maxHp: nextMaxHp,
        ac: patch.ac !== null && Number.isFinite(patch.ac) ? patch.ac : c.ac,
        dexMod: patch.dexMod !== null && Number.isFinite(patch.dexMod) ? patch.dexMod : c.dexMod,
      }
    }),
  }
}

/** Put a timer on one row, counted from where the fight is now (MYDND-509). */
export function addTimer(state: EncounterState, id: string, { what, by, at, turns }: NewTimer): EncounterState {
  const name = what.trim()
  if (!name || !Number.isFinite(turns) || turns < 1 || !state.combatants.some(c => c.id === by)) return state
  const timer: EncounterTimer = {
    id: `t:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    what: name,
    by,
    at,
    until: timerUntil(state, by, turns),
  }
  return { ...state, combatants: state.combatants.map(c => (c.id === id ? { ...c, timers: [...c.timers, timer] } : c)) }
}

/** Take timers off one row: one by its id, or every one on a name that has just ended. */
export function dropTimers(state: EncounterState, id: string, which: { timer: string } | { what: string }): EncounterState {
  const gone = (t: EncounterTimer): boolean =>
    'timer' in which ? t.id === which.timer : t.what.toLowerCase() === which.what.trim().toLowerCase()
  return { ...state, combatants: state.combatants.map(c => (c.id === id ? { ...c, timers: c.timers.filter(t => !gone(t)) } : c)) }
}

export function changeLegendary(state: EncounterState, id: string, change: (l: LegendaryPools) => LegendaryPools): EncounterState {
  return {
    ...state,
    combatants: state.combatants.map(c => (c.id === id && c.legendary ? { ...c, legendary: change(c.legendary) } : c)),
  }
}

/** "Regains all expended uses at the start of each of its turns." */
function beginTurn(state: EncounterState): EncounterState {
  const acting = state.combatants[state.turnIndex]
  if (!acting?.legendary) return state
  return changeLegendary(state, acting.id, l => ({ ...l, actionsUsed: 0, actionsBefore: l.actionsUsed }))
}

/** Sort into turn order and start. Round 1, first combatant. */
export function startEncounter(state: EncounterState): EncounterState {
  return {
    ...state,
    combatants: sortCombatants(state.combatants),
    turnIndex: 0,
    round: 1,
    started: true,
  }
}

export function advanceTurn(state: EncounterState): EncounterState {
  if (state.combatants.length === 0) return state
  const next = nextTurn({ turnIndex: state.turnIndex, round: state.round, count: state.combatants.length })
  return beginTurn({ ...state, ...next })
}

export function rewindTurn(state: EncounterState): EncounterState {
  if (state.combatants.length === 0) return state
  // The turn being taken back gave its legendary actions back: spent again.
  const acting = state.combatants[state.turnIndex]
  const combatants = acting
    ? changeLegendary(state, acting.id, l => ({ ...l, actionsUsed: Math.max(l.actionsUsed, l.actionsBefore), actionsBefore: 0 })).combatants
    : state.combatants
  const next = previousTurn({
    turnIndex: state.turnIndex,
    round: state.round,
    count: state.combatants.length,
  })
  return { ...state, ...next, combatants }
}

/**
 * End the fight.
 *
 * **It clears the combatants.** An ended encounter that kept its list would be
 * indistinguishable from a paused one, and the next fight would start with the
 * last fight's goblins in it. What is worth keeping about the fight is in the
 * activity log by then.
 */
export function endEncounter(): EncounterState {
  return emptyEncounter()
}
