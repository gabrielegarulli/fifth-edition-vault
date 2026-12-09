// The vault search's state and keys (MYDND-334), shared by Home's spotlight
// and the bar's box; and the entries it searches, read only while it is in use.

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'

import type { Compendium } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useCharacters } from '../../characters/host'
import { useSessions } from '../../gm/host'
import { DESTINATIONS } from '../../platform'
import { useVaultGeneration } from '../../platform/host'
import {
  builderEntries,
  characterEntries,
  compendiumEntries,
  type CompendiumRows,
  pageEntries,
  sessionEntries,
} from '../model/entries'
import { NOTHING_APPLIES, type LinkUse } from '../model/appliedBy'
import { anchorOf, searchEntries, stepKind, type SearchEntry, type SearchKind } from '../model/search'
import { useAppliedByIndex } from './useAppliedBy'

const NO_ENTRIES: SearchEntry[] = []

/**
 * How long the search waits after the last key before it runs. The box shows
 * each key at once; the search, the entries' first read and the rows wait.
 */
export const SEARCH_DELAY_MS = 200

/** Every catalog's rows, as `compendiumEntries` takes them. Not in a render: memoise it. */
export function compendiumRows(compendium: Compendium): CompendiumRows {
  return {
    spells: compendium.spells.list(),
    monsters: compendium.monsters.list(),
    magicItems: compendium.magicItems.list(),
    items: compendium.items.list(),
    feats: compendium.feats.list(),
    classes: compendium.classes.list(),
    subclasses: compendium.subclasses.list(),
    species: compendium.species.list(),
    backgrounds: compendium.backgrounds.list(),
    conditions: compendium.conditions.list(),
    diseases: compendium.diseases.list(),
    optionalFeatures: compendium.optionalFeatures.list(),
    languages: compendium.languages.list(),
  }
}

/**
 * Everything the search finds. **`enabled` false reads nothing**: the bar is
 * on every page, and the roster reads a file per character, so the entries
 * are gathered only once a query is typed, and again only when the vault
 * changes while one is.
 */
export function useSearchEntries(enabled: boolean, builderKinds: readonly string[]): SearchEntry[] {
  const compendium = useCompendium()
  const { roster } = useCharacters()
  const { sessions } = useSessions()
  const generation = useVaultGeneration({ match: () => enabled })

  const rules = useMemo(
    () =>
      enabled
        ? compendiumEntries(compendiumRows(compendium))
        : NO_ENTRIES,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation is what makes list() answer differently
    [enabled, compendium, generation],
  )

  const [characters, setCharacters] = useState<{ key: number; value: SearchEntry[] } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    async function run() {
      const value = characterEntries(await roster.entries())
      if (!cancelled) setCharacters({ key: generation, value })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [enabled, roster, generation])

  const people = characters?.value ?? NO_ENTRIES
  return useMemo(
    () =>
      enabled
        ? [...rules, ...people, ...sessionEntries(sessions), ...pageEntries(DESTINATIONS), ...builderEntries(builderKinds)]
        : NO_ENTRIES,
    [enabled, rules, people, sessions, builderKinds],
  )
}

export interface VaultSearch {
  query: string
  setQuery(query: string): void
  /** The chip in force, `null` for All. */
  active: SearchKind | null
  pickKind(kind: SearchKind | null): void
  counts: { kind: SearchKind; count: number }[]
  /** Every result, before the list's limit. */
  total: number
  /** What the list draws: every result, uncapped. */
  shown: SearchEntry[]
  /** The text to highlight in each name. */
  text: string
  /** The condition or disease the query names; what links it follows the names. */
  anchor: SearchEntry | null
  /** What a row there because it links `anchor` does with it. */
  relations: ReadonlyMap<string, LinkUse>
  /** How many of the results (after the chip, before the limit) do each. */
  relationCounts: Record<LinkUse, number>
  /** `anchor`'s links are still being read. */
  linkedPending: boolean
  /** The box holds text the search has not run on yet: the list shows skeleton rows. */
  searching: boolean
  prefix: SearchKind | null
  typed: boolean
  selectedIndex: number
  selected: SearchEntry | null
  select(index: number): void
  /** The preview is open, on `selected`. */
  preview: boolean
  /** Opens the preview on a row, by mouse. */
  pick(index: number): void
  closePreview(): void
  clear(): void
  onKeyDown(evt: KeyboardEvent<HTMLInputElement>): void
}

