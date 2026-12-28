// The activity log and session notes: one log note per day, its fence, and
// the append every surface records through.

import {
  DEFAULT_SESSIONS_FOLDER,
  extractFence,
  fromYaml,
  LOG_FOLDER,
  mappingForWrite,
  mappingListForWrite,
  noteName,
  num,
  parseNote,
  readFenceForWrite,
  serialiseNote,
  setFenceText,
  type StateVault,
  str,
  toYaml,
  uniqueName,
} from '../../platform'

/**
 * The activity log and the session notes — the two GM surfaces that are just
 * writing things down.
 *
 * ## One module, because they are one shape
 *
 * `the-vault` keeps them in two tables for two different reasons.
 * `activity_log` is append-only machine-written events (`component_harvested`,
 * `item_bought`); `campaign_note` is prose a human typed, with a `kind` column
 * separating GM notes from **player-facing broadcasts**. Realtime is enabled on
 * the second one, which is the whole reason it is a table rather than a text
 * field.
 *
 * Single-player deletes the half that made them different. With one seat there
 * is nobody to broadcast *to*, so `kind` collapses, the banner has no analogue,
 * and what is left on both sides is "append an entry under a campaign, with a
 * timestamp". That is one shape, so it is one module — and a vault is better at
 * it than Postgres was, because the entries are then searchable, linkable and in
 * the same graph as the lore they are about.
 *
 * ## A day is the note, and an entry is a line in it
 *
 * **Not a note per event.** A session generates dozens of them — every harvest,
 * every purchase, every rest — and a thousand two-line notes would make the
 * vault's file list useless and its graph unreadable. A note per *day* per
 * campaign is what a GM would have written anyway, and it is the granularity
 * Obsidian's daily-note habit already expects.
 *
 * So the log is `log/<campaign>/<date>.md`, entries in a ` ```vault-log ` fence,
 * newest last. One `append` is one `vault.write`, which reads the day's note,
 * adds a line and writes it back — the primitive ADR 0003 insists on.
 *
 * ## Session notes are notes, not records
 *
 * A session note is prose, so it lives in the **body** and not in a fence. The
 * only structure is its frontmatter — the campaign, the date, a title — because
 * that is what a Base can table. Writing a GM's prose into YAML would make it
 * unreadable in the one application whose whole point is reading markdown.
 */

export const LOG_FENCE = 'vault-log'
/** The default sessions folder. The one in use is `Activity.sessionsFolder()` (MYDND-184). */
export const SESSIONS_FOLDER = DEFAULT_SESSIONS_FOLDER

/** The event kinds the app itself writes. A GM's own note is `note`. */
export const ACTIVITY_KINDS = [
  'note',
  'rest',
  'damage',
  'heal',
  'level',
  'harvest',
  'craft',
  'buy',
  'sell',
  'transfer',
  'encounter',
  // A thrown roll, as the dice landed (MYDND-27). Written by `RollProvider`,
  // one line per roll, after any intervention has been settled.
  'roll',
] as const

export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export interface ActivityEntry {
  /** ISO 8601. Written, never inferred at read time. */
  at: string
  kind: ActivityKind
  /** One line, as it should read in the log. */
  text: string
  /** The character it happened to, as a note name. `null` for a party event. */
  character?: string | null
  /** Anything worth keeping that is not prose — a price, a count, a DC. */
  detail?: Record<string, unknown>
}

/** An entry with the day's note it was read from, which its time alone does not say (MYDND-507). */
export interface LoggedEntry extends ActivityEntry {
  day: string
}

export interface LogDay {
  /** The note's slug — the date, `2026-10-07`. */
  date: string
  path: string
  entries: ActivityEntry[]
}

export interface SessionNoteRow {
  /** The note's slug, which is its identity. */
  id: string
  path: string
  title: string
  /** ISO date, or `null` when somebody edited it to nonsense. */
  date: string | null
  campaignId: string | null
  /** Session number, when the GM numbered it. */
  session: number | null
}

