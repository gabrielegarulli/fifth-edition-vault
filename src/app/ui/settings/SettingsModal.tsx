// The settings modal (MYDND-357): every setting the plugin has, over the pane,
// in four groups with a search; it replaced the `/settings` page.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { DEFAULT_LOOK, DESTINATIONS, pageChanged, parseLookFile, PLUGIN_TITLE, reasonOf, reported, serialiseLook } from '../../../platform'
import { Icon, useElementWidth, useLook } from '../../../platform/host'
import { PageSheetBody } from '../../../catalogs/host'
import { CampaignSections } from './CampaignSections'
import { DdbSection, FiveEToolsSection } from './ImportSections'
import { IconsArtSection, ThemeSection } from './LookSections'
import { MenuSection } from './MenuSection'
import { NativeRows, useNativeSettings, type NativeSection } from './native'
import { Section } from './primitives'

type Group = 'General' | 'Look' | 'Pages' | 'Connections'

interface Entry {
  id: string
  group: Group
  label: string
  /** What else the search matches: the settings inside, in the words a user would type. */
  terms: string
  /** Shown only where the host has the rows: the plugin's, never the web build's. */
  native?: NativeSection
  /** A route whose page has settings of its own. */
  route?: string
}

/** Every entry of the nav. A `Pages` entry per destination; Settings itself is not a page any more. */
function entries(nativeSections: readonly NativeSection[] | null): Entry[] {
  const has = (s: NativeSection) => nativeSections?.includes(s) ?? false
  const list: Entry[] = [
    { id: 'general:campaign', group: 'General', label: 'Campaign & rules', terms: 'campaign rules loadout quirk price books in play sources' },
    { id: 'general:folders', group: 'General', label: 'Folders', terms: 'note folders rules homebrew campaigns sessions', native: 'folders' },
    { id: 'general:srdNotes', group: 'General', label: 'SRD notes', terms: 'srd install notes', native: 'srdNotes' },
    { id: 'general:updates', group: 'General', label: 'Updates', terms: 'update check whats new release', native: 'updates' },
    { id: 'look:theme', group: 'Look', label: 'Theme & colours', terms: 'theme parchment vault look accent embers fire font colour color damage healing temporary hit points' },
    { id: 'look:icons', group: 'Look', label: 'Icons & art', terms: 'icons art spell schools creature tokens damage types conditions rarity colour color lucide image' },
    { id: 'look:menu', group: 'Look', label: 'Menu', terms: 'menu nav navigation rail sections tabs pages order sidebar' },
    ...DESTINATIONS.filter(d => d.path !== '/settings').map(
      (d): Entry => ({ id: `page:${d.path}`, group: 'Pages', label: d.label, terms: `page ${d.path} layout sort filters accent`, route: d.path }),
    ),
    { id: 'connections:ddb', group: 'Connections', label: 'D&D Beyond', terms: 'dnd beyond import character folder portrait relay', native: 'characters' },
    { id: 'connections:atlas', group: 'Connections', label: 'Atlas VTT', terms: 'atlas statblock template token clips jb2a', native: 'atlas' },
    { id: 'connections:sync', group: 'Connections', label: 'Sync & web', terms: 'sync web sign in account supabase', native: 'sync' },
    { id: 'connections:imports', group: 'Connections', label: 'Imports', terms: '5etools json import harvest log' },
  ]
  // D&D Beyond is listed on the web build too: its section says the settings are the plugin's.
  return list.filter(e => !e.native || has(e.native) || e.id === 'connections:ddb')
}

const GROUPS: readonly Group[] = ['General', 'Look', 'Pages', 'Connections']

/**
 * The modal. **Held inside the pane**, as `ConfirmDialog` is: `role="dialog"`
 * with `aria-modal`, focus moved in and kept in, Escape and the scrim close it,
 * and focus goes back to what opened it. Not a native `<dialog>`, whose
 * `showModal()` would make all of Obsidian inert (frame invariant 4). The
 * scrim is absolute over the plugin's root.
 *
 * Wide, the nav sits beside the section; under `NARROW` the nav is the first
 * screen and a section opens over it, with a way back.
 */
