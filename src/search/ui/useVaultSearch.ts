// The vault search's state and keys (MYDND-334), shared by Home's spotlight
// and the bar's box; and the entries it searches, read only while it is in use.

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'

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
import { appliedGroups, NOTHING_APPLIES } from '../model/appliedBy'
import type { SearchExtensionIndex } from '../model/extension'
import {
  anchorOf,
  searchEntries,
  stepKind,
  type LinkedGroups,
  type Relation,
  type SearchEntry,
  type SearchKind,
} from '../model/search'
import { useSearchExtension } from './extension'
import { useAppliedByIndex } from './useAppliedBy'

const NO_ENTRIES: SearchEntry[] = []

/** What the search finds, and the extension's index it took some of them from. */
interface Found {
  entries: SearchEntry[]
  extension: SearchExtensionIndex | null
}

const NOTHING_FOUND: Found = { entries: NO_ENTRIES, extension: null }

/** The groups an extension's anchor links, its keys turned back into entries. */
function extensionGroups(extension: SearchExtensionIndex | null, anchor: SearchEntry, entries: readonly SearchEntry[]): LinkedGroups | null {
  const links = extension?.linked(anchor)
  if (!links) return null
  const byKey = new Map(entries.map(e => [e.key, e]))
  return links.map(({ use, keys }) => ({ use, entries: keys.flatMap(k => byKey.get(k) ?? []) }))
}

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
export function useSearchEntries(enabled: boolean, builderKinds: readonly string[]): Found {
  const compendium = useCompendium()
  const { roster } = useCharacters()
  const { sessions } = useSessions()
  const extension = useSearchExtension()
  const generation = useVaultGeneration({ match: () => enabled })

  const rules = useMemo(
    () => {
      if (!enabled) return NOTHING_FOUND
      const rows = compendiumRows(compendium)
      const index = extension?.build(rows) ?? null
      return { entries: [...compendiumEntries(rows), ...(index?.entries ?? [])], extension: index }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation is what makes list() answer differently
    [enabled, compendium, extension, generation],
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
        ? {
            entries: [...rules.entries, ...people, ...sessionEntries(sessions), ...pageEntries(DESTINATIONS), ...builderEntries(builderKinds)],
            extension: rules.extension,
          }
        : NOTHING_FOUND,
    [enabled, rules, people, sessions, builderKinds],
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
  /** The condition, disease or component the query names; what links it follows the names. */
  anchor: SearchEntry | null
  /** What a row there because it links `anchor` does with it. */
  relations: ReadonlyMap<string, Relation>
  /** How many of the results (after the chip, before the limit) do each. */
  relationCounts: Record<Relation, number>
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
  const { entries, extension } = useSearchEntries(searched.trim().length > 0, builderKinds)
  const [kind, setKind] = useState<SearchKind | null>(null)
  const [sel, setSel] = useState(0)
  const [preview, setPreview] = useState(false)

  const anchor = useMemo(() => anchorOf(entries, searched), [entries, searched])
  // A component's links are the extension's, known at once; a condition's are
  // read from the notes, the first time one is named.
  const ownLinks = useMemo(() => (anchor ? extensionGroups(extension, anchor, entries) : null), [extension, anchor, entries])
  const conditionAnchor = anchor !== null && ownLinks === null
  const index = useAppliedByIndex(conditionAnchor)
  const linked = useMemo(
    () => ownLinks ?? (anchor && index ? appliedGroups(index.get(anchor.name.trim().toLowerCase()) ?? NOTHING_APPLIES) : null),
    [ownLinks, anchor, index],
  )
  const result = useMemo(() => searchEntries(entries, searched, kind, linked), [entries, searched, kind, linked])
  // Every result, uncapped (asked for on MYDND-334): a kind's chip is how to narrow.
  const shown = result.results
  const relationCounts = useMemo(() => {
    const counts: Record<Relation, number> = { applies: 0, counters: 0, mentions: 0, madeFrom: 0, cookedWith: 0, yields: 0 }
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
      if (evt.shiftKey) act(selected, 'tab')
      else if (preview || evt.ctrlKey || evt.metaKey) act(selected)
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
    linkedPending: conditionAnchor && index === undefined,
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
    actAt: (index: number, via: ActVia) => {
      const entry = shown[index]
      if (entry) act(entry, via)
    },
    closePreview: () => setPreview(false),
    clear,
    onKeyDown,
  }
}
