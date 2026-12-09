// Subcomponents and prose helpers for the Classes catalog page: the subclass
// shelf, narrow class list/detail views, stat strip, and table stripping.

import { useState, type ReactNode } from 'react'

import {
  groupClasses,
  groupSubclasses,
  readProgression,
  subclassesOf,
  type ClassRow,
  type SubclassRow,
} from '../../compendium'
import { Chevron } from './BestiaryCards'
import { SubclassCard } from './ClassCards'
import { NewNoteButton } from './NewNoteButton'

export type NarrowTab = 'levels' | 'subclasses' | 'features'

export function ClassStats({ cls }: { cls: ClassRow }) {
  return (
    <dl className="bst-class-stats">
      <Stat label="HIT DIE" value={cls.hitDie} />
      <Stat label="PRIMARY" value={cls.primaryAbility} />
      <Stat label="SAVES" value={cls.savingThrows.join(' ') || null} />
      <Stat label="CASTS WITH" value={cls.spellcastingAbility} />
    </dl>
  )
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="bst-class-stat">
      <dt className="bst-vital-label">{label}</dt>
      <dd className="bst-class-stat-value">{value ?? '—'}</dd>
    </div>
  )
}

export function NarrowClassDetail({
  cls,
  stats,
  subs,
  subGroups,
  narrowTab,
  onTabChange,
  onBack,
  onOpenSub,
  hiddenNotes,
  mistakes,
  progression,
  who,
  table,
  features,
}: {
  cls: ClassRow
  stats: ReactNode
  subs: readonly SubclassRow[]
  subGroups: ReturnType<typeof groupSubclasses>
  narrowTab: NarrowTab
  onTabChange: (tab: NarrowTab) => void
  onBack: () => void
  onOpenSub: (id: string) => void
  hiddenNotes: ReactNode
  mistakes: ReactNode
  progression: ReturnType<typeof readProgression>
  who: { path: string; name: string; level: number } | null
  table: ReactNode
  features: ReactNode
}) {
  return (
    <>
      <header className="bst-header bst-header--narrow">
        <div className="bst-titles bst-titles--center">
          <button type="button" aria-label="All classes" className="bst-plain bst-close bst-back" onClick={onBack}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <h1 className="bst-title">{cls.name}</h1>
          <span className="bst-count">{cls.source}</span>
        </div>
        {stats}
        <div role="group" aria-label="Section" className="bst-toggle-grid bst-toggle-grid--3">
          {(['levels', 'subclasses', 'features'] as const).map(t => (
            <button
              key={t}
              type="button"
              aria-current={narrowTab === t ? 'true' : undefined}
              className="bst-plain bst-toggle bst-toggle--tab"
              onClick={() => onTabChange(t)}
            >
              {t === 'levels' ? 'Levels' : t === 'subclasses' ? `Subclasses ${subs.length}` : 'Features'}
            </button>
          ))}
        </div>
      </header>
      <div className="my-dnd-vault__scroll">
        {hiddenNotes}
        {mistakes}
        {narrowTab === 'levels' ? (
          progression ? (
            <NarrowLevels progression={progression} hereLevel={who?.level ?? null} hereName={who?.name ?? null} />
          ) : (
            <div className="bst-pad">{table}</div>
          )
        ) : narrowTab === 'subclasses' ? (
          subGroups.map(g => (
            <section key={g.id} aria-labelledby={`sg-${g.id}`}>
              <h2 id={`sg-${g.id}`} className="bst-group-head">
                {g.label}
                <span className="bst-group-count">{g.rows.length}</span>
              </h2>
              {g.rows.map(s => (
                <button key={s.id} type="button" className="bst-plain bst-row" onClick={() => onOpenSub(s.id)}>
                  <span className="bst-row-main">
                    <span className="bst-row-name">{s.name}</span>
                    <span className="bst-row-kind">{s.source}</span>
                  </span>
                  <Chevron />
                </button>
              ))}
            </section>
          ))
        ) : (
          features
        )}
      </div>
    </>
  )
}

