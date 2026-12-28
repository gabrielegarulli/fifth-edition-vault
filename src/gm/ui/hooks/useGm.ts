// GM data hooks: activity log, session notes, active encounter, encounter presets, and live PC vitals.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'

import type { RosterEntry, Sheet, Vitals } from '../../../characterModel'
import type { EncounterState } from '../../store/encounter'
import {
  deleteEncounterPreset,
  ENCOUNTER_PRESETS_FOLDER,
  upsertEncounterPreset,
  type EncounterPreset,
  type PresetCombatant,
} from '../../store/encounterPresets'
import { reasonOf, reported, touchesFolder } from '../../../platform'
import { emptyEncounter, ENCOUNTERS_FOLDER } from '../../store/encounter'
import { logRefusal } from '../../model/logRefusal'
import { useCharacters } from '../../../characters/host'
import { useGmStores } from '../context'
import { useVaultGeneration } from '../../../platform/host'
import { type ActivityEntry, type LoggedEntry, logDay, type SessionNoteRow } from '../../../campaign'
import { useCampaignHost } from '../../../campaign/host'

/**
 * The GM surfaces' data, keyed by the active campaign.
 *
 * **Everything here waits for a campaign**, which is the one trap
 * `docs/lessons/gm-and-session.md` names in the web app: anything keyed by the
 * active campaign that does not wait mounts under a `'none'` key and then never
 * re-reads. There is no `campaignsLoaded` flag here because campaigns come out
 * of `metadataCache` synchronously — but `activeCampaignId` can still be `null`
 * when nobody has chosen one, and that is the case every hook below returns
 * empty for *and says so*, rather than inventing a campaign.
 *
 * Loading is derived from the vault generation, the same shape as `useDetail`,
 * `useRoster` and `useVitals`, and so is a failed read: `error` says it, and
 * `loading` stays true with nothing to show (MYDND-459).
 */

export interface GmLogState {
  entries: LoggedEntry[]
  days: string[]
  today: string
  loading: boolean
  error: string | null
  append: (entry: { kind: ActivityEntry['kind']; text: string; character?: string | null }) => void
}

