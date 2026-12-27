// The GM's Notes page, at /gm/notes: session notes, their excerpts and links.

import { useEffect, useState } from 'react'
import { Notice } from 'obsidian'

import {
  useElementWidth,
  useVaultGeneration,
  openNote,
  useObsidian,
  Markdown,
  ReadFailed,
} from '../../platform/host'
import { useSessions } from './hooks/useGm'
import { NoCampaign } from './NoCampaign'
import type { SessionNoteRow } from '../../campaign'
import { useCampaignHost } from '../../campaign/host'
import { reasonOf, reported } from '../../platform'

/**
 * Session notes, at `/gm/notes`.
 *
 * ## What single-player deletes
 *
 * `campaign_note` carried two kinds — GM notes and **player-facing
 * broadcasts** — and Realtime was enabled on the table so a broadcast could
 * appear on a player's screen mid-session. With one seat there is nobody to
 * broadcast to, so the `kind` column collapses and the banner has no analogue.
 * What survives is the half that was always just writing things down.
 *
 * ## It creates notes and then gets out of the way
 *
 * **There is no editor here, and that is the decision.** Obsidian is the
 * editor — it has the GM's snippets, their templates, their hotkeys and their
 * backlinks, and a textarea in a pane would be a worse one with none of that.
 * So this page lists, creates with a skeleton, and opens. Writing a second
 * markdown editor inside a markdown editor is the kind of thing worth noticing
 * before doing.
 *
 * That is also why a session note's prose is in the **body** and not in a
 * fence: it has to be readable and editable in the note itself.
 *
 * ## The board (MYDND-93)
 *
 * The "Notes · sessions and a preview" board of the all-sections canvas: the
 * notes as cards by month — date, title, the first lines the GM wrote, its
 * links — and beside them the chosen note rendered by Obsidian, with its links
 * and "Open in Obsidian". A click previews, a double click opens.
 *
 * ## What is read, and when (MYDND-314)
 *
 * The cards' first lines are read for the newest `READ_NOTES` only, one read
 * each, so a long campaign does not read every note it ever wrote on mount.
 * A note past them is read **when it is picked**, once per vault generation,
 * so any note previews, and its card gains its first lines from that read. What
 * a note said stays up while it is read again, and one that cannot be read says
 * so in its own preview, whatever became of the others (MYDND-459).
 *
 * The search matches what the list already holds — title, date, month,
 * session number — and never the bodies, which would mean reading them all.
 */
