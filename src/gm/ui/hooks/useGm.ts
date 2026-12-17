// GM data hooks: activity log, session notes, active encounter, encounter presets, and live PC vitals.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'

import type { RosterEntry, Sheet, Vitals } from '../../../characterModel'
import type { ActivityEntry, SessionNoteRow } from '../../../platform'
import type { EncounterState } from '../../store/encounter'
import {
  deleteEncounterPreset,
  ENCOUNTER_PRESETS_FOLDER,
  upsertEncounterPreset,
  type EncounterPreset,
  type PresetCombatant,
} from '../../store/encounterPresets'
import { dayKey, touchesFolder } from '../../../platform'
import { emptyEncounter } from '../../store/encounter'
import { useCharacters } from '../../../characters/host'
import { useGmStores } from '../context'
import { usePlatform, useVaultGeneration } from '../../../platform/host'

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
 * `useRoster` and `useVitals`.
 */

export interface GmLogState {
  entries: ActivityEntry[]
  days: string[]
  today: string
  loading: boolean
  append: (entry: { kind: ActivityEntry['kind']; text: string; character?: string | null }) => void
}

export function useActivityLog(limitDays = 14): GmLogState {
  const { activity, activeCampaignId } = usePlatform()
  const generation = useVaultGeneration({ includeLog: true })
  const [loaded, setLoaded] = useState<{ key: string; entries: ActivityEntry[] } | null>(null)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      const entries = await activity.recent(campaign, limitDays)
      if (!cancelled) setLoaded({ key, entries })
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
        new Notice(`Could not write "${entry.text}" to the log: ${(error as Error).message}`)
      })
    },
    [activeCampaignId, activity],
  )

  const ready = activeCampaignId === null || loaded?.key === key
  return {
    entries: activeCampaignId === null ? [] : (loaded?.entries ?? []),
    days: activeCampaignId === null ? [] : activity.days(activeCampaignId),
    today: dayKey(new Date()),
    loading: !ready,
    append,
  }
}

export interface GmSessionsState {
  sessions: SessionNoteRow[]
  create: (title?: string, session?: number | null) => Promise<string | null>
}

export function useSessions(): GmSessionsState {
  const { activity, activeCampaignId } = usePlatform()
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
  loading: boolean
  busy: boolean
  /** Apply a pure transform from `gm/store/encounter.ts` and write it. */
  update: (transform: (state: EncounterState) => EncounterState) => Promise<boolean>
}

export function useEncounter(): GmEncounterState {
  const { activeCampaignId } = usePlatform()
  const { encounters } = useGmStores()
  const generation = useVaultGeneration()
  const [loaded, setLoaded] = useState<{ key: string; value: EncounterState } | null>(null)
  const [busy, setBusy] = useState(false)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      const value = await encounters.read(campaign)
      if (!cancelled) setLoaded({ key, value })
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
        setLoaded({ key, value: next })
        return true
      } catch (error) {
        new Notice(`Could not update the encounter: ${(error as Error).message}`)
        return false
      } finally {
        setBusy(false)
      }
    },
    [activeCampaignId, busy, encounters, key],
  )

  const ready = activeCampaignId === null || loaded?.key === key
  return {
    encounter: (activeCampaignId === null ? null : loaded?.value) ?? emptyEncounter(),
    loading: !ready,
    busy,
    update,
  }
}

export interface GmEncounterPresetsState {
  presets: EncounterPreset[]
  loading: boolean
  busy: boolean
  savePreset: (name: string, combatants: readonly PresetCombatant[]) => Promise<void>
  removePreset: (id: string) => Promise<void>
}

export function useEncounterPresets(): GmEncounterPresetsState {
  const { activeCampaignId } = usePlatform()
  const { encounters } = useGmStores()
  // Exclude `log/` and only re-read when the presets folder itself is touched.
  const generation = useVaultGeneration({
    match: path => !path.startsWith('log/') && touchesFolder(ENCOUNTER_PRESETS_FOLDER, path),
  })
  const [loaded, setLoaded] = useState<{ key: string; value: EncounterPreset[] } | null>(null)
  const [busy, setBusy] = useState(false)

  const key = `${activeCampaignId ?? ''}:${generation}`

  useEffect(() => {
    if (!activeCampaignId) return
    const campaign = activeCampaignId
    let cancelled = false
    async function run() {
      const value = await encounters.readPresets(campaign)
      if (!cancelled) setLoaded({ key, value })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [activeCampaignId, key, encounters])

  const savePreset = useCallback(
    async (name: string, combatants: readonly PresetCombatant[]) => {
      if (!activeCampaignId || busy) return
      setBusy(true)
      try {
        const next = await encounters.mutatePresets(activeCampaignId, list =>
          upsertEncounterPreset(list, name, combatants),
        )
        setLoaded({ key, value: next })
      } catch (error) {
        new Notice(`Could not save encounter preset: ${(error as Error).message}`)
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
        setLoaded({ key, value: next })
      } catch (error) {
        new Notice(`Could not delete encounter preset: ${(error as Error).message}`)
      } finally {
        setBusy(false)
      }
    },
    [activeCampaignId, busy, encounters, key],
  )

  const ready = activeCampaignId === null || loaded?.key === key
  return {
    presets: activeCampaignId === null ? [] : (loaded?.value ?? []),
    loading: !ready,
    busy,
    savePreset,
    removePreset,
  }
}

export interface EncounterVitalsState {
  byPath: Readonly<Record<string, Vitals>>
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
  const generation = useVaultGeneration()
  const [loaded, setLoaded] = useState<{ key: string; byPath: Record<string, Vitals> } | null>(null)
  const [busy, setBusy] = useState(false)

  const paths = entries.map(e => e.path).join('|')
  const key = `${paths}:${generation}`

  useEffect(() => {
    if (entries.length === 0) return
    let cancelled = false
    async function run() {
      const byPath: Record<string, Vitals> = {}
      for (const entry of entries) {
        byPath[entry.path] = await vitalsStore.read(entry.path)
      }
      if (!cancelled) setLoaded({ key, byPath })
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
        }))
        return next
      } catch (error) {
        new Notice(`Could not update ${entry.name}: ${(error as Error).message}`)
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
    loading: !ready,
    busy,
    mutate,
  }
}