export function NarrowClassList({
  rows,
  subclassRows,
  groups,
  search,
  hiddenNotes,
  empty,
  onSelect,
}: {
  rows: readonly ClassRow[]
  subclassRows: readonly SubclassRow[]
  groups: ReturnType<typeof groupClasses>
  search: ReactNode
  hiddenNotes: ReactNode
  empty: ReactNode
  onSelect: (id: string) => void
}) {
  return (
    <>
      <header className="bst-header bst-header--narrow">
        <div className="bst-titles">
          <h1 className="bst-title">Classes</h1>
          <span className="bst-count">{rows.length}</span>
        </div>
        {search}
      </header>
      <div className="my-dnd-vault__scroll">
        {hiddenNotes}
        {empty ??
          groups.map(g => (
            <section key={g.id} aria-labelledby={`cg-${g.id}`}>
              <h2 id={`cg-${g.id}`} className="bst-group-head">
                {g.label}
                <span className="bst-group-count">{g.rows.length}</span>
              </h2>
              {g.rows.map(c => (
                <button key={c.id} type="button" className="bst-plain bst-row" onClick={() => onSelect(c.id)}>
                  <span className="bst-row-main">
                    <span className="bst-row-name">{c.name}</span>
                    <span className="bst-row-kind">
                      {[c.primaryAbility, `${subclassesOf(subclassRows, c, rows).length} subclasses`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="bst-row-cr">
                    <span className="bst-row-crv">{c.hitDie}</span>
                  </span>
                  <Chevron />
                </button>
              ))}
            </section>
          ))}
      </div>
    </>
  )
}

export function SubclassShelf({
  cls,
  total,
  groups,
  selectedId,
  onOpen,
  cardLine,
}: {
  cls: ClassRow
  total: number
  groups: ReturnType<typeof groupSubclasses>
  selectedId: string | null
  onOpen: (id: string) => void
  cardLine: (s: SubclassRow) => string | null
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const book = groups.find(g => g.id === 'book')
  const rest = groups.filter(g => g.id !== 'book')
  return (
    <div className="bst-subshelf-inner">
      <div className="bst-subshelf-head">
        <h2 className="bst-shelf-title">{subNoun(groups)}</h2>
        <span className="bst-mono bst-muted">{total}</span>
      </div>
      {/* The builder opens with this class picked (MYDND-308): the class it belongs to is the one shown. */}
      <NewNoteButton kind="subclass" label="subclass" prefill={{ class: cls.name, classSource: cls.source ?? '' }} />
      {total === 0 && <p className="bst-note">No subclass note names {cls.name}.</p>}
      {book?.rows.map(s => (
        <SubclassCard key={s.id} sub={s} line={cardLine(s)} selected={s.id === selectedId} onOpen={() => onOpen(s.id)} />
      ))}
      {rest.length > 0 && <h3 className="bst-label bst-subshelf-more">{book ? 'More, by source' : 'By source'}</h3>}
      {rest.map(g => {
        const isOpen = open.has(g.id)
        return (
          <section key={g.id} aria-label={g.label} className="bst-subgroup">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() =>
                setOpen(prev => {
                  const next = new Set(prev)
                  if (!next.delete(g.id)) next.add(g.id)
                  return next
                })
              }
              className="bst-plain bst-subgroup-head"
            >
              <span className="bst-subgroup-names">
                <span className="bst-subgroup-label">{g.label}</span>
                {g.sub && <span className="bst-subgroup-sub">{g.sub}</span>}
              </span>
              <span className="bst-mono bst-muted">{g.rows.length}</span>
              <Chevron down={isOpen} />
            </button>
            {isOpen &&
              g.rows.map(s => (
                <button key={s.id} type="button" aria-pressed={s.id === selectedId} className="bst-plain bst-subrow" onClick={() => onOpen(s.id)}>
                  <span className="bst-spacer">{s.name}</span>
                  <span className="bst-subcard-src">{s.source}</span>
                </button>
              ))}
          </section>
        )
      })}
    </div>
  )
}

function NarrowLevels({
  progression,
  hereLevel,
  hereName,
}: {
  progression: NonNullable<ReturnType<typeof readProgression>>
  hereLevel: number | null
  hereName: string | null
}) {
  return (
    <ol aria-label="Levels" className="bst-nlevels">
      {progression.rows.map(r => {
        const here = r.level === hereLevel
        const slots = r.slots.filter(n => n > 0).join('·')
        const extra = r.extra
          .filter(c => c.value && c.value !== '—')
          .map(c => `${c.value} ${c.header.toLowerCase()}`)
          .join(' · ')
        return (
          <li key={r.level} className={here ? 'bst-nlevel bst-nlevel--here' : 'bst-nlevel'}>
            <span className={r.subclass ? 'bst-nlevel-n bst-nlevel-n--sub' : here ? 'bst-nlevel-n bst-nlevel-n--here' : 'bst-nlevel-n'}>{r.level}</span>
            <span className="bst-row-main">
              <span className={r.subclass ? 'bst-row-name bst-nlevel-sub' : 'bst-row-name'}>{r.features || '—'}</span>
              <span className="bst-row-kind">{here && hereName ? `${hereName} is here${extra ? ` · ${extra}` : ''}` : extra}</span>
            </span>
            {slots && <span className="bst-nlevel-slots">{slots}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** "Archetypes" where the book has its own word for them — `subclass_title`. */
function subNoun(groups: ReturnType<typeof groupSubclasses>): string {
  const titles = new Set(groups.flatMap(g => g.rows).map(s => s.subclassTitle).filter(Boolean))
  const only = titles.size === 1 ? [...titles][0]! : null
  return only && !/subclass/i.test(only) ? `${only}s` : 'Subclasses'
}

/** The prose with the level table taken out, since the page draws it. */
export function withoutFirstTable(prose: string): string {
  const lines = prose.split(/\r?\n/)
  const start = lines.findIndex(l => l.trim().startsWith('|'))
  if (start < 0) return prose
  let end = start
  while (end < lines.length && lines[end].trim().startsWith('|')) end++
  return [...lines.slice(0, start), ...lines.slice(end)].join('\n')
}