export function SettingsModal({ section, onClose }: { section: string | null; onClose: () => void }) {
  const native = useNativeSettings()
  const list = useMemo(() => entries(native?.sections ?? null), [native])
  const [current, setCurrent] = useState<string>(() => (section && list.some(e => e.id === section) ? section : 'general:campaign'))
  const [query, setQuery] = useState('')
  const [measure, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < NARROW
  const [drilled, setDrilled] = useState(section !== null)
  const titleId = useId()
  const box = useRef<HTMLDivElement | null>(null)
  const { pages } = useLook()

  // Focus in on open, and back to the opener on close if it is still there.
  useEffect(() => {
    const opener = box.current?.ownerDocument.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLElement>('input, button')?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  const q = query.trim().toLowerCase()
  const shown = q ? list.filter(e => `${e.group} ${e.label} ${e.terms}`.toLowerCase().includes(q)) : list
  const entry = list.find(e => e.id === current) ?? list[0]

  const pick = (id: string) => {
    setCurrent(id)
    setDrilled(true)
  }

  const nav = (
    <nav aria-label="Settings sections" className="settings-modal__nav">
      <label className="settings-modal__search">
        <Icon name="search" />
        <input
          type="search"
          className="bst-search"
          aria-label="Search settings"
          placeholder="Search settings"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </label>
      {GROUPS.map(group => {
        const items = shown.filter(e => e.group === group)
        if (!items.length) return null
        return (
          <div key={group} className="settings-modal__group">
            <h3 className="settings-modal__grouptitle">{group}</h3>
            {items.map(e => (
              <button
                key={e.id}
                type="button"
                className="bst-plain settings-modal__navitem"
                aria-current={e.id === entry.id ? 'true' : undefined}
                onClick={() => pick(e.id)}
              >
                <span>{e.label}</span>
                {e.route && pageChanged(pages[e.route]) ? <span className="lk-dot" role="img" aria-label="(changed)" /> : null}
              </button>
            ))}
          </div>
        )
      })}
      {shown.length === 0 ? <p className="bst-note settings-modal__none">No setting matches &ldquo;{query}&rdquo;.</p> : null}
    </nav>
  )

  return (
    <div className="settings-modal__scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div
        ref={el => {
          box.current = el
          measure(el)
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bst settings-modal"
        onKeyDown={evt => trap(evt, onClose)}
      >
        {/* Not a `<header>` or `<footer>`: inside a dialog they would read as a
            second banner and contentinfo landmark of the page (axe, MYDND-357). */}
        <div className="settings-modal__head">
          {narrow && drilled ? (
            <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => setDrilled(false)}>
              <Icon name="chevron-left" />
              <span>All settings</span>
            </button>
          ) : null}
          <h2 id={titleId} className="settings-modal__title">
            {narrow && drilled ? entry.label : 'Settings'}
          </h2>
          <button type="button" aria-label="Close settings" className="bst-plain settings-modal__close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="settings-modal__body">
          {!narrow || !drilled ? nav : null}
          {!narrow || drilled ? (
            <div className="my-dnd-vault__scroll settings-modal__content" key={entry.id}>
              <Content entry={entry} narrow={narrow} />
            </div>
          ) : null}
        </div>
        <Footer />
      </div>
    </div>
  )
}

/** Below this the nav and the section take turns. */
const NARROW = 640

function Content({ entry, narrow }: { entry: Entry; narrow: boolean }) {
  if (entry.route) {
    return (
      <Section id={entry.id} title={entry.label} file="look" narrow={narrow}>
        <PageSheetBody route={entry.route} label={entry.label} />
      </Section>
    )
  }
  switch (entry.id) {
    case 'general:campaign':
      return <CampaignSections narrow={narrow} />
    case 'look:theme':
      return <ThemeSection narrow={narrow} />
    case 'look:icons':
      return <IconsArtSection narrow={narrow} />
    case 'look:menu':
      return <MenuSection narrow={narrow} />
    case 'connections:ddb':
      return (
        <>
          <DdbSection narrow={narrow} />
          <NativeRows section="characters" />
        </>
      )
    case 'connections:imports':
      return (
        <>
          <FiveEToolsSection narrow={narrow} />
          {/* The harvest log is private (MYDND-200): guarded in place, so the SRD
              edition, which has no harvesting, drops the section and its import. */}
          {null}
        </>
      )
    default:
      return entry.native ? (
        <Section id={entry.id} title={entry.label} file="plugin data.json" narrow={narrow}>
          <NativeRows section={entry.native} />
        </Section>
      ) : null
  }
}

/**
 * "Saved as you go", and the look as a file: export it to share a table's
 * look, import one, or reset to the plugin's own. Reset asks first, in place.
 */
function Footer() {
  const { look, pages, host } = useLook()
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const file = useRef<HTMLInputElement | null>(null)

  const exportLook = () => {
    const blob = new Blob([serialiseLook({ look, pages })], { type: 'application/json' })
    const a = file.current?.ownerDocument.createElement('a')
    if (!a) return
    a.href = URL.createObjectURL(blob)
    a.download = `${PLUGIN_TITLE.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-look.json`
    a.click()
    URL.revokeObjectURL(a.href)
    setMessage('Look exported.')
  }

  const importLook = async (picked: File | undefined) => {
    if (!picked) return
    try {
      const parsed = parseLookFile(await picked.text())
      // The filters left ticked are this install's, not the file's.
      const kept = Object.fromEntries(
        Object.entries(parsed.pages).map(([route, page]) => [route, { ...page, filters: pages[route]?.filters }]),
      )
      host.replace({ look: parsed.look, pages: kept })
      setMessage('Look imported.')
    } catch (cause) {
      setMessage(reported('ACNW3M', `Not imported: ${reasonOf(cause)}`, cause))
    }
  }

  return (
    <div className="settings-modal__foot">
      <span className="bst-note settings-modal__saved">
        <Icon name="check" /> Saved as you go
      </span>
      {message ? (
        <span role="status" className="bst-note">
          {message}
        </span>
      ) : null}
      <span className="settings-modal__actions">
        <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={exportLook}>
          Export look
        </button>
        <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => file.current?.click()}>
          Import look
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          className="settings-modal__file"
          tabIndex={-1}
          aria-hidden="true"
          onChange={e => {
            void importLook(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {confirming ? (
          <span role="group" aria-label="Reset the look" className="settings-modal__confirm">
            <span className="bst-note">Every colour, icon and page setting goes back to the plugin&rsquo;s own.</span>
            <button
              type="button"
              className="bst-plain bst-btn-danger"
              onClick={() => {
                host.replace({ look: { ...DEFAULT_LOOK, embers: look.embers }, pages: {} })
                setConfirming(false)
                setMessage('Look reset.')
              }}
            >
              Reset
            </button>
            <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={() => setConfirming(true)}>
            Reset look…
          </button>
        )}
      </span>
    </div>
  )
}

/** Escape closes; Tab wraps inside the modal, over every control it holds. */
function trap(evt: KeyboardEvent<HTMLDivElement>, onClose: () => void) {
  if (evt.key === 'Escape') {
    evt.stopPropagation()
    onClose()
    return
  }
  if (evt.key !== 'Tab') return
  const stops = [
    ...evt.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ]
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (!first) return
  const active = evt.currentTarget.ownerDocument.activeElement
  if (evt.shiftKey ? active === first : active === last) {
    evt.preventDefault()
    ;(evt.shiftKey ? last : first).focus()
  }
}
