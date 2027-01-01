// Settings › Menu (MYDND-337): the user builds the sections every nav draws,
// and places each page in one, by dragging or by the buttons beside it.
import { useMemo, useRef, useState, type DragEvent } from 'react'

import {
  addSection,
  MENU_NAME_MAX,
  movePage,
  moveSection,
  nextIcon,
  nudgePage,
  PHONE_TABS,
  removeSection,
  resolveMenu,
  shiftPage,
  toMenuSettings,
  updateSection,
  type MenuSettings,
} from '../../../platform'
import { Icon, useDestinations, useLook } from '../../../platform/host'
import { Section } from './primitives'

/** What is being dragged: a page by its path, or a section by its id. */
type Dragged = { kind: 'page'; path: string } | { kind: 'section'; id: string }

/**
 * The builder. A card per section, its pages listed in it; the user's edits
 * save as they go, as every setting in the modal does, into the look's store
 * (`data.json`, or a player's browser).
 *
 * **Dragging is never the only way** (WCAG 2.2's 2.5.7, kept under 2.1 AA):
 * each page has buttons to go up, down, and to the section before or after;
 * each section, up and down.
 * Every move is said in a live region, since a drop moves focus nowhere.
 *
 * It edits the menu as this edition draws it, every page placed: what the
 * stored menu leaves out is in More pages, and saving writes that section too.
 */
