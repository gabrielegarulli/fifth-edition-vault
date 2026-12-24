import { useEffect, useState } from 'react'

import type { RosterEntry } from '../../../characterModel'
import { useCompendium } from '../../../compendium/host'
import { useCharacters } from '../context'
import { normaliseFolder, reasonOf, reported, touchesFolder } from '../../../platform'
import { useCatalogRows, useVaultGeneration } from '../../../platform/host'
import { useOptionalCampaignHost } from '../../../campaign/host'

/**
 * The party — every character note in the vault, with its sheet read.
 *
 * **Asynchronous, unlike every catalog list.** A catalog row comes out of
 * frontmatter Obsidian has already parsed, so `list()` is synchronous and there
 * is no loading state anywhere in the plugin. A character's sheet is in the
 * note *body*, so this is one `cachedRead` per character — affordable because a
 * party is five notes, and the reason `useDetail` is no longer the only
 * asynchronous read here.
 *
 * `loading` is **derived from which vault generation the stored response
 * belongs to**, the same shape `useDetail` uses and for the same reason: a
 * separate boolean has to be set true, set false and reset on every path out,
 * and the path that gets forgotten leaves a spinner up forever. "The response
 * in hand is for an older vault" and "still loading" are one statement here.
 *
 * Re-reads on every vault change, which is the signal for an import, a re-sync
 * and a hand-edit alike — and is already coalesced over 250ms, so a re-sync of
 * six characters does not re-read six times.
 *
 * A note that cannot be read is an entry with an `error`, so the rest of the
 * party still loads. `error` here is the roster itself failing, and `loading`
 * stays true with it, as `useDetail`'s does (MYDND-459).
 */
export interface RosterState {
  entries: RosterEntry[]
  loading: boolean
  error: string | null
}

export function useRoster(): RosterState {
  const { roster } = useCharacters()
  const generation = useVaultGeneration()
  const [loaded, setLoaded] = useState<{ key: number; value: RosterEntry[]; error: string | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    // A local async function rather than an async effect: an effect must return
    // its cleanup, and an async one returns a promise React cannot call.
    async function run() {
      try {
        const value = await roster.entries()
        if (!cancelled) setLoaded({ key: generation, value, error: null })
      } catch (err) {
        if (cancelled) return
        const error = reported('SX23HU', `Could not read the characters: ${reasonOf(err)}`, err)
        setLoaded(prev => ({ key: generation, value: prev?.value ?? [], error }))
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [roster, generation])

  const answered = loaded?.key === generation
  const error = answered ? loaded.error : null
  return {
    // The previous generation's roster is kept on screen while the next one
    // loads. Blanking it would flash the whole party away on every keystroke in
    // an unrelated note.
    entries: loaded?.value ?? [],
    loading: !answered || error !== null,
    error,
  }
}

export interface CharacterEntryState {
  entry: RosterEntry | null
  loading: boolean
  error: string | null
}

/**
 * One character's entry by note path, without reading or projecting the rest
 * of the party (MYDND-339).
 *
 * A vault with 20+ character notes otherwise re-parses and runs
 * `deriveCharacterSheet` for every character on every slot spend or HP change
 * while a sheet is open inside an Atlas card. Re-reads only when this note,
 * an item catalog note, or a campaign note changes.
 */
export function useCharacterEntry(notePath: string | null): CharacterEntryState {
  const { roster } = useCharacters()
  const compendium = useCompendium()
  const platform = useOptionalCampaignHost()
  const generation = useVaultGeneration({
    match: path => {
      if (notePath && path === notePath) return true
      if (compendium.items.watchesPath?.(path)) return true
      if (compendium.magicItems.watchesPath?.(path)) return true
      const campaigns = platform?.campaigns.folder() ?? ''
      return normaliseFolder(campaigns) !== '' && touchesFolder(campaigns, path)
    },
  })
  const [loaded, setLoaded] = useState<{ key: string; value: RosterEntry | null; error: string | null } | null>(null)
  const key = `${notePath ?? ''}:${generation}`

  useEffect(() => {
    if (!notePath) return
    const path = notePath
    let cancelled = false
    async function run() {
      try {
        const value = roster.entry
          ? await roster.entry(path)
          : ((await roster.entries()).find(e => e.path === path) ?? null)
        if (!cancelled) setLoaded({ key, value, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ key, value: null, error: reported('N6EHYM', `Could not read ${path}: ${reasonOf(err)}`, err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [roster, notePath, key])

  const answered = notePath === null || loaded?.key === key
  const error = notePath !== null && loaded?.key === key ? loaded.error : null
  return {
    entry: notePath === null ? null : (loaded?.value ?? null),
    loading: !answered || error !== null,
    error,
  }
}

/** Synchronous frontmatter-only party list (`{ path, name }`) for recipient pickers. */
export function useRosterList(): { path: string; name: string; ddbId: string; synced: string | null }[] {
  const { roster } = useCharacters()
  return useCatalogRows(() => roster.list())
}