export interface Activity {
  /** Where session notes are read from and created, as the settings have it (MYDND-184). */
  sessionsFolder(): string
  /** Every logged day for a campaign, newest first. No file reads. */
  days(campaignId: string): string[]
  /** One day's entries. One file read. */
  day(campaignId: string, date: string): Promise<LogDay>
  /** Recent entries across days, newest first. Reads `limit` days at most. */
  recent(campaignId: string, days?: number): Promise<LoggedEntry[]>
  /** Append one entry to today's note. One file write. */
  append(campaignId: string, entry: Omit<ActivityEntry, 'at'> & { at?: string }): Promise<ActivityEntry>

  /** Session notes for a campaign, newest first. Frontmatter only. */
  sessions(campaignId: string | null): SessionNoteRow[]
  /** Create a session note. Returns its path. */
  createSession(input: { campaignId: string | null; title?: string; session?: number | null }): Promise<string>
  /**
   * A session note's body, frontmatter taken off, for the preview and the
   * card's first lines (MYDND-93). One file read. **A reader degrades**: a note
   * whose frontmatter will not parse still shows its text, and a missing note
   * is `null`. Nothing here writes.
   */
  readSession(path: string): Promise<string | null>
}

/** `2026-10-07` from a Date, in local time — a GM's day, not UTC's. */
export function dayKey(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The hour a new day of the log starts, in local time: a game that runs past midnight is still one evening (MYDND-507). */
export const LOG_DAY_STARTS = 5

/** The day the log files a moment under: `dayKey`, with the small hours counted as the evening before. */
export function logDay(date: Date): string {
  if (date.getHours() >= LOG_DAY_STARTS) return dayKey(date)
  return dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1))
}

const isKind = (v: unknown): v is ActivityKind =>
  typeof v === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(v)

/**
 * Entries out of a fence.
 *
 * **A reader degrades** (ADR 0003): a malformed fence is an empty day, not an
 * exception, because a log somebody broke by hand must not take out the GM page.
 * An entry missing its text is dropped — a blank line in a log is worse than a
 * shorter log.
 */
export function parseEntries(text: string | null | undefined): ActivityEntry[] {
  if (!text) return []
  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch {
    return []
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { entries?: unknown })?.entries)
      ? ((parsed as { entries: unknown[] }).entries)
      : []

  const out: ActivityEntry[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const text = str(row.text)
    if (!text) continue
    out.push({
      at: str(row.at) ?? '',
      // An unrecognised kind becomes `note` rather than being passed through:
      // the filter chips are a closed vocabulary and a typo'd kind renders as a
      // chip nobody can ever match. Same rule `feats.ts` follows for `kind`.
      kind: isKind(row.kind) ? row.kind : 'note',
      text,
      character: str(row.character),
      detail:
        row.detail && typeof row.detail === 'object' && !Array.isArray(row.detail)
          ? (row.detail as Record<string, unknown>)
          : undefined,
    })
  }
  return out
}

/**
 * A day's log for `append`, as the rows stand in the note (MYDND-369).
 *
 * **Not `parseEntries`.** That is the reader's, and it degrades: YAML it cannot
 * parse is `[]`, a row with no `text` is skipped, an unknown kind reads as
 * `note`. `append` used to write its result back, so one bad hand edit lost the
 * day at the next roll, and every roll rewrote the rows it skipped or renamed.
 * Here the rows are kept as written, unknown kinds and all, and appended to.
 *
 * Refuses, as a writer must (ADR 0003 rule 2), what it cannot keep: YAML that
 * does not parse, a fence that is neither a list nor `{entries: […]}`, and an
 * entry that is not a mapping. Keys beside `entries` are kept too.
 */