export function MenuSection({ narrow }: { narrow: boolean }) {
  const { menu, host } = useLook()
  const destinations = useDestinations()
  const sections = useMemo(() => resolveMenu(menu, { destinations, keepEmpty: true }), [menu, destinations])
  const working = useMemo(() => toMenuSettings(sections), [sections])
  const [said, setSaid] = useState('')
  const dragged = useRef<Dragged | null>(null)
  const [dropAt, setDropAt] = useState<string | null>(null)

  const save = (next: MenuSettings | undefined, words?: string) => {
    host.setMenu(next)
    if (words) setSaid(words)
  }
  const labelOf = (path: string) => sections.flatMap(s => s.pages).find(d => d.path === path)?.label ?? path
  const nameOf = (id: string) => sections.find(s => s.id === id)?.name ?? ''
  const sectionHolding = (path: string) => working.find(s => s.pages.includes(path))

  const tabs = sections.filter(s => s.pages.length > 0)
  const phone = [...tabs.slice(0, PHONE_TABS).map(s => s.name), tabs.length > PHONE_TABS ? 'More' : 'Settings']

  const startDrag = (what: Dragged) => (evt: DragEvent) => {
    dragged.current = what
    evt.dataTransfer?.setData('text/plain', what.kind === 'page' ? what.path : what.id)
    if (evt.dataTransfer) evt.dataTransfer.effectAllowed = 'move'
  }
  const endDrag = () => {
    dragged.current = null
    setDropAt(null)
  }
  const over = (key: string) => (evt: DragEvent) => {
    if (!dragged.current) return
    evt.preventDefault()
    evt.stopPropagation()
    if (dropAt !== key) setDropAt(key)
  }
  /** A drop on a page row: a page goes before it; a section goes where that row's section is. */
  const dropOnPage = (sectionId: string, before: string) => (evt: DragEvent) => {
    const what = dragged.current
    if (!what) return
    evt.preventDefault()
    evt.stopPropagation()
    endDrag()
    if (what.kind === 'page') {
      if (what.path !== before) save(movePage(working, what.path, sectionId, before), `${labelOf(what.path)} moved to ${nameOf(sectionId)}.`)
    } else dropSection(what.id, sectionId)
  }
  /** A drop on a card: a page goes last in it; a section takes its place. */
  const dropOnCard = (sectionId: string) => (evt: DragEvent) => {
    const what = dragged.current
    if (!what) return
    evt.preventDefault()
    endDrag()
    if (what.kind === 'page') save(movePage(working, what.path, sectionId), `${labelOf(what.path)} moved to ${nameOf(sectionId)}.`)
    else dropSection(what.id, sectionId)
  }
  const dropSection = (id: string, onto: string) => {
    if (id === onto) return
    save(moveSection(working, id, working.findIndex(s => s.id === onto)), `${nameOf(id)} moved.`)
  }

  return (
    <Section id="look:menu" title="Menu" file="look" narrow={narrow}>
      <p className="bst-note">
        The sections down the rail, and the phone’s tabs: the first {PHONE_TABS} with pages are tabs, the rest are under More. Drag a
        page into a section, or use the buttons beside it. Settings is always at the foot of the rail.
      </p>
      <p className="bst-note mn-preview">
        <strong>Phone tabs:</strong> {phone.join(' · ')}
      </p>
      <div className="mn-actions">
        <button
          type="button"
          className="bst-plain bst-btn-secondary"
          onClick={() => {
            const next = addSection(working)
            save(next, 'New section added, last.')
          }}
        >
          <Icon name="plus" />
          <span>Add a section</span>
        </button>
        <button type="button" className="bst-plain bst-btn-secondary" disabled={menu === undefined} onClick={() => save(undefined, 'The menu is back to the default.')}>
          <Icon name="rotate-ccw" />
          <span>Reset the menu</span>
        </button>
      </div>
      <div role="status" className="mn-said">
        {said}
      </div>

      <ol className={narrow ? 'mn-sections mn-sections--narrow' : 'mn-sections'}>
        {sections.map((s, i) => {
          const name = s.name
          return (
            <li
              key={s.id}
              className={`mn-card${dropAt === `card:${s.id}` ? ' mn-card--drop' : ''}`}
              onDragOver={over(`card:${s.id}`)}
              onDragLeave={() => dropAt === `card:${s.id}` && setDropAt(null)}
              onDrop={dropOnCard(s.id)}
            >
              <div className="mn-card__head">
                <span className="mn-grip" draggable onDragStart={startDrag({ kind: 'section', id: s.id })} onDragEnd={endDrag} title="Drag to move the section">
                  <Icon name="grip-vertical" />
                </span>
                <button
                  type="button"
                  className="bst-plain mn-iconbtn"
                  aria-label={`Section ${name}’s icon, ${s.icon}. Change it`}
                  title="Change the icon"
                  onClick={() => save(updateSection(working, s.id, { icon: nextIcon(s.icon) }))}
                >
                  <Icon name={s.icon} />
                </button>
                <input
                  className="bst-input mn-name"
                  aria-label={`Name of section ${i + 1}`}
                  maxLength={MENU_NAME_MAX}
                  value={menu?.find(m => m.id === s.id)?.name ?? s.name}
                  onChange={e => save(updateSection(working, s.id, { name: e.target.value }))}
                />
                <button
                  type="button"
                  className="bst-plain mn-iconbtn"
                  aria-label={`Move section ${name} up`}
                  disabled={i === 0}
                  onClick={() => save(moveSection(working, s.id, i - 1), `${name} moved up.`)}
                >
                  <Icon name="arrow-up" />
                </button>
                <button
                  type="button"
                  className="bst-plain mn-iconbtn"
                  aria-label={`Move section ${name} down`}
                  disabled={i === sections.length - 1}
                  onClick={() => save(moveSection(working, s.id, i + 1), `${name} moved down.`)}
                >
                  <Icon name="arrow-down" />
                </button>
                <button
                  type="button"
                  className="bst-plain mn-iconbtn"
                  aria-label={`Delete section ${name}`}
                  title={`Delete; its pages go to ${sections.find(o => o.id !== s.id)?.name ?? 'the first section'}`}
                  disabled={sections.length === 1}
                  onClick={() => {
                    const to = sections.find(o => o.id !== s.id)?.name
                    save(removeSection(working, s.id), s.pages.length ? `${name} deleted; its pages are in ${to}.` : `${name} deleted.`)
                  }}
                >
                  <Icon name="trash-2" />
                </button>
              </div>
              {s.pages.length === 0 ? (
                <p className="bst-note mn-empty">No pages: drop one here. An empty section is not drawn.</p>
              ) : (
                <ul className="mn-pages" aria-label={`${name}’s pages`}>
                  {s.pages.map((d, j) => {
                    const at = sectionHolding(d.path)
                    const k = at ? working.indexOf(at) : -1
                    return (
                      <li
                        key={d.path}
                        draggable
                        onDragStart={startDrag({ kind: 'page', path: d.path })}
                        onDragEnd={endDrag}
                        onDragOver={over(`page:${d.path}`)}
                        onDrop={dropOnPage(s.id, d.path)}
                        className={`mn-page${dropAt === `page:${d.path}` ? ' mn-page--drop' : ''}`}
                      >
                        <span className="mn-grip" aria-hidden="true">
                          <Icon name="grip-vertical" />
                        </span>
                        <Icon name={d.icon} className="mn-page__icon" />
                        <span className="mn-page__label">{d.label}</span>
                        <button
                          type="button"
                          className="bst-plain mn-iconbtn"
                          aria-label={`Move ${d.label} to the section before`}
                          disabled={k <= 0}
                          onClick={() => save(shiftPage(working, d.path, -1), `${d.label} moved to ${working[k - 1]?.name || 'Untitled'}.`)}
                        >
                          <Icon name="chevron-left" />
                        </button>
                        <button
                          type="button"
                          className="bst-plain mn-iconbtn"
                          aria-label={`Move ${d.label} to the section after`}
                          disabled={k < 0 || k >= working.length - 1}
                          onClick={() => save(shiftPage(working, d.path, 1), `${d.label} moved to ${working[k + 1]?.name || 'Untitled'}.`)}
                        >
                          <Icon name="chevron-right" />
                        </button>
                        <button
                          type="button"
                          className="bst-plain mn-iconbtn"
                          aria-label={`Move ${d.label} up`}
                          disabled={j === 0}
                          onClick={() => save(nudgePage(working, d.path, -1), `${d.label} moved up.`)}
                        >
                          <Icon name="arrow-up" />
                        </button>
                        <button
                          type="button"
                          className="bst-plain mn-iconbtn"
                          aria-label={`Move ${d.label} down`}
                          disabled={j === s.pages.length - 1}
                          onClick={() => save(nudgePage(working, d.path, 1), `${d.label} moved down.`)}
                        >
                          <Icon name="arrow-down" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
    </Section>
  )
}
