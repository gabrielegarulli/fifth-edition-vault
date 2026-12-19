// A page's own settings (MYDND-357): the sheet its header button opens, the same
// body the settings modal's Pages section draws, and the hook a page reads them by.
import { useCallback, useId, type ReactNode } from 'react'

import { LAYOUT_LABELS, PAGE_OPTIONS, showsField, sortRows } from '../model/pageOptions'
import type { CatalogRow, PageLayout, PageSettings } from '../../platform'
import { ColourField, Icon, useLook, useOpenSettings, usePageSettings, usePopup } from '../../platform/host'

/**
 * This page's view settings: its layout (`fallback` until one is chosen), whether
 * a card shows a field, and its rows in the chosen order. Outside a scope (a
 * page mounted on its own in a test), the page's own defaults.
 */
export function usePageView(fallback: PageLayout = 'adaptive') {
  const settings = usePageSettings()
  const page = settings?.page
  const sort = page?.sort
  const sorted = useCallback(<R extends CatalogRow>(rows: readonly R[]): R[] => (sort ? sortRows(rows, sort) : [...rows]), [sort])
  return {
    layout: page?.layout ?? fallback,
    shows: (key: string) => showsField(page, key),
    sort: sorted,
  }
}

/**
 * The sheet's controls for `route`: layout, card fields and sort where the page
 * has them (`PAGE_OPTIONS`), remembering filters on a catalog, and the page's
 * accent on every page. Shared settings, the school art and the theme, are
 * the modal's, and the sheet links there rather than drawing them twice.
 */
export function PageSheetBody({ route, label }: { route: string; label: string }) {
  const { look, pages, host } = useLook()
  const openSettings = useOpenSettings()
  const page: PageSettings = pages[route] ?? {}
  const options = PAGE_OPTIONS[route]
  const set = (patch: Partial<PageSettings>) => host.setPage(route, patch)
  const id = useId()

  return (
    <div className="lk-sheet">
      {options?.layouts ? (
        <Group title="Layout">
          <div role="radiogroup" aria-label={`${label} layout`} className="lk-seg">
            {options.layouts.map(layout => (
              <label key={layout} className="lk-seg__item">
                <input
                  type="radio"
                  name={`${id}-layout`}
                  checked={(page.layout ?? 'adaptive') === layout}
                  onChange={() => set({ layout: layout === 'adaptive' ? undefined : layout })}
                />
                <span>{LAYOUT_LABELS[layout]}</span>
              </label>
            ))}
          </div>
        </Group>
      ) : null}

      {options?.show ? (
        <Group title="A card shows">
          {options.show.map(field => (
            <label key={field.key} className="lk-check">
              <input
                type="checkbox"
                checked={showsField(page, field.key)}
                onChange={e => {
                  const on = new Set(page.show ?? options.show?.map(f => f.key))
                  if (e.target.checked) on.add(field.key)
                  else on.delete(field.key)
                  const all = options.show?.every(f => on.has(f.key))
                  set({ show: all ? undefined : (options.show ?? []).map(f => f.key).filter(k => on.has(k)) })
                }}
              />
              <span>{field.label}</span>
            </label>
          ))}
        </Group>
      ) : null}

      {options ? (
        <Group title="Order">
          <label className="lk-field">
            <span>Sort within each shelf</span>
            <select
              className="bst-select"
              value={page.sort ?? ''}
              onChange={e => set({ sort: e.target.value || undefined })}
            >
              <option value="">The page&rsquo;s own</option>
              {options.sorts.map(s => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="lk-check">
            <input
              type="checkbox"
              role="switch"
              checked={!!page.rememberFilters}
              onChange={e => set({ rememberFilters: e.target.checked || undefined })}
            />
            <span>Remember the filters I leave ticked</span>
          </label>
        </Group>
      ) : null}

      <Group title="Accent">
        <ColourField
          label={`${label} accent`}
          value={page.accent ?? null}
          fallback={look.accent}
          resetLabel="Follow theme"
          theme={look.theme}
          onChange={accent => set({ accent: accent ?? undefined })}
        />
      </Group>

      {openSettings ? (
        <p className="bst-note lk-sheet__shared">
          The theme, and the art every page shares (spell schools, damage types, conditions, rarities), are in{' '}
          <button type="button" className="bst-plain bst-link lk-sheet__link" onClick={() => openSettings('look:icons')}>
            Settings, Icons &amp; art
          </button>
          .
        </p>
      ) : null}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lk-group" aria-label={title}>
      <h3 className="lk-group__title">{title}</h3>
      {children}
    </section>
  )
}

/**
 * The header button that opens this page's sheet, as a panel beneath it. A
 * disclosure, not a dialog: it closes when focus leaves it and hands focus
 * back (`usePopup`). Nothing outside a `LookScope`, where there is no page to
 * keep settings for.
 */
export function PageSheetButton({ label }: { label: string }) {
  const settings = usePageSettings()
  const { open, toggle, rootRef, triggerRef } = usePopup()
  const panelId = useId()
  if (!settings) return null
  const changed = Object.keys(settings.page).length > 0
  return (
    <div ref={rootRef} className="lk-sheetbtn">
      <button
        ref={triggerRef}
        type="button"
        className="bst-plain bst-btn-secondary bst-btn-sm lk-sheetbtn__trigger"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        <Icon name="sliders-horizontal" />
        <span>Page settings</span>
        {changed ? <span className="lk-dot" aria-label="(changed)" role="img" /> : null}
      </button>
      {open ? (
        <div id={panelId} role="group" aria-label={`${label} page settings`} className="lk-sheetbtn__panel">
          <PageSheetBody route={settings.route} label={label} />
        </div>
      ) : null}
    </div>
  )
}
