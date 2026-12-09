import { createContext, useContext, useId, useMemo, useState, type ReactNode } from 'react'

import { clipGroups, searchClips, type ClipEntry } from '../model/clip'
import type { ClipLibrary } from '../obsidian/clips'

/**
 * The effect clips this install offers (MYDND-325): the full edition's host
 * passes the library its settings name; the SRD edition, the web build and the
 * harness pass none, and the Effect picker then offers no clip.
 */
const ClipLibraryContext = createContext<ClipLibrary | null>(null)

export function ClipLibraryProvider({ value, children }: { value: ClipLibrary | null; children: ReactNode }) {
  return <ClipLibraryContext.Provider value={value}>{children}</ClipLibraryContext.Provider>
}

export const useClipLibrary = (): ClipLibrary | null => useContext(ClipLibraryContext)

/** How many clips are drawn at once; "Show more" adds as many again. JB2A has two thousand. */
export const CLIPS_PER_PAGE = 48

/**
 * Browses the clip library for one row (MYDND-325): a search over folder and
 * name, a first-folder list, and a grid of JB2A's stills, each a button naming
 * its clip. Read once when opened, never in every render of the sheet.
 *
 * Every clip is a real button with its name as its label, so the grid works by
 * Tab and a screen reader reads what each one is; the still is decoration
 * (`alt=""`). A clip with no still shows its name alone.
 */
export function ClipBrowser({
  library,
  current,
  onPick,
}: {
  library: ClipLibrary
  current: string | null
  onPick: (path: string) => void
}) {
  // The folder is walked once per opening: the picker mounts this only while open.
  const [entries] = useState<ClipEntry[]>(() => library.list())
  const groups = useMemo(() => clipGroups(entries), [entries])
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [shown, setShown] = useState(CLIPS_PER_PAGE)
  const found = useMemo(() => searchClips(entries, query, group), [entries, query, group])
  const id = useId()

  if (entries.length === 0) {
    return (
      <p className="m-0 text-smaller text-muted">
        No clips in “{library.folder()}”. Set the effect clips folder in this plugin’s settings.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-smaller text-normal" htmlFor={`${id}-search`}>
        Search clips
        <input
          id={`${id}-search`}
          type="search"
          value={query}
          placeholder="fire explosion"
          onChange={e => {
            setQuery(e.target.value)
            setShown(CLIPS_PER_PAGE)
          }}
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-smaller text-normal" htmlFor={`${id}-group`}>
        Folder
        <select
          id={`${id}-group`}
          className="dropdown"
          value={group}
          onChange={e => {
            setGroup(e.target.value)
            setShown(CLIPS_PER_PAGE)
          }}
        >
          <option value="">All</option>
          {groups.map(g => (
            <option key={g} value={g}>
              {g.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </label>
      <p className="m-0 text-smaller text-muted" aria-live="polite">
        {found.length === 1 ? '1 clip' : `${found.length} clips`}
      </p>
      <ul className="m-0 grid max-h-80 list-none grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-1 overflow-y-auto p-0">
        {found.slice(0, shown).map(entry => {
          const still = entry.thumb ? library.imageUrl(entry.thumb) : null
          const chosen = entry.path === current
          return (
            <li key={entry.path} className="flex">
              <button
                type="button"
                aria-pressed={chosen}
                title={entry.path}
                className={`flex h-auto w-full flex-col items-stretch gap-1 p-1 text-left whitespace-normal ${chosen ? 'outline outline-2 outline-interactive-accent' : ''}`}
                onClick={() => onPick(entry.path)}
              >
                {still ? (
                  <img src={still} alt="" loading="lazy" decoding="async" className="aspect-square w-full object-contain" />
                ) : null}
                <span className="text-smaller break-words">{entry.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {found.length > shown ? (
        <button type="button" onClick={() => setShown(n => n + CLIPS_PER_PAGE)}>
          Show {Math.min(CLIPS_PER_PAGE, found.length - shown)} more
        </button>
      ) : null}
    </div>
  )
}
