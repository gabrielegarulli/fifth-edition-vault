// The vault search's pieces (MYDND-334): the glowing box, the type chips, the
// results, the preview and the footer. Home's spotlight and the bar's box lay
// out the same pieces, each its own way.

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Notice } from 'obsidian'

import { type CatalogKey, ruleSection } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { reasonOf, reported, stripPreamble } from '../../platform'
import { Icon, Markdown, openNote, useObsidian } from '../../platform/host'
import { FEATURE_KINDS, featureText } from '../model/features'
import { KIND_LABELS, noteToOpen, splitMatch, type Relation, type SearchEntry } from '../model/search'
import type { ActVia, VaultSearch } from './useVaultSearch'

/** The preview's main button, by what the entry is. */
export function actionLabel(entry: SearchEntry): string {
  switch (entry.kind) {
    case 'page':
      return 'Go to page'
    case 'character':
      return 'Open sheet'
    case 'encounter':
      return 'Go to Encounter'
    case 'builder':
      return 'Open builder'
    case 'session':
    case 'rule':
      return 'Open note'
    case 'component':
      return 'Go to Harvesting'
    case 'recipe':
    case 'quirk':
      return 'Go to Crafting'
    case 'mastery':
    case 'property':
      return 'Go to Items'
    case 'damageType':
      return 'Go to Spells'
    default:
      return `Open in ${CATALOG_PAGES[entry.kind] ?? 'its catalog'}`
  }
}

/** The heading over the rows that link what a query names. */
const RELATION_HEADINGS: Record<Relation, (name: string) => string> = {
  applies: name => `Applies ${name}`,
  counters: name => `Protects against or ends ${name}`,
  mentions: name => `Mentions ${name}`,
  madeFrom: name => `Made from ${name}`,
  cookedWith: name => `Cooked with ${name}`,
  yields: name => `Yields ${name}`,
  weaponWith: name => `Weapons with ${name}`,
  deals: name => `Deals ${name} damage`,
  casts: name => `Magic items that cast ${name}`,
  grants: name => `Backgrounds granting ${name}`,
}

/** The same, read after a row's name by a screen reader, which skips the heading. */
const RELATION_LABELS: Record<Relation, (name: string) => string> = {
  applies: name => `applies ${name}`,
  counters: name => `protects against or ends ${name}`,
  mentions: name => `mentions ${name}`,
  madeFrom: name => `made from ${name}`,
  cookedWith: name => `cooked with ${name}`,
  yields: name => `yields ${name}`,
  weaponWith: name => `a weapon with ${name}`,
  deals: name => `deals ${name} damage`,
  casts: name => `casts ${name}`,
  grants: name => `grants ${name}`,
}

const CATALOG_PAGES: Partial<Record<SearchEntry['kind'], string>> = {
  spell: 'Spells',
  monster: 'Bestiary',
  magicItem: 'Magic items',
  item: 'Items',
  feat: 'Feats',
  class: 'Classes',
  subclass: 'Classes',
  classFeature: 'Classes',
  species: 'Species',
  trait: 'Species',
  background: 'Backgrounds',
  condition: 'Conditions',
  disease: 'Conditions',
  optionalFeature: 'Optional features',
  language: 'Languages',
}

export const optionId = (listId: string, i: number) => `${listId}-opt-${i}`

/** The box: the glass, a `kind:` pill, the input as a combobox, and what trails it. */
export function SearchField({
  search,
  id,
  listId,
  label,
  placeholder,
  bar = false,
  expanded,
  inputRef,
  onFocus,
  trailing,
}: {
  search: VaultSearch
  id: string
  listId: string
  label: string
  placeholder: string
  bar?: boolean
  expanded: boolean
  inputRef?: Ref<HTMLInputElement>
  onFocus?: () => void
  trailing?: ReactNode
}) {
  return (
    <div role="search" className={bar ? 'vs-glow vs-glow--bar' : 'vs-glow'}>
      <svg className="vs-glass" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.6-3.6" />
      </svg>
      {search.prefix ? <span className="vs-prefix">{`${KIND_LABELS[search.prefix]}:`}</span> : null}
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && search.selected ? optionId(listId, search.selectedIndex) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={search.query}
        onChange={e => search.setQuery(e.target.value)}
        onKeyDown={e => search.onKeyDown(e)}
        onFocus={onFocus}
        className="vs-input"
      />
      {trailing}
    </div>
  )
}