export function useActivityLog(limitDays = 14): GmLogState {
  const { activity, activeCampaignId } = useCampaignHost()
  const generation = useVaultGeneration({ includeLog: true })
  const [loaded, setLoaded] = useState<{ key: string; entries: LoggedEntry[]; error: string | null } | null>(null)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      try {
        const entries = await activity.recent(campaign, limitDays)
        if (!cancelled) setLoaded({ key, entries, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ key, entries: [], error: reported('ZN59AM', `Could not read the log: ${reasonOf(err)}`, err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [activeCampaignId, key, activity, limitDays])

  const append = useCallback(
    (entry: { kind: ActivityEntry['kind']; text: string; character?: string | null }) => {
      if (!activeCampaignId) return
      // The Log page has cleared its box by now, so a failure names the line
      // rather than losing it without a word (MYDND-376).
      activity.append(activeCampaignId, entry).catch((error: unknown) => {
        new Notice(reported('NTNE4V', logRefusal(entry.text, error), error))
      })
    },
    [activeCampaignId, activity],
  )

  const answered = activeCampaignId === null || loaded?.key === key
  const error = activeCampaignId !== null && loaded?.key === key ? loaded.error : null
  return {
    entries: activeCampaignId === null ? [] : (loaded?.entries ?? []),
    days: activeCampaignId === null ? [] : activity.days(activeCampaignId),
    today: logDay(new Date()),
    loading: !answered || error !== null,
    error,
    append,
  }
}

export interface GmSessionsState {
  sessions: SessionNoteRow[]
  create: (title?: string, session?: number | null) => Promise<string | null>
}

export function useSessions(): GmSessionsState {
  const { activity, activeCampaignId } = useCampaignHost()
  const generation = useVaultGeneration({ match: path => touchesFolder(activity.sessionsFolder(), path) })

  // Synchronous — session notes are listed from frontmatter, so this costs no
  // file I/O and needs no loading state. Memoised per vault generation, because
  // `sessions()` walks the folder and a render must not.
  const sessions = useMemo(
    () => activity.sessions(activeCampaignId),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `generation` is the cache key
    [activity, activeCampaignId, generation],
  )

  const create = useCallback(
    async (title?: string, session?: number | null) =>
      activity.createSession({ campaignId: activeCampaignId, title, session }),
    [activity, activeCampaignId],
  )

  return { sessions, create }
}

export interface GmEncounterState {
  encounter: EncounterState
  /** No encounter in hand. False once one was read, so a later failed read leaves it up beside `error`. */
  loading: boolean
  error: string | null
  busy: boolean
  /** Apply a pure transform from `gm/store/encounter.ts` and write it. */
  update: (transform: (state: EncounterState) => EncounterState) => Promise<boolean>
}

export function useEncounter(): GmEncounterState {
  const { activeCampaignId } = useCampaignHost()
  const { encounters } = useGmStores()
  // The encounter's own note, not every change in the vault (MYDND-465).
  const generation = useVaultGeneration({ match: path => touchesFolder(ENCOUNTERS_FOLDER, path) })
  const [loaded, setLoaded] = useState<{ campaign: string; value: EncounterState | null; error: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      try {
        const value = await encounters.read(campaign)
        if (!cancelled) setLoaded({ campaign, value, error: null })
      } catch (err) {
        if (cancelled) return
        const error = reported('PKFG8X', `Could not read the encounter: ${reasonOf(err)}`, err)
        setLoaded(prev => ({ campaign, value: prev?.campaign === campaign ? prev.value : null, error }))
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [activeCampaignId, key, encounters])

  const update = useCallback(
    async (transform: (s: EncounterState) => EncounterState): Promise<boolean> => {
      if (!activeCampaignId || busy) return false
      setBusy(true)
      try {
        const next = await encounters.mutate(activeCampaignId, transform)
        setLoaded({ campaign: activeCampaignId, value: next, error: null })
        return true
      } catch (error) {
        new Notice(reported('X3F6MP', `Could not update the encounter: ${reasonOf(error)}`, error))
        return false
      } finally {
        setBusy(false)
      }
    },
    [activeCampaignId, busy, encounters],
  )

  // Loading is this campaign's first read, not every one after it (MYDND-404).
  // Each write changes the vault, which reads the note again; calling that
  // loading too took the whole turn order down and rebuilt it, and dropped the
  // focus out of whichever row the GM was in.
  const own = activeCampaignId !== null && loaded?.campaign === activeCampaignId ? loaded : null
  return {
    encounter: own?.value ?? emptyEncounter(),
    loading: activeCampaignId !== null && !own?.value,
    error: own?.error ?? null,
    busy,
    update,
  }
}

/** One array, so a hook with nothing to say does not hand its reader a new list each render. */
const NO_PRESETS: EncounterPreset[] = []

export interface GmEncounterPresetsState {
  presets: EncounterPreset[]
  loading: boolean
  error: string | null
  busy: boolean
  /** Whether it was saved: a refusal has said why, and the caller keeps the name (MYDND-462). */
  savePreset: (name: string, combatants: readonly PresetCombatant[]) => Promise<boolean>
  removePreset: (id: string) => Promise<void>
}

/**
 * The active campaign's saved encounters. **`enabled` false reads nothing**: the
 * vault search is on every page, and asks only once a query is typed (MYDND-425).
 */
export function useEncounterPresets(enabled = true): GmEncounterPresetsState {
  const { activeCampaignId } = useCampaignHost()
  const { encounters } = useGmStores()
  // Exclude `log/` and only re-read when the presets folder itself is touched.
  const generation = useVaultGeneration({
    match: path => !path.startsWith('log/') && touchesFolder(ENCOUNTER_PRESETS_FOLDER, path),
  })
  const [loaded, setLoaded] = useState<{ campaign: string; key: string; value: EncounterPreset[]; error: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!enabled || !activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      try {
        const value = await encounters.readPresets(campaign)
        if (!cancelled) setLoaded({ campaign, key, value, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ campaign, key, value: NO_PRESETS, error: reported('RJVX2K', `Could not read the saved encounters: ${reasonOf(err)}`, err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [enabled, activeCampaignId, key, encounters])

  const savePreset = useCallback(
    async (name: string, combatants: readonly PresetCombatant[]): Promise<boolean> => {
      if (!activeCampaignId || busy) return false
      setBusy(true)
      try {
        const next = await encounters.mutatePresets(activeCampaignId, list =>
          upsertEncounterPreset(list, name, combatants),
        )
        setLoaded({ campaign: activeCampaignId, key, value: next, error: null })
        return true
      } catch (error) {
        new Notice(reported('CAXR78', `Could not save encounter preset: ${reasonOf(error)}`, error))
        return false
      } finally {
        setBusy(false)
      }
    },
    [activeCampaignId, busy, encounters, key],
  )

  const removePreset = useCallback(
    async (id: string) => {
      if (!activeCampaignId || busy) return
      setBusy(true)
      try {
        const next = await encounters.mutatePresets(activeCampaignId, list => deleteEncounterPreset(list, id))
        setLoaded({ campaign: activeCampaignId, key, value: next, error: null })
      } catch (error) {
        new Notice(reported('AGVD9K', `Could not delete encounter preset: ${reasonOf(error)}`, error))
      } finally {
        setBusy(false)
      }
    },
    [activeCampaignId, busy, encounters, key],
  )

  const answered = activeCampaignId === null || loaded?.key === key
  const error = activeCampaignId !== null && loaded?.key === key ? loaded.error : null
  return {
    // Never another campaign's, while this one's are still being read.
    presets: loaded !== null && loaded.campaign === activeCampaignId ? loaded.value : NO_PRESETS,
    loading: !answered || error !== null,
    error,
    busy,
    savePreset,
    removePreset,
  }
}

/** A party's vitals by note, and why any of them could not be read. */
export interface PartyVitals {
  byPath: Record<string, Vitals>
  errors: Record<string, string>
}

/** Every character's vitals, one read each. One that fails is in `errors`, and the rest still load (MYDND-459). */
export async function readPartyVitals(
  store: { read: (path: string) => Promise<Vitals> },
  entries: readonly RosterEntry[],
): Promise<PartyVitals> {
  const out: PartyVitals = { byPath: {}, errors: {} }
  for (const entry of entries) {
    try {
      out.byPath[entry.path] = await store.read(entry.path)
    } catch (err) {
      out.errors[entry.path] = reported('S5VFA5', `Could not read ${entry.name}'s hit points: ${reasonOf(err)}`, err)
    }
  }
  return out
}

/** `errors` once `path` has been written, so read. */
export function without(errors: Readonly<Record<string, string>>, path: string): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).filter(([p]) => p !== path))
}

export interface EncounterVitalsState {
  byPath: Readonly<Record<string, Vitals>>
  /** Why a character's vitals could not be read, by note: one of them, not the party. */
  errors: Readonly<Record<string, string>>
  loading: boolean
  busy: boolean
  mutate: (
    entry: RosterEntry,
    transform: (vitals: Vitals, sheet: Sheet | null) => Vitals,
  ) => Promise<Vitals | null>
}

/**
 * Live `vault-vitals` for the roster entries on `/gm/encounter` (MYDND-309).
 *
 * Same read-and-update-on-write shape as `GmPartyPage`: reading each character's
 * vitals fence keeps PC rows synced with the sheet and Party page without
 * duplicating HP or conditions into the encounter note.
 */
export function useEncounterVitals(entries: readonly RosterEntry[]): EncounterVitalsState {
  const { vitals: vitalsStore } = useCharacters()
  // Only these characters' notes hold their vitals (MYDND-465).
  const generation = useVaultGeneration({ match: path => entries.some(e => e.path === path) })
  const [loaded, setLoaded] = useState<({ key: string } & PartyVitals) | null>(null)
  const [busy, setBusy] = useState(false)

  const paths = entries.map(e => e.path).join('|')
  const key = `${paths}:${generation}`

  useEffect(() => {
    if (entries.length === 0) return
    let cancelled = false
    async function run() {
      const read = await readPartyVitals(vitalsStore, entries)
      if (!cancelled) setLoaded({ key, ...read })
    }
    void run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` covers `entries`
  }, [key, vitalsStore])

  const mutate = useCallback(
    async (
      entry: RosterEntry,
      transform: (vitals: Vitals, sheet: Sheet | null) => Vitals,
    ): Promise<Vitals | null> => {
      if (busy) return null
      setBusy(true)
      try {
        const next = await vitalsStore.mutate(entry.path, (v, s) => transform(v, s ?? entry.sheet))
        setLoaded(prev => ({
          key: prev?.key ?? key,
          byPath: { ...(prev?.byPath ?? {}), [entry.path]: next },
          errors: without(prev?.errors ?? {}, entry.path),
        }))
        return next
      } catch (error) {
        new Notice(reported('5T57SS', `Could not update ${entry.name}: ${reasonOf(error)}`, error))
        return null
      } finally {
        setBusy(false)
      }
    },
    [busy, key, vitalsStore],
  )

  const ready = entries.length === 0 || loaded?.key === key
  return {
    byPath: entries.length === 0 ? {} : (loaded?.byPath ?? {}),
    errors: entries.length === 0 ? {} : (loaded?.errors ?? {}),
    loading: !ready,
    busy,
    mutate,
  }
}