export default function GmNotesPage() {
  const app = useObsidian()
  const { activity, activeCampaignId } = useCampaignHost()
  const generation = useVaultGeneration()
  const { sessions, create } = useSessions()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [bodies, setBodies] = useState<{ key: string; byPath: Record<string, ReadNote> } | null>(null)
  const [picks, setPicks] = useState<{ generation: number; byPath: Record<string, ReadNote> } | null>(null)
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH

  const shown = filterSessions(sessions, query)
  // A pick the search has hidden gives way to the first match, not to nothing.
  const selected = shown.find(s => s.id === picked) ?? shown[0] ?? null

  // The newest notes' bodies, for their first lines and the preview: one read
  // each, at most `READ_NOTES` — the same trade `/gm/party` makes for vitals.
  const read = sessions.slice(0, READ_NOTES)
  const key = `${read.map(s => s.path).join('|')}:${generation}`
  useEffect(() => {
    if (read.length === 0) return
    let cancelled = false
    async function run() {
      const byPath: Record<string, ReadNote> = {}
      for (const s of read) byPath[s.path] = await readNote(activity, s.path)
      if (!cancelled) setBodies({ key, byPath })
    }
    void run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` covers `read`
  }, [key, activity])

  // The picked note, when it is past the newest: read on its own, once per
  // generation. Only the preview wants it, so the narrow board never asks.
  const lazy = !narrow && selected && !read.some(s => s.path === selected.path) ? selected.path : null
  const picksNow = picks?.generation === generation ? picks.byPath : null
  const lazyKnown = lazy !== null && picksNow !== null && lazy in picksNow
  useEffect(() => {
    if (lazy === null || lazyKnown) return
    let cancelled = false
    void readNote(activity, lazy).then(note => {
      // A read the GM has clicked past, or that the vault has moved under, is dropped.
      if (cancelled) return
      setPicks(prev => ({ generation, byPath: { ...(prev?.generation === generation ? prev.byPath : {}), [lazy]: note } }))
    })
    return () => {
      cancelled = true
    }
  }, [lazy, lazyKnown, generation, activity])

  if (!activeCampaignId) return <NoCampaign what="session notes" />

  // The next number, from what is already there — so a GM who numbers their
  // sessions does not have to remember where they got to, and one who does not
  // never sees the field.
  const highest = sessions.reduce((max, s) => Math.max(max, s.session ?? 0), 0)
  /** A note as last read: `undefined` before its first read. */
  const known = (path: string): ReadNote | undefined => bodies?.byPath[path] ?? picks?.byPath[path]
  const body = (path: string): string | null => known(path)?.text ?? null
  const preview = selected ? known(selected.path) : undefined
  const filtering = query.trim() !== ''

  const add = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const path = await create(title.trim() || undefined, highest > 0 ? highest + 1 : null)
      // The next title, typed while this one was being written, stays (MYDND-474).
      setTitle(now => (now === title ? '' : now))
      if (path) openNote(app, path)
    } catch (error) {
      new Notice(reported('W6HT4R', `Could not create the session note: ${reasonOf(error)}`, error))
    } finally {
      setBusy(false)
    }
  }

  const months = groupByMonth(shown)

  const search =
    sessions.length > 0 ? (
      <input
        type="search"
        aria-label="Filter session notes"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Filter by title, date or #…"
        className={narrow ? 'bst-search' : 'bst-search bst-search--notes'}
      />
    ) : null

  const form = (
    <div className={narrow ? 'bst-log-compose' : 'bst-log-compose bst-notes-form'}>
      <input
        type="text"
        value={title}
        placeholder={`Session ${highest + 1}${narrow ? '' : ' — title it now or later'}`}
        aria-label="Session title"
        className="bst-input"
        onChange={e => setTitle(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') void add()
        }}
      />
      <button type="button" className="bst-plain bst-btn-primary bst-btn-sm" disabled={busy} onClick={() => void add()}>
        New session note
      </button>
    </div>
  )

  return (
    <div ref={paneRef} className="bst">
      <header className={narrow ? 'bst-header bst-header--narrow' : 'bst-header'}>
        <div className="bst-titles">
          <h1 className="bst-title">Session notes</h1>
          <span className="bst-count">
            {filtering ? `${shown.length} of ` : ''}
            {sessions.length} {sessions.length === 1 ? 'note' : 'notes'}
          </span>
        </div>
        {!narrow && <span className="bst-spacer" />}
        {search}
        {form}
      </header>

      <div className="bst-body">
        <div className={narrow ? 'my-dnd-vault__scroll' : 'my-dnd-vault__scroll bst-notes-main'}>
          {sessions.length === 0 ? (
            <p className="bst-empty">
              <strong>No session notes yet</strong>
              They live in <code>{activity.sessionsFolder()}/</code>, as ordinary notes — so your templates, backlinks and the graph
              all work on them.
            </p>
          ) : shown.length === 0 ? (
            <p className="bst-empty">
              <strong>No session note matches “{query.trim()}”</strong>
              The filter looks at titles, dates and session numbers, not at what the notes say.
            </p>
          ) : narrow ? (
            shown.map(s => (
              <button key={s.id} type="button" className="bst-plain bst-nrow-note" onClick={() => openNote(app, s.path)}>
                <DateTile date={s.date} />
                <span className="bst-row-main">
                  <span className="bst-row-name">{s.title}</span>
                  <span className="bst-row-kind">{excerptOf(body(s.path)) ?? meta(s)}</span>
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="bst-chevron">
                  <path d="M7 17L17 7 M8 7h9v9" />
                </svg>
              </button>
            ))
          ) : (
            months.map(m => (
              <section key={m.label} aria-label={m.label} className="bst-col bst-col--gap">
                <h2 className="bst-label">{m.label}</h2>
                <div className="bst-notes-grid">
                  {m.rows.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={selected?.id === s.id}
                      className="bst-plain bst-notecard"
                      onClick={() => setPicked(s.id)}
                      onDoubleClick={() => openNote(app, s.path)}
                    >
                      <DateTile date={s.date} />
                      <span className="bst-notecard-body">
                        <strong className="bst-notecard-title">{s.title}</strong>
                        {excerptOf(body(s.path)) && <span className="bst-notecard-excerpt">{excerptOf(body(s.path))}</span>}
                        <span className="bst-notecard-meta">{meta(s, body(s.path))}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>

        {!narrow && selected && (
          <aside aria-label={`${selected.title} preview`} className="bst-detail bst-notes-aside">
            <div className="bst-detail-head">
              <span className="bst-mono bst-notes-path">{selected.path}</span>
              <h2 className="bst-detail-name">{selected.title}</h2>
              <span className="bst-detail-sub">
                {[selected.date ? longDate(selected.date) : 'Undated', selected.session !== null ? `session ${selected.session}` : null, selected.campaignId === null ? 'no campaign' : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <div className="my-dnd-vault__scroll bst-detail-scroll">
              {preview === undefined ? (
                <p className="bst-prose">Reading the note…</p>
              ) : preview.error ? (
                <ReadFailed error={preview.error} canvas />
              ) : preview.text === null ? (
                <p className="bst-prose">This note couldn’t be read — open it.</p>
              ) : (
                <Markdown markdown={body(selected.path) ?? ''} sourcePath={selected.path} className="bst-prose bst-entry-desc bst-spell-prose" />
              )}
              {linksOf(body(selected.path)).length > 0 && (
                <section aria-label="Links in this note">
                  <h3 className="bst-section-title">Links in this note</h3>
                  <div className="bst-notes-links">
                    {linksOf(body(selected.path)).map(l => (
                      <button key={l} type="button" className="bst-plain bst-pill" onClick={() => void app.workspace.openLinkText(l, selected.path)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <div className="bst-detail-foot">
              <span className="bst-note">Obsidian is the editor — your templates, hotkeys and backlinks.</span>
              <div className="bst-foot-row">
                <button type="button" className="bst-plain bst-btn-primary" onClick={() => openNote(app, selected.path)}>
                  Open in Obsidian
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>
      {narrow && <footer className="bst-bfoot bst-note">Opens in Obsidian — this pane lists and creates, it doesn’t edit.</footer>}
    </div>
  )
}

/** A session note's body, null when there is no such file, or why it could not be read. */
interface ReadNote {
  text: string | null
  error: string | null
}

async function readNote(activity: { readSession: (path: string) => Promise<string | null> }, path: string): Promise<ReadNote> {
  try {
    return { text: await activity.readSession(path), error: null }
  } catch (err) {
    return { text: null, error: reported('V92ZK9', `Could not read ${path}: ${reasonOf(err)}`, err) }
  }
}

/** Below this the cards become rows and the preview goes (the narrow board). */
const WIDE_WIDTH = 900
/** The newest notes whose bodies are read for a card's first lines; older ones are read when picked. */
const READ_NOTES = 24

function DateTile({ date }: { date: string | null }) {
  if (!date) {
    return (
      <span aria-hidden="true" className="bst-datetile">
        <span className="bst-datetile-n">—</span>
      </span>
    )
  }
  const d = new Date(`${date}T12:00:00`)
  return (
    <span aria-hidden="true" className="bst-datetile">
      <span className="bst-datetile-n">{d.getDate()}</span>
      <span className="bst-datetile-m">{d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase()}</span>
    </span>
  )
}

const longDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const monthOf = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

/**
 * The notes a filter keeps, in their order: case-insensitive, on the title, the
 * ISO date, the month and long date as the page writes them, and the session
 * number (`#12`, `session 12`). Never the body: that would read every note.
 */
export function filterSessions(rows: SessionNoteRow[], query: string): SessionNoteRow[] {
  const q = query.trim().toLowerCase()
  if (!q) return rows
  return rows.filter(r =>
    [r.title, r.date ? `${r.date} ${monthOf(r.date)} ${longDate(r.date)}` : 'undated', r.session !== null ? `#${r.session} session ${r.session}` : '']
      .join('\n')
      .toLowerCase()
      .includes(q),
  )
}

/** `October 2026` per month, newest first; undated notes last. A note with no campaign is shown everywhere. */
function groupByMonth(rows: SessionNoteRow[]): Array<{ label: string; rows: SessionNoteRow[] }> {
  const out = new Map<string, SessionNoteRow[]>()
  for (const r of rows) {
    const label = r.date ? monthOf(r.date) : 'Undated'
    out.set(label, [...(out.get(label) ?? []), r])
  }
  return [...out].map(([label, list]) => ({ label, rows: list }))
}

/** The first lines a GM wrote: past the heading, the skeleton's own headings and blank lines. */
export function excerptOf(body: string | null): string | null {
  if (!body) return null
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#') || t.startsWith('---')) continue
    const plain = t
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/[*_`>]/g, '')
      .replace(/^[-+] /, '')
      .trim()
    if (plain) return plain.length > 140 ? `${plain.slice(0, 139)}…` : plain
  }
  return null
}

/** Every distinct `[[link]]` in the body, by target, in order. */
export function linksOf(body: string | null): string[] {
  if (!body) return []
  const out: string[] = []
  for (const m of body.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) {
    const target = m[1].trim()
    if (target && !out.includes(target)) out.push(target)
  }
  return out
}

function meta(s: SessionNoteRow, body: string | null = null): string {
  const links = linksOf(body).length
  return [
    s.session !== null ? `#${s.session}` : null,
    links > 0 ? `${links} ${links === 1 ? 'link' : 'links'}` : null,
    // A note with no campaign is shown under every campaign rather than nowhere —
    // far likelier to be written before a campaign was chosen than for another table.
    s.campaignId === null ? 'no campaign' : null,
    s.date ? null : 'undated',
  ]
    .filter(Boolean)
    .join(' · ')
}