/** All, then a chip per kind that matched, each counted. */
export function SearchChips({ search }: { search: VaultSearch }) {
  const all = search.counts.reduce((n, c) => n + c.count, 0)
  return (
    <div role="group" aria-label="Filter by type" className="vs-chips">
      <button type="button" aria-pressed={search.active === null} onClick={() => search.pickKind(null)} className="vs-btn vs-chip vs-tone--all">
        <span aria-hidden="true" className="vs-dot" />
        {'All '}
        <span className="vs-count">{all}</span>
      </button>
      {search.counts.map(c => (
        <button
          key={c.kind}
          type="button"
          aria-pressed={search.active === c.kind}
          onClick={() => search.pickKind(c.kind)}
          className={`vs-btn vs-chip vs-tone--${c.kind}`}
        >
          <span aria-hidden="true" className="vs-dot" />
          {`${KIND_LABELS[c.kind]} `}
          <span className="vs-count">{c.count}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * The results, a listbox the input drives: the rows take no focus, so Tab goes
 * from the box to the chips and the preview, and ↑ ↓ move the highlight.
 * `bar` draws the kind as a square and in the line under the name, as board B
 * does; Home draws it as a badge at the right.
 */
export function SearchResults({ search, listId, bar = false }: { search: VaultSearch; listId: string; bar?: boolean }) {
  const listRef = useRef<HTMLUListElement | null>(null)

  // The list is uncapped, so it is drawn a page at a time: a short query
  // matches thousands, and drawing them all at once stalls the box. Scrolling
  // near the end, or the highlight getting there, draws the next page.
  const [drawn, setDrawn] = useState({ rows: search.shown, count: ROWS_PER_PAGE })
  if (drawn.rows !== search.shown) setDrawn({ rows: search.shown, count: ROWS_PER_PAGE })
  const count = Math.min(search.shown.length, Math.max(drawn.count, search.selectedIndex + 1 + ROWS_PER_PAGE / 2))
  const onScroll = () => {
    const list = listRef.current
    if (!list || count >= search.shown.length) return
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 400) setDrawn({ rows: search.shown, count: count + ROWS_PER_PAGE })
  }

  // Keep the highlighted row in view, scrolling the list and nothing else.
  useEffect(() => {
    const list = listRef.current
    // By id, not by child: a heading sits between the names and what links a condition.
    const row = list?.ownerDocument.getElementById(optionId(listId, search.selectedIndex)) ?? undefined
    if (!list || !row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
  }, [search.selectedIndex, listId])

  return (
    <ul
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="Results"
      aria-busy={search.searching}
      onScroll={onScroll}
      className={bar ? 'vs-list vs-in-fade' : 'vs-list'}
    >
      {search.searching ? <SkeletonRows bar={bar} /> : <ResultRows search={search} listId={listId} bar={bar} count={count} />}
    </ul>
  )
}

/** How many rows the list draws at first, and adds as it scrolls. */
const ROWS_PER_PAGE = 50

/** While the keys have not paused: grey rows where the results will be. */
function SkeletonRows({ bar }: { bar: boolean }) {
  return (
    <>
      <li role="presentation" className="sr-only">
        Searching…
      </li>
      {[0, 1, 2, 3, 4, 5].map(i => (
        <li key={i} role="presentation" aria-hidden="true" className="vs-skeleton">
          {bar ? <span className="vs-skeleton-bar vs-skeleton-square" /> : null}
          <span className="vs-skeleton-text">
            <span className="vs-skeleton-bar" />
            <span className="vs-skeleton-bar vs-skeleton-sub" />
          </span>
        </li>
      ))}
    </>
  )
}

function ResultRows({ search, listId, bar, count }: { search: VaultSearch; listId: string; bar: boolean; count: number }) {
  return (
    <>
      {search.shown.length === 0 && !search.featuresPending ? (
        <li role="presentation" className="vs-empty">
          Nothing in the vault matches. Try another word, or clear the type.
        </li>
      ) : null}
      {search.shown.slice(0, count).map((entry, i) => {
        const { pre, hit, post } = splitMatch(entry.name, search.text)
        const use = search.relations.get(entry.key)
        const heading = use && use !== search.relations.get(search.shown[i - 1]?.key ?? '') ? use : null
        const row = (
          <li
            key={entry.key}
            id={optionId(listId, i)}
            role="option"
            aria-selected={i === search.selectedIndex}
            aria-setsize={search.shown.length}
            aria-posinset={i + 1}
            // Keep focus in the box: a click picks, it does not move the caret.
            onMouseDown={e => e.preventDefault()}
            // A modified click acts at once, where `paneTarget` sends it; a
            // middle-click opens a new tab (MYDND-311). A plain one previews.
            onClick={e => (e.ctrlKey || e.metaKey ? search.actAt(i, e) : search.pick(i))}
            onAuxClick={e => {
              if (e.button !== 1) return
              e.preventDefault()
              search.actAt(i, 'tab')
            }}
            className={`vs-option vs-tone--${entry.kind}`}
          >
            {bar ? <span aria-hidden="true" className="vs-square" /> : null}
            <span className="vs-option-text">
              <span className="vs-option-name">
                {pre}
                {hit ? <mark className="vs-mark">{hit}</mark> : null}
                {post}
              </span>
              {use && search.anchor ? <span className="sr-only">{`, ${RELATION_LABELS[use](search.anchor.name)}`}</span> : null}
              <span className="vs-option-sub">{bar ? [KIND_LABELS[entry.kind], entry.sub].filter(Boolean).join(' · ') : entry.sub}</span>
            </span>
            {bar ? null : <span className="vs-badge">{KIND_LABELS[entry.kind]}</span>}
          </li>
        )
        if (!heading || !search.anchor) return row
        return [
          <li key={`heading:${heading}`} role="presentation" aria-hidden="true" className="vs-group-head">
            {RELATION_HEADINGS[heading](search.anchor.name)}
            <span className="vs-group-count">{search.relationCounts[heading]}</span>
          </li>,
          row,
        ]
      })}
      {search.linkedPending && search.anchor ? (
        <li role="presentation" className="vs-more vs-pending">
          <span className="vs-spinner" aria-hidden="true" />
          {`Finding what applies ${search.anchor.name}…`}
        </li>
      ) : null}
      {search.featuresPending ? (
        <li role="presentation" className="vs-more vs-pending">
          <span className="vs-spinner" aria-hidden="true" />
          Reading class and species features…
        </li>
      ) : null}
    </>
  )
}

/** The keys, and how many matched. */
export function SearchFooter({ search, escHint, bar = false }: { search: VaultSearch; escHint: string; bar?: boolean }) {
  const count = `${search.total.toLocaleString()} ${search.total === 1 ? 'result' : 'results'}`
  if (bar) {
    return (
      <div className="vs-foot vs-in-foot">
        <span>↑ ↓ move</span>
        <span>Enter open</span>
        <span>Shift+Enter new tab</span>
        <span>Alt ← → type</span>
        <span>{`Esc ${escHint}`}</span>
        <span className="vs-foot-count">{count}</span>
      </div>
    )
  }
  return (
    <div className="vs-foot vs-in-foot">
      <span>
        <kbd className="vs-key">↑ ↓</kbd> move
      </span>
      <span>
        <kbd className="vs-key">Enter</kbd> open
      </span>
      <span>
        <kbd className="vs-key">Shift+Enter</kbd> new tab
      </span>
      <span>
        <kbd className="vs-key">Alt ← →</kbd> type
      </span>
      <span>
        <kbd className="vs-key">Esc</kbd> {escHint}
      </span>
      <span className="vs-foot-count">{count}</span>
    </div>
  )
}

/**
 * The open result: its kind, its name and line, the note itself as Obsidian
 * draws it (a rules note's prose, its exporter preamble stripped as the
 * catalogs strip it), where it lives, and its main action.
 */
export function SearchPreview({ entry, onClose, onAct }: { entry: SearchEntry; onClose: () => void; onAct: (via: ActVia) => void }) {
  const app = useObsidian()
  const prose = useProse(entry)
  const [copied, setCopied] = useState(false)
  const link = `[[${entry.name}]]`
  const note = entry.notePath && !noteToOpen(entry) ? entry.notePath : entry.noteIfAny && app.vault.getFileByPath(entry.noteIfAny) ? entry.noteIfAny : null

  // `async`, so a page with no clipboard at all fails here as a refused one does.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch (error) {
      setCopied(false)
      new Notice(reported('C6PYN4', `Could not copy ${link}: ${reasonOf(error)}`, error))
    }
  }

  return (
    <div className="vs-panel vs-in-panel" aria-label={`${entry.name}: preview`} role="region">
      <div className="vs-panel-head">
        <span className={`vs-badge vs-tone--${entry.kind}`}>{KIND_LABELS[entry.kind]}</span>
        <button type="button" aria-label="Close preview" onClick={onClose} className="vs-btn vs-close">
          <Icon name="x" />
        </button>
      </div>
      <h2 className="vs-panel-title">{entry.name}</h2>
      {entry.sub ? <p className="vs-panel-sub">{entry.sub}</p> : null}
      {entry.catalog && prose === undefined ? (
        <p className="vs-panel-note">Reading the note…</p>
      ) : prose ? (
        <Markdown markdown={prose} sourcePath={entry.notePath ?? ''} className="vs-panel-prose" />
      ) : entry.details?.length ? (
        <ul className="vs-panel-details">
          {entry.details.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="vs-panel-note">{entry.catalog ? 'The note has no text to show.' : (PANEL_NOTES[entry.kind] ?? '')}</p>
      )}
      <div className="vs-panel-actions">
        <span className="vs-where" title={entry.notePath ?? entry.route}>
          {entry.notePath ?? `Opens ${entry.name} in this pane`}
        </span>
        {note ? (
          <button type="button" onClick={() => openNote(app, note)} className="vs-btn vs-secondary">
            Open note
          </button>
        ) : null}
        {/* A part of a note has none of its own to link: `[[Vex]]` goes nowhere. */}
        {entry.notePath && !entry.catalog?.part ? (
          <button type="button" onClick={() => void copy()} className="vs-btn vs-secondary">
            {copied ? 'Copied' : `Copy ${link}`}
          </button>
        ) : null}
        <button
          type="button"
          onClick={e => onAct(e)}
          onMouseDown={e => {
            if (e.button === 1) e.preventDefault()
          }}
          onAuxClick={e => {
            if (e.button !== 1) return
            e.preventDefault()
            onAct('tab')
          }}
          className="vs-btn vs-primary"
        >
          {actionLabel(entry)}
        </button>
      </div>
    </div>
  )
}

const PANEL_NOTES: Partial<Record<SearchEntry['kind'], string>> = {
  page: 'A page of this pane.',
  character: 'Their sheet: hit points, rolls, spells and the bag.',
  session: 'A session note of the open campaign.',
  builder: 'A form that writes a new rules note into the homebrew folder, which the catalogs then read like any other.',
}

/**
 * A rules note's prose, or the one part of it the entry is: `undefined`
 * while it is read, `null` for none. Keyed
 * by the entry, so a row passed on the way down the list never shows another's.
 */
function useProse(entry: SearchEntry): string | null | undefined {
  const compendium = useCompendium()
  const [read, setRead] = useState<{ key: string; prose: string | null } | null>(null)
  const catalog = entry.catalog
  const partText = FEATURE_KINDS.has(entry.kind) ? featureText : ruleSection

  useEffect(() => {
    if (!catalog) return
    let cancelled = false
    async function run(key: CatalogKey, id: string, part?: string) {
      const detail = await compendium[key].detail(id)
      const prose = detail ? (part ? partText(detail.fence, part) : stripPreamble(detail.prose).trim()) : null
      if (!cancelled) setRead({ key: entry.key, prose: prose || null })
    }
    void run(catalog.key, catalog.id, catalog.part)
    return () => {
      cancelled = true
    }
  }, [compendium, catalog, partText, entry.key])

  return read?.key === entry.key ? read.prose : undefined
}
