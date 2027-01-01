// The vault search's state and keys (MYDND-334), shared by Home's spotlight
// and the bar's box; and the entries it searches, read only while it is in use.

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'

import { CATALOG_KEYS } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { useRoster } from '../../characters/host'
import { useEncounterPresets, useSessions } from '../../gm/host'
import { useDestinations, useVaultGeneration } from '../../platform/host'
import {
  builderEntries,
  characterEntries,
  compendiumEntries,
  compendiumRows,
  encounterEntries,
  pageEntries,
  sessionEntries,
} from '../model/entries'
import { APPLIED_KINDS, appliedGroups, NOTHING_APPLIES } from '../model/appliedBy'
import type { SearchExtensionIndex } from '../model/extension'
import { FEATURE_KINDS } from '../model/features'
import { buildRuleLinks } from '../model/ruleLinks'
import {
  anchorsOf,
  searchEntries,
  stepKind,
  type LinkedGroups,
  type Relation,
  type SearchEntry,
  type SearchKind,
} from '../model/search'
import { useSearchExtension } from './extension'
import { useAppliedByIndex } from './useAppliedBy'
import { useFeatures } from './useFeatures'
import { changesCatalogs } from './vaultIndex'

const NO_ENTRIES: SearchEntry[] = []

/** What the search finds, and the indexes some of it came from: its own, and the extension's. */
interface Found {
  entries: SearchEntry[]
  indexes: readonly SearchExtensionIndex[]
  /** The features inside classes and species are still being read: `entries` has all but them. */
  featuresPending: boolean
}

const NOTHING_FOUND: Found = { entries: NO_ENTRIES, indexes: [], featuresPending: false }

/** The groups the indexes link to the anchors, their keys turned back into entries. */
function indexGroups(indexes: readonly SearchExtensionIndex[], anchors: readonly SearchEntry[], entries: readonly SearchEntry[]): LinkedGroups {
  const links = anchors.flatMap(anchor => indexes.flatMap(index => index.linked(anchor) ?? []))
  if (links.length === 0) return []
  const byKey = new Map(entries.map(e => [e.key, e]))
  return links.map(({ use, keys }) => ({ use, entries: keys.flatMap(k => byKey.get(k) ?? []) }))
}

/**
 * How long the search waits after the last key before it runs. The box shows
 * each key at once; the search, the entries' first read and the rows wait.
 */
export const SEARCH_DELAY_MS = 200

/**
 * Everything the search finds. **`enabled` false reads nothing**: the bar is
 * on every page, and the roster reads a file per character, so the entries
 * are gathered only once a query is typed.
 *
 * **Each half is gathered again only for a note it reads** (MYDND-465): the
 * rules for a catalog's, the characters for the roster's own (`useRoster`'s
 * rule). It was both for any change, `log/` included, so every roll at the
 * table read all 21 characters and all 7,000 rows again under an open query.
 */
export function useSearchEntries(enabled: boolean, builderKinds: readonly string[]): Found {
  const compendium = useCompendium()
  const { sessions } = useSessions()
  const { presets } = useEncounterPresets(enabled)
  const extension = useSearchExtension()
  const destinations = useDestinations()
  const generation = useVaultGeneration({ match: path => enabled && changesCatalogs(compendium, CATALOG_KEYS, path) })

  const rules = useMemo(
    () => {
      if (!enabled) return { entries: NO_ENTRIES, indexes: [] }
      const rows = compendiumRows(compendium)
      const indexes = [buildRuleLinks(rows), ...(extension ? [extension.build(rows)] : [])]
      return { entries: [...compendiumEntries(rows), ...indexes.flatMap(i => i.entries)], indexes }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation is what makes list() answer differently
    [enabled, compendium, extension, generation],
  )

  const { entries: party } = useRoster(enabled)
  const people = useMemo(() => characterEntries(party), [party])
  const features = useFeatures(enabled, generation)
  return useMemo(
    () =>
      enabled
        ? {
            entries: [...rules.entries, ...(features ?? NO_ENTRIES), ...people, ...encounterEntries(presets), ...sessionEntries(sessions), ...pageEntries(destinations), ...builderEntries(builderKinds)],
            indexes: rules.indexes,
            featuresPending: features === null,
          }
        : NOTHING_FOUND,
    [enabled, rules, features, people, presets, sessions, destinations, builderKinds],
  )
}

/**
 * How a result was acted on (MYDND-311): the click, so `useGo` honours its
 * modifiers (`paneTarget`: a new tab, split or window, as on a note's link),
 * `'tab'` for a middle-click or Shift+Enter, or nothing for this pane.
 */
export type ActVia = ReactMouseEvent | 'tab' | null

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
  /** What the query names: a condition, a component, a mastery. What links it follows the names. */
  anchor: SearchEntry | null
  /** What a row there because it links `anchor` does with it. */
  relations: ReadonlyMap<string, Relation>
  /** How many of the results (after the chip, before the limit) do each. */
  relationCounts: Partial<Record<Relation, number>>
  /** `anchor`'s links are still being read. */
  linkedPending: boolean
  /** The features inside classes and species are still being read, and the list could show some. */
  featuresPending: boolean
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
  /** Takes a row's action at once: a modified click or a middle-click (MYDND-311). */
  actAt(index: number, via: ActVia): void
  closePreview(): void
  clear(): void
  onKeyDown(evt: KeyboardEvent<HTMLInputElement>): void
}