function logForWrite(
  markdown: string,
  where: string,
): { entries: Record<string, unknown>[]; rest: Record<string, unknown> } {
  const raw = readFenceForWrite(markdown, LOG_FENCE, where)
  if (raw === null) return { entries: [], rest: {} }
  if (Array.isArray(raw)) return { entries: mappingListForWrite(raw, LOG_FENCE, 'the entries', where) ?? [], rest: {} }
  const root = mappingForWrite(raw, LOG_FENCE, 'the block', where) ?? {}
  const { entries, ...rest } = root
  return { entries: mappingListForWrite(entries, LOG_FENCE, '`entries`', where) ?? [], rest }
}

/** The fence body for a day. Entries only — the date is the note's name. */
export function serialiseEntries(entries: readonly ActivityEntry[]): Record<string, unknown> {
  return {
    entries: entries.map(e => {
      const row: Record<string, unknown> = { at: e.at, kind: e.kind, text: e.text }
      if (e.character) row.character = e.character
      if (e.detail && Object.keys(e.detail).length > 0) row.detail = e.detail
      return row
    }),
  }
}

/**
 * One entry's lines as they sit inside the day's fence: `toYaml` of the whole
 * block lays a list item out the same way whatever comes before it, so the
 * lines of `{entries: [row]}` after its `entries:` key are this row's lines in
 * any day (MYDND-379; `activityAppend.test.ts` holds it byte for byte).
 */
function entryLines(row: Record<string, unknown>): string {
  const yaml = toYaml({ entries: [row] })
  return yaml.slice(yaml.indexOf('\n') + 1).trimEnd()
}

/** How many days' fences `append` remembers. Today's is the one that matters. */
const WRITTEN_KEPT = 8

interface WrittenFence {
  /** The fence's text, between its backtick lines, as written. */
  text: string
  /** Its rows, raw: `entry_count`. */
  count: number
}

