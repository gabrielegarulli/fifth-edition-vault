// The Classes catalog page: the class shelves, a class's progression and
// features, and its subclasses.

import { useState } from 'react'

import {
  booksInPlay,
  featuresByLevel,
  groupClasses,
  groupSubclasses,
  levelIn,
  readProgression,
  type SubclassGroupId,
  subclassesOf,
  type ClassRow,
  type SubclassRow,
} from '../../compendium'
import { matchAnyField, stripPreamble, BUILDER_NEW_PATH } from '../../platform'
import { useCompendium } from '../../compendium/host'
import { useCatalogPage } from './hooks/useCatalogPage'
import {
  useDetail,
  useDetails,
  useElementWidth,
  useCatalogRows,
  useRouteLink,
  Markdown,
  ReadFailed,
} from '../../platform/host'
import { useRoster } from '../../characters/host'
import { ClassProgression } from './ClassProgression'
import { ClassTile } from './ClassCards'
import { MAX_COMPARED, SubclassCompare } from './SubclassCompare'
import { SubclassDetail } from './SubclassDetail'
import { HiddenNotes } from './HiddenNotes'
import { PageSheetButton, usePageView } from './PageSheet'
import { NoteProblems } from '../../choices/host'
import {
  ClassStats,
  NarrowClassDetail,
  NarrowClassList,
  SubclassShelf,
  withoutFirstTable,
  type NarrowTab,
} from './ClassesParts'
import { useSourcesOff } from '../../campaign/host'

export { withoutFirstTable } from './ClassesParts'

/**
 * Classes and their subclasses — boards A to C of the "Classes & Builder
 * Layout Proposal" canvas, as drawn (MYDND-86).
 *
 * - **A · Class** (`WIDE_WIDTH` and up): every class in a rail grouped by where
 *   it comes from; the open class with its stat tiles and its own level table,
 *   subclass levels tinted and a character's level marked; then the class's
 *   prose. Beside it (`SHELF_BESIDE_WIDTH`), or under it, the subclass shelf: the
 *   ones printed with the class as cards, the rest grouped by source.
 * - **B · Compare subclasses**: up to four side by side, level by level, from
 *   their fences (`catalogs/ui/SubclassCompare.tsx`).
 * - **C · Narrow**: the classes as grouped rows; an open class as Levels,
 *   Subclasses and Features tabs.
 *
 * **The class note's body is still the page's source.** Its level table is the
 * markdown table the exporter writes, read for display by `readProgression`, and
 * its features are its prose, rendered by Obsidian. Subclasses stay inside their
 * class rather than becoming a seventh catalog — 680 notes nobody browses
 * alphabetically.
 *
 * The rail's shelves are the builder's (MYDND-216, `compendium/model/shelves`):
 * Core, Official, one per third-party book, then Legacy (5e), each keyed by its
 * sources so a later per-table "books in play" setting filters both at once.
 *
 * Departures from the canvas: "Pick for Ilsa" is
 * not drawn, because choosing a subclass is the level-up's job and writes the
 * character; the narrow pane has no Compare (four columns do not fit 400px).
 */

export const WIDE_WIDTH = 820
/** Rail 220 + class ~640 + shelf 340: below this the shelf goes under the class. */
export const SHELF_BESIDE_WIDTH = 1200
/** The table shows levels up to this until "All levels". */
const LEVEL_PREVIEW = 10

type View = 'class' | 'compare'

const ALL_SOURCES: ReadonlySet<SubclassGroupId> = new Set(['book', 'legacy', 'official', 'third'])