/**
 * The search's state: the query, the type chip, the highlighted row and the
 * preview. The keys are the canvas's: ↑ ↓ move, Enter opens the preview and a
 * second Enter (or Ctrl+Enter at once) takes its main action, Shift+Enter
 * takes it in a new tab (MYDND-311), Alt+← → steps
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
  act: (entry: SearchEntry, via?: ActVia) => void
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
  const { entries, indexes, featuresPending } = useSearchEntries(searched.trim().length > 0, builderKinds)
  const [kind, setKind] = useState<SearchKind | null>(null)
  const [sel, setSel] = useState(0)
  // The row the reader chose, by key: the features arrive after the rest, and
  // rows landing above it must not hand its highlight to another. Untouched, the
  // highlight is the best match, whichever that becomes.
  const [chosen, setChosen] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)

  const anchors = useMemo(() => anchorsOf(entries, searched), [entries, searched])
  // Most links are in the indexes, known at once; a condition's are read from
  // the notes, the first time one is named.
  const ownLinks = useMemo(() => indexGroups(indexes, anchors, entries), [indexes, anchors, entries])
  const condition = anchors.find(a => APPLIED_KINDS.has(a.kind)) ?? null
  const index = useAppliedByIndex(condition !== null)
  const linked = useMemo<LinkedGroups>(
    () => [...(condition && index ? appliedGroups(index.get(condition.name.trim().toLowerCase()) ?? NOTHING_APPLIES) : []), ...ownLinks],
    [ownLinks, condition, index],
  )
  const result = useMemo(() => searchEntries(entries, searched, kind, linked), [entries, searched, kind, linked])
  // Every result, uncapped (asked for on MYDND-334): a kind's chip is how to narrow.
  const shown = result.results
  const relationCounts = useMemo(() => {
    const counts: Partial<Record<Relation, number>> = {}
    for (const e of result.results) {
      const use = result.relations.get(e.key)
      if (use) counts[use] = (counts[use] ?? 0) + 1
    }
    return counts
  }, [result])
  const chosenAt = useMemo(() => (chosen === null ? -1 : shown.findIndex(e => e.key === chosen)), [shown, chosen])
  const selectedIndex = chosenAt >= 0 ? chosenAt : Math.min(sel, Math.max(0, shown.length - 1))
  const selected = shown[selectedIndex] ?? null

  const choose = (index: number) => {
    setSel(index)
    setChosen(shown[index]?.key ?? null)
  }
  const unchoose = useCallback(() => {
    setSel(0)
    setChosen(null)
  }, [])

  const setQuery = useCallback((q: string) => {
    setQueryState(q)
    unchoose()
    setPreview(false)
  }, [unchoose])
  const pickKind = useCallback((k: SearchKind | null) => {
    setKind(k)
    unchoose()
    setPreview(false)
  }, [unchoose])
  const clear = useCallback(() => {
    setQueryState('')
    setKind(null)
    unchoose()
    setPreview(false)
  }, [unchoose])

  const onKeyDown = (evt: KeyboardEvent<HTMLInputElement>) => {
    const n = shown.length
    if (searching && (evt.key === 'Enter' || evt.key === 'ArrowDown' || evt.key === 'ArrowUp')) {
      // The rows on screen are skeletons: Enter runs the search now, and
      // nothing is picked from a list the reader cannot see.
      evt.preventDefault()
      if (evt.key === 'Enter') setSettled(query)
    } else if (evt.key === 'ArrowDown' && n) {
      evt.preventDefault()
      choose((selectedIndex + 1) % n)
    } else if (evt.key === 'ArrowUp' && n) {
      evt.preventDefault()
      choose((selectedIndex - 1 + n) % n)
    } else if (evt.key === 'Enter' && selected) {
      evt.preventDefault()
      if (evt.shiftKey) act(selected, 'tab')
      else if (preview || evt.ctrlKey || evt.metaKey) act(selected)
      else {
        choose(selectedIndex)
        setPreview(true)
      }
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
    linkedPending: condition !== null && index === undefined,
    featuresPending: featuresPending && [result.active, result.parsed.prefix].every(k => k === null || FEATURE_KINDS.has(k)),
    searching,
    prefix: result.parsed.prefix,
    typed,
    selectedIndex,
    selected,
    select: choose,
    preview: preview && selected !== null,
    pick: (index: number) => {
      choose(index)
      setPreview(true)
    },
    actAt: (index: number, via: ActVia) => {
      const entry = shown[index]
      if (entry) act(entry, via)
    },
    closePreview: () => setPreview(false),
    clear,
    onKeyDown,
  }
}