/**
 * The search's state: the query, the type chip, the highlighted row and the
 * preview. The keys are the canvas's: ↑ ↓ move, Enter opens the preview and a
 * second Enter (or Ctrl+Enter at once) takes its main action, Alt+← → steps
 * the chips, Esc closes the preview, then `onEscape` (the bar closes), or
 * clears the box (Home).
 */
export function useVaultSearch({
  builderKinds,
  act,
  onEscape,
}: {
  /** The note builders' kinds, where the host has them (ADR 0014); else none. */
  builderKinds: readonly string[]
  act: (entry: SearchEntry) => void
  /** Esc with no preview open. Without it, Esc clears the box. */
  onEscape?: () => void
}): VaultSearch {
  const [query, setQueryState] = useState('')
  // What the search runs on: the box's text once the keys pause. An emptied
  // box is empty at once, so Home's hero comes back with no wait.
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [query])
  const typed = query.trim().length > 0
  const searched = typed ? settled : ''
  const searching = typed && settled !== query
  const entries = useSearchEntries(searched.trim().length > 0, builderKinds)
  const [kind, setKind] = useState<SearchKind | null>(null)
  const [sel, setSel] = useState(0)
  const [preview, setPreview] = useState(false)

  const anchor = useMemo(() => anchorOf(entries, searched), [entries, searched])
  const index = useAppliedByIndex(anchor !== null)
  const linked = anchor && index ? (index.get(anchor.name.trim().toLowerCase()) ?? NOTHING_APPLIES) : null
  const result = useMemo(() => searchEntries(entries, searched, kind, linked), [entries, searched, kind, linked])
  // Every result, uncapped (asked for on MYDND-334): a kind's chip is how to narrow.
  const shown = result.results
  const relationCounts = useMemo(() => {
    const counts: Record<LinkUse, number> = { applies: 0, counters: 0, mentions: 0 }
    for (const e of result.results) {
      const use = result.relations.get(e.key)
      if (use) counts[use] += 1
    }
    return counts
  }, [result])
  const selectedIndex = Math.min(sel, Math.max(0, shown.length - 1))
  const selected = shown[selectedIndex] ?? null

  const setQuery = useCallback((q: string) => {
    setQueryState(q)
    setSel(0)
    setPreview(false)
  }, [])
  const pickKind = useCallback((k: SearchKind | null) => {
    setKind(k)
    setSel(0)
    setPreview(false)
  }, [])
  const clear = useCallback(() => {
    setQueryState('')
    setKind(null)
    setSel(0)
    setPreview(false)
  }, [])

  const onKeyDown = (evt: KeyboardEvent<HTMLInputElement>) => {
    const n = shown.length
    if (searching && (evt.key === 'Enter' || evt.key === 'ArrowDown' || evt.key === 'ArrowUp')) {
      // The rows on screen are skeletons: Enter runs the search now, and
      // nothing is picked from a list the reader cannot see.
      evt.preventDefault()
      if (evt.key === 'Enter') setSettled(query)
    } else if (evt.key === 'ArrowDown' && n) {
      evt.preventDefault()
      setSel((selectedIndex + 1) % n)
    } else if (evt.key === 'ArrowUp' && n) {
      evt.preventDefault()
      setSel((selectedIndex - 1 + n) % n)
    } else if (evt.key === 'Enter' && selected) {
      evt.preventDefault()
      if (preview || evt.ctrlKey || evt.metaKey) act(selected)
      else setPreview(true)
    } else if (evt.key === 'Escape') {
      evt.preventDefault()
      evt.stopPropagation()
      if (preview) setPreview(false)
      else if (onEscape) onEscape()
      else clear()
    } else if (evt.altKey && (evt.key === 'ArrowRight' || evt.key === 'ArrowLeft') && result.counts.length) {
      evt.preventDefault()
      pickKind(stepKind(result.counts, result.active, evt.key === 'ArrowRight' ? 1 : -1))
    }
  }

  return {
    query,
    setQuery,
    active: result.active,
    pickKind,
    counts: result.counts,
    total: result.results.length,
    shown,
    text: result.parsed.text,
    anchor: result.anchor,
    relations: result.relations,
    relationCounts,
    linkedPending: anchor !== null && index === undefined,
    searching,
    prefix: result.parsed.prefix,
    typed,
    selectedIndex,
    selected,
    select: setSel,
    preview: preview && selected !== null,
    pick: (index: number) => {
      setSel(index)
      setPreview(true)
    },
    closePreview: () => setPreview(false),
    clear,
    onKeyDown,
  }
}