export function createActivity(
  vault: StateVault,
  now: () => Date = () => new Date(),
  sessionsFolder: () => string = () => SESSIONS_FOLDER,
): Activity {
  const folderFor = (campaignId: string): string => `${LOG_FOLDER}/${campaignId}`

  /**
   * The fence text this store last wrote to each day, and its row count
   * (MYDND-379). An append whose note still holds exactly that text adds its
   * lines without parsing or re-stringifying the day, which cost ~72 ms a roll
   * at 160 entries; anything else goes through `logForWrite`.
   */
  const written = new Map<string, WrittenFence>()

  const days = (campaignId: string): string[] =>
    vault
      .notesIn(folderFor(campaignId))
      .map(n => n.slug)
      // Lexicographic on `YYYY-MM-DD` is chronological, which is the whole
      // reason the date is the note's name in that order.
      .sort((a, b) => b.localeCompare(a))

  const day = async (campaignId: string, date: string): Promise<LogDay> => {
    const path = `${folderFor(campaignId)}/${date}.md`
    const markdown = await vault.read(path)
    return { date, path, entries: parseEntries(extractFence(markdown ?? '', LOG_FENCE)) }
  }

  const recent = async (campaignId: string, limit = 14): Promise<LoggedEntry[]> => {
    const out: LoggedEntry[] = []
    for (const date of days(campaignId).slice(0, limit)) {
      const loaded = await day(campaignId, date)
      out.push(...loaded.entries.map(entry => ({ ...entry, day: date })))
    }
    // Newest first across days. Entries within a day are stored oldest-first
    // because that is how a log reads when you open the note itself.
    return out.sort((a, b) => b.at.localeCompare(a.at))
  }

  const append = async (
    campaignId: string,
    entry: Omit<ActivityEntry, 'at'> & { at?: string },
  ): Promise<ActivityEntry> => {
    // Stamped here, once, and closed over — never inside the transform.
    // `Vault.process` re-runs a transform if the file changed underneath.
    const stamp = now()
    const at = entry.at ?? stamp.toISOString()
    const full: ActivityEntry = { ...entry, at }
    const path = `${folderFor(campaignId)}/${logDay(stamp)}.md`

    const row = serialiseEntries([full]).entries as Record<string, unknown>[]
    let wrote = null as WrittenFence | null
    await vault.write(path, markdown => {
      const doc = parseNote(markdown)
      const known = written.get(path)
      let fence: WrittenFence
      if (known && extractFence(markdown, LOG_FENCE) === known.text) {
        // The fence is the very text this store wrote, so it was read strictly
        // then and is unchanged since: add the new lines, parse nothing.
        fence = { text: `${known.text}\n${entryLines(row[0])}`, count: known.count + 1 }
      } else {
        // Anything else (the day's first write this session, a hand edit, a
        // Sync pull, another device) is read strictly, as MYDND-369 has it.
        const log = logForWrite(markdown, path)
        const entries = [...log.entries, ...row]
        // `entries` last, so the fast path's lines land at the end of the list.
        fence = { text: toYaml({ ...log.rest, entries }).trimEnd(), count: entries.length }
      }
      wrote = fence
      const frontmatter = {
        ...doc.frontmatter,
        // Written so a Base can table the log without parsing a fence, and so
        // the note says what it is when opened on its own.
        title: logDay(stamp),
        campaign: campaignId,
        date: logDay(stamp),
        entry_count: fence.count,
      }
      return serialiseNote({ frontmatter, body: setFenceText(doc.body, LOG_FENCE, fence.text) })
    })
    // Remembered once the write has landed, from the transform's last run:
    // `Vault.process` may run it more than once.
    if (wrote) {
      written.delete(path)
      written.set(path, wrote)
      if (written.size > WRITTEN_KEPT) written.delete(written.keys().next().value as string)
    }

    return full
  }

  const sessions = (campaignId: string | null): SessionNoteRow[] =>
    vault
      .notesIn(sessionsFolder())
      .map(note => ({
        id: note.slug,
        path: note.path,
        title: str(note.frontmatter.title) ?? note.slug,
        date: str(note.frontmatter.date),
        campaignId: str(note.frontmatter.campaign),
        session: num(note.frontmatter.session),
      }))
      // A session note with no campaign is shown under every campaign rather
      // than nowhere: it is far likelier to be one somebody wrote before
      // choosing a campaign than one that belongs to a different table.
      .filter(row => campaignId === null || row.campaignId === null || row.campaignId === campaignId)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id.localeCompare(a.id))

  const createSession = async (input: {
    campaignId: string | null
    title?: string
    session?: number | null
  }): Promise<string> => {
    const stamp = now()
    const date = logDay(stamp)
    const base = noteName(input.title?.trim() || `Session ${date}`)
    const taken = new Set(vault.notesIn(sessionsFolder()).map(n => n.slug))
    const name = uniqueName(base, taken)
    const path = `${sessionsFolder()}/${name}.md`

    await vault.write(path, markdown => {
      // Appends to an existing note rather than replacing it — `uniqueName`
      // should have prevented a collision, but a GM may have created the file
      // between the listing and the write, and a session's prose has no undo.
      const doc = parseNote(markdown)
      const frontmatter: Record<string, unknown> = {
        ...doc.frontmatter,
        title: name,
        date,
      }
      if (input.campaignId) frontmatter.campaign = input.campaignId
      if (typeof input.session === 'number') frontmatter.session = input.session

      // Prose in the body, never in a fence. Writing a GM's notes into YAML
      // would make them unreadable in the one application whose point is
      // reading markdown.
      const body = doc.body.trim() === '' ? `\n# ${name}\n\n## What happened\n\n\n## Threads\n\n\n` : doc.body
      return serialiseNote({ frontmatter, body })
    })

    return path
  }

  const readSession = async (path: string): Promise<string | null> => {
    const markdown = await vault.read(path)
    if (markdown === null) return null
    try {
      return parseNote(markdown).body
    } catch {
      // `parseNote` refuses frontmatter it could not write back; reading it is fine.
      return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    }
  }

  return { sessionsFolder, days, day, recent, append, sessions, createSession, readSession }
}