export default function ClassesPage() {
  const compendium = useCompendium()
  const link = useRouteLink()
  const rows = useCatalogRows(() => compendium.classes.list(), compendium.classes)
  const subclassRows = useCatalogRows(() => compendium.subclasses.list(), compendium.subclasses)
  // Both catalogs' hidden notes, in one banner: the page shows them together.
  const hiddenClasses = useCatalogRows(() => compendium.classes.hidden(), compendium.classes)
  const hiddenSubclasses = useCatalogRows(() => compendium.subclasses.hidden(), compendium.subclasses)
  const { entries: roster, error: rosterError } = useRoster()

  const [view, setView] = useState<View>('class')
  const [subId, setSubId] = useState<string | null>(null)
  const [allLevels, setAllLevels] = useState(false)
  const [whoPath, setWhoPath] = useState<string | null>(null)
  const [narrowTab, setNarrowTab] = useState<NarrowTab>('levels')
  const [comparing, setComparing] = useState<{ classId: string; ids: string[] } | null>(null)
  const [sources, setSources] = useState<ReadonlySet<SubclassGroupId>>(() => new Set(['book']))

  const catalog = useCatalogPage<ClassRow>({
    rows,
    pageSize: Number.MAX_SAFE_INTEGER,
    match: matchAnyField<ClassRow>([r => r.name, r => r.primaryAbility, r => r.source]),
    facets: [],
  })

  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  // The page's own sheet (MYDND-357): the subclasses' order within each group.
  const pageView = usePageView()
  const wide = width === 0 || width >= WIDE_WIDTH
  const shelfBeside = width === 0 || width >= SHELF_BESIDE_WIDTH

  // The rail leaves out the books the campaign turned off (MYDND-219), but
  // never the class on show: a link to one still opens it.
  const sourcesOff = useSourcesOff()
  const groups = groupClasses(booksInPlay(catalog.filtered, sourcesOff, [catalog.selectedId]))
  // Wide, a class is always open — the first core class until one is chosen —
  // because the page is the class. Narrow, nothing is until one is tapped.
  const fallback = wide ? (groups[0]?.rows[0] ?? null) : null
  const cls = rows.find(c => c.id === catalog.selectedId) ?? fallback
  // Its subclasses leave out the same books (MYDND-223), but never the one open
  // or one being compared: a column does not vanish under the reader.
  const subs = cls
    ? booksInPlay(subclassesOf(subclassRows, cls, rows), sourcesOff, [subId, ...(comparing?.ids ?? [])])
    : []
  const subGroups = cls ? groupSubclasses(cls, subs).map(g => ({ ...g, rows: pageView.sort(g.rows) })) : []
  const openSub = subId ? (subs.find(s => s.id === subId) ?? null) : null

  const { detail, loading, error } = useDetail(compendium.classes, cls?.id ?? null)
  const prose = detail ? stripPreamble(detail.prose) : ''
  const progression = prose ? readProgression(prose) : null
  const mistakes = <NoteProblems kind="class" fence={detail?.fence ?? null} />

  // Whose level to mark: anyone in the roster with a level in this class.
  const players = cls
    ? roster
        .map(e => ({ path: e.path, name: e.name, level: levelIn(e.sheet?.classes, cls.name) }))
        .filter((p): p is { path: string; name: string; level: number } => p.level !== null)
    : []
  const who = players.find(p => p.path === whoPath) ?? players[0] ?? null

  // The first cards' features, for their one line: one read each, the book's group only.
  const bookRows = subGroups.find(g => g.id === 'book')?.rows ?? []
  const cardIds = bookRows.slice(0, 6).map(s => s.id)
  const cardDetails = useDetails(compendium.subclasses, cardIds)
  const hiddenNotes = (
    <>
      <HiddenNotes hidden={[...hiddenClasses, ...hiddenSubclasses]} noun="class or subclass" />
      {cardDetails.error ? <ReadFailed error={cardDetails.error} canvas /> : null}
      {/* Whose level to mark is the party's (MYDND-501). */}
      {rosterError ? <ReadFailed error={rosterError} canvas /> : null}
    </>
  )
  const cardLine = (s: SubclassRow): string | null => {
    const fence = cardDetails.details.get(s.id)?.fence
    if (!fence) return null
    const first = [...featuresByLevel(s.name, fence.features ?? [])].sort((a, b) => a[0] - b[0])[0]
    return first ? `L${first[0]} · ${first[1].map(f => f.name).join(' · ')}` : null
  }

  const picked =
    cls && comparing?.classId === cls.id ? comparing.ids : bookRows.slice(0, MAX_COMPARED).map(s => s.id)
  const setPicked = (ids: string[]) => cls && setComparing({ classId: cls.id, ids })

  function selectClass(id: string | null) {
    setSubId(null)
    setAllLevels(false)
    setNarrowTab('levels')
    catalog.select(id)
  }

  function compareWith(id: string) {
    if (!cls) return
    const ids = picked.includes(id) ? picked : [id, ...picked].slice(0, MAX_COMPARED)
    setPicked(ids)
    setSubId(null)
    setView('compare')
  }

  const search = (
    <input
      type="search"
      aria-label="Search classes"
      value={catalog.searchInput}
      onChange={e => catalog.setSearchInput(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Escape') catalog.clearSearch()
      }}
      placeholder={wide ? 'Search a class or its book' : 'Search classes'}
      className="bst-search"
    />
  )
  const tabs = (
    <div role="group" aria-label="View" className="bst-tabs">
      <button type="button" aria-current={view === 'class' ? 'true' : undefined} className="bst-plain bst-tab" onClick={() => setView('class')}>
        Class
      </button>
      <button type="button" aria-current={view === 'compare' ? 'true' : undefined} className="bst-plain bst-tab" onClick={() => setView('compare')}>
        Compare subclasses
      </button>
    </div>
  )
  const empty =
    rows.length === 0 ? (
      <p className="bst-empty">
        <strong>No classes in this vault</strong>
        Classes are notes in a <code>{compendium.ruleFolder('classes')}/</code> folder. Run the class exporter, or open a vault that has them.
      </p>
    ) : groups.length === 0 ? (
      <p className="bst-empty">
        <strong>No classes match this search</strong>
      </p>
    ) : null

  const stats = cls ? <ClassStats cls={cls} /> : null

  const whoPicker =
    players.length > 1 ? (
      <select
        aria-label="Whose level to mark"
        className="bst-select bst-select--compact"
        value={who?.path ?? ''}
        onChange={e => setWhoPath(e.target.value)}
      >
        {players.map(p => (
          <option key={p.path} value={p.path}>
            {p.name} · {p.level}
          </option>
        ))}
      </select>
    ) : null

  const table = progression ? (
    <ClassProgression progression={progression} hereLevel={who?.level ?? null} limit={allLevels ? null : LEVEL_PREVIEW} />
  ) : error ? (
    <ReadFailed error={error} canvas />
  ) : loading ? (
    <p className="bst-note">Reading the note…</p>
  ) : (
    <p className="bst-note">This class note has no level table.</p>
  )

  const features = prose ? (
    <Markdown markdown={withoutFirstTable(prose)} sourcePath={cls!.path} className="bst-prose bst-entry-desc bst-spell-prose bst-class-prose" />
  ) : null

  const shelf = cls ? (
    <SubclassShelf
      cls={cls}
      total={subs.length}
      groups={subGroups}
      selectedId={subId}
      onOpen={setSubId}
      cardLine={cardLine}
    />
  ) : null

  const subPanel = openSub ? (
    <div className="bst-overlay">
      <div className="bst-detail">
        <SubclassDetail key={openSub.id} sub={openSub} onClose={() => setSubId(null)} onCompare={wide ? () => compareWith(openSub.id) : undefined} />
      </div>
    </div>
  ) : null

  if (!wide) {
    return (
      <div ref={paneRef} className="bst">
        {cls ? (
          <NarrowClassDetail
            cls={cls}
            stats={stats}
            subs={subs}
            subGroups={subGroups}
            narrowTab={narrowTab}
            onTabChange={setNarrowTab}
            onBack={() => selectClass(null)}
            onOpenSub={setSubId}
            hiddenNotes={hiddenNotes}
            mistakes={mistakes}
            progression={progression}
            who={who}
            table={table}
            features={features}
          />
        ) : (
          <NarrowClassList
            rows={rows}
            subclassRows={subclassRows}
            groups={groups}
            search={search}
            hiddenNotes={hiddenNotes}
            empty={empty}
            onSelect={selectClass}
          />
        )}
        {subPanel}
      </div>
    )
  }

  return (
    <div ref={paneRef} className="bst">
      <header className="bst-header">
        <div className="bst-titles">
          <h1 className="bst-title">Classes</h1>
          <span className="bst-count">
            {rows.length} classes · {subclassRows.length.toLocaleString('en-US')} subclasses
          </span>
          <PageSheetButton label="Classes" />
        </div>
        {tabs}
        <span className="bst-spacer" />
        {search}
        <button type="button" className="bst-plain bst-btn-primary bst-btn-head" {...link(BUILDER_NEW_PATH)}>
          New character
        </button>
      </header>

      <div className="bst-body">
        <nav aria-label="Classes" className="my-dnd-vault__scroll bst-rail bst-rail--classes">
          {empty ??
            groups.map(g => (
              <section key={g.id} className="bst-group bst-group--tight">
                <h2 className="bst-label bst-label--row">
                  <span>{g.label}</span>
                  <span className="bst-mono">{g.rows.length}</span>
                </h2>
                {g.rows.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    aria-current={c.id === cls?.id ? 'page' : undefined}
                    aria-pressed={c.id === cls?.id}
                    onClick={() => selectClass(c.id)}
                    className="bst-plain bst-tier bst-tier--class"
                  >
                    <span className="bst-spacer bst-tier-name">{c.name}</span>
                    <span className="bst-tier-count">{c.hitDie}</span>
                  </button>
                ))}
              </section>
            ))}
        </nav>

        {cls && view === 'compare' ? (
          <SubclassCompare
            cls={cls}
            subs={subs}
            picked={picked}
            sources={sources}
            onToggleSource={id =>
              setSources(prev => {
                const next = new Set(prev)
                if (!next.delete(id)) next.add(id)
                return next.size === 0 ? ALL_SOURCES : next
              })
            }
            onAdd={id => setPicked([...picked, id].slice(0, MAX_COMPARED))}
            onRemove={id => setPicked(picked.filter(p => p !== id))}
            onOpen={setSubId}
            hereLevel={who?.level ?? null}
          />
        ) : cls ? (
          <>
            <div className="my-dnd-vault__scroll bst-class-main">
              <div className="bst-class-head">
                <ClassTile size="lg" />
                <div className="bst-detail-names">
                  <h2 className="bst-class-name">{cls.name}</h2>
                  <span className="bst-detail-sub">{[cls.source, cls.edition].filter(Boolean).join(' · ')}</span>
                </div>
                {stats}
              </div>
              {hiddenNotes}
              {mistakes}

              <div className="bst-class-legend">
                <h3 className="bst-label">Progression</h3>
                {progression?.rows.some(r => r.subclass) && (
                  <span className="bst-legend">
                    <span aria-hidden="true" className="bst-legend-swatch bst-legend-swatch--sub" />
                    subclass level
                  </span>
                )}
                {who && (
                  <span className="bst-legend">
                    <span aria-hidden="true" className="bst-legend-swatch bst-legend-swatch--here" />
                    {who.name} is here
                  </span>
                )}
                {whoPicker}
                <span className="bst-spacer" />
                {progression && progression.rows.length > LEVEL_PREVIEW && (
                  <button type="button" className="bst-plain bst-link" onClick={() => setAllLevels(a => !a)}>
                    {allLevels ? `Levels 1–${LEVEL_PREVIEW}` : `Levels ${LEVEL_PREVIEW + 1}–${progression.rows.length} →`}
                  </button>
                )}
              </div>
              {table}
              {features && (
                <section aria-label="Features" className="bst-class-features">
                  <h3 className="bst-label">Features</h3>
                  {features}
                </section>
              )}
              {!shelfBeside && shelf}
            </div>
            {shelfBeside && <aside aria-label={`${cls.name} subclasses`} className="my-dnd-vault__scroll bst-subshelf">{shelf}</aside>}
          </>
        ) : null}
      </div>
      {subPanel}
    </div>
  )
}
