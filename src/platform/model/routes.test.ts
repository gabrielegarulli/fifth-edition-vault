import { describe, expect, it } from 'vitest'

import {
  backLabel,
  BUILDER_NEW_PATH,
  catalogRowPath,
  builderEditPath,
  convertPath,
  DESTINATIONS,
  destinationFor,
  noteBuilderPath,
  noteEditPath,
  paneTarget,
  restoredPath,
  sheetPath,
  tabFor,
} from './routes'
import { PLUGIN_TITLE } from './edition'
import { ownerPath } from './menu'

describe('routes', () => {
  it('has no duplicate paths', () => {
    // The dispatch in App.tsx resolves by first match, so a duplicate makes the
    // second destination permanently unreachable — and silently, since both
    // entries still render in the nav.
    const paths = DESTINATIONS.map(d => d.path)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('has a home destination at the router entry point', () => {
    // A new tab, and any tab restored from a layout with no saved route, opens on
    // '/' (`restoredPath`), so a missing '/' opens it on the not-found state.
    expect(destinationFor('/')).toBeDefined()
  })

  it('carries no /login route', () => {
    // There is no auth. If this ever fails, someone has reintroduced a sign-in
    // surface into a single-player local-first plugin — see ADR 0001.
    expect(DESTINATIONS.find(d => d.path === '/login')).toBeUndefined()
  })

  it('returns undefined for an unknown path rather than throwing', () => {
    expect(destinationFor('/nope')).toBeUndefined()
  })
})

describe('a section as its own tab (MYDND-61)', () => {
  it('titles a tab after its section, and a sheet after its character', () => {
    expect(tabFor('/monsters')).toEqual({ title: 'Bestiary', icon: 'paw-print' })
    expect(tabFor(sheetPath('party/Thorin Oakenshield.md')).title).toBe('Thorin Oakenshield')
    expect(tabFor(builderEditPath('characters/Brakka.md')).title).toBe('Edit Brakka')
    expect(tabFor(BUILDER_NEW_PATH).title).toBe('New character')
  })

  it('carries a note builder’s prefill as a query, and titles the tab without it (MYDND-257)', () => {
    const path = noteBuilderPath('magic-item', { name: 'Wand of Smiles & Frowns', rarity: 'rare' })
    expect(path).toBe('/homebrew/new/magic-item?name=Wand+of+Smiles+%26+Frowns&rarity=rare')
    expect(noteBuilderPath('spell')).toBe('/homebrew/new/spell')
    expect(tabFor(path).title).toBe('New homebrew magic item')
  })

  it('carries the note Edit opens as a query, a Library page, its tab named for the note (MYDND-272)', () => {
    const path = noteEditPath('feat', 'Homebrew/Feats/hearthbound-resolve.md')
    expect(path).toBe('/homebrew/edit/feat?path=Homebrew%2FFeats%2Fhearthbound-resolve.md')
    expect(ownerPath('/homebrew/edit/feat')).toBe('/spells')
    expect(tabFor(path)).toEqual({ title: 'Edit hearthbound-resolve', icon: 'pencil' })
    expect(tabFor('/homebrew/edit/magic-item').title).toBe('Edit homebrew magic item')
  })

  it('falls back to the plugin name for a route nobody claims, rather than throwing', () => {
    expect(tabFor('/map').title).toBe(PLUGIN_TITLE)
    // A malformed escape is someone typing, not the app — still a title.
    expect(tabFor('/characters/%E0%A4%A').title).toBe('%E0%A4%A')
  })

  it('restores a saved route, and opens Home for anything that is not one', () => {
    expect(restoredPath({ path: '/spells' })).toBe('/spells')
    // A layout saved before MYDND-61 has no `path` at all.
    expect(restoredPath({})).toBe('/')
    expect(restoredPath(null)).toBe('/')
    expect(restoredPath({ path: 42 })).toBe('/')
    expect(restoredPath({ path: 'spells' })).toBe('/')
  })

  it('has no /inventory, and opens a tab saved there on the roster (MYDND-159)', () => {
    expect(destinationFor('/inventory')).toBeUndefined()
    expect(restoredPath({ path: '/inventory' })).toBe('/characters')
  })

  it('decides where a navigation goes', () => {
    // [modifier, pinned, already there] → target
    expect(paneTarget(false, false, false)).toBeNull()
    expect(paneTarget(false, true, false)).toBe('tab')
    expect(paneTarget(false, true, true)).toBeNull()
    expect(paneTarget(true, false, false)).toBe('tab')
    expect(paneTarget('split', false, false)).toBe('split')
    expect(paneTarget('window', true, true)).toBe('window')
  })
})

describe('the page a route is filed under (MYDND-122, MYDND-337)', () => {
  it('files every destination under itself, and only Home in the home group', () => {
    expect(DESTINATIONS.filter(d => d.group === 'home').map(d => d.path)).toEqual(['/'])
    for (const d of DESTINATIONS) expect(ownerPath(d.path)).toBe(d.path)
  })

  it('files a sheet, the builder and a conversion under Characters', () => {
    expect(ownerPath(sheetPath('party/Gibbs.md'))).toBe('/characters')
    expect(ownerPath(BUILDER_NEW_PATH)).toBe('/characters')
    expect(ownerPath(convertPath('123'))).toBe('/characters')
  })

  it('files nothing for a path nobody claims', () => {
    expect(ownerPath('/map')).toBeUndefined()
  })
})

describe('a catalog row in the route (MYDND-321)', () => {
  it('names the row in the query, encoded, so any tab can open on it', () => {
    expect(catalogRowPath('/conditions', 'prone')).toBe('/conditions?open=prone')
    expect(catalogRowPath('/conditions', 'a&b c')).toBe('/conditions?open=a%26b%20c')
  })

  it('keeps the query out of the tab’s title', () => {
    expect(tabFor(catalogRowPath('/conditions', 'prone')).title).toBe('Conditions')
  })

  it('reads Back’s label only from state a link left', () => {
    expect(backLabel({ back: 'Gibbs' })).toBe('Gibbs')
    expect(backLabel(null)).toBeNull()
    expect(backLabel({ back: '  ' })).toBeNull()
    expect(backLabel({ back: 3 })).toBeNull()
  })
})
