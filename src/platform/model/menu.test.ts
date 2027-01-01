import { describe, expect, it } from 'vitest'

import {
  addSection,
  defaultMenu,
  mergeMenu,
  movePage,
  moveSection,
  nextIcon,
  nudgePage,
  ownerPath,
  removeSection,
  resolveMenu,
  sectionOf,
  shiftPage,
  toMenuSettings,
  UNPLACED_ID,
  updateSection,
  type MenuSettings,
} from './menu'
import { DESTINATIONS, type Destination } from './routes'

/** The default's sections in this edition: the SRD edition has no Workshop. */
const SECTIONS = ['home', 'library', 'heroes', 'table', ...(DESTINATIONS.some(d => d.group === 'workshop') ? ['workshop'] : [])]
const NAMES = SECTIONS.map(id => id[0].toUpperCase() + id.slice(1))

const labels = (menu: MenuSettings | undefined, destinations?: readonly Destination[]) =>
  resolveMenu(menu, { destinations }).map(s => [s.name, s.pages.map(d => d.label)])

describe('the menu (MYDND-337)', () => {
  it('defaults to the groups the nav always had, without Settings', () => {
    expect(defaultMenu().map(s => s.name)).toEqual(NAMES)
    expect(resolveMenu(undefined).flatMap(s => s.pages.map(d => d.path))).not.toContain('/settings')
    // Every destination but Settings is in it, once.
    expect(resolveMenu(undefined).flatMap(s => s.pages).length).toBe(DESTINATIONS.length - 1)
  })

  it('leaves out a group the edition has no page for (the SRD edition has no Workshop)', () => {
    const srd = DESTINATIONS.filter(d => d.group !== 'workshop')
    expect(defaultMenu(srd).map(s => s.name)).toEqual(['Home', 'Library', 'Heroes', 'Table'])
  })

  it('puts every page the menu does not place in More pages, last', () => {
    const menu: MenuSettings = [{ id: 'mine', name: 'Mine', icon: 'star', pages: ['/spells', '/characters'] }]
    const sections = resolveMenu(menu)
    expect(sections.map(s => s.id)).toEqual(['mine', UNPLACED_ID])
    expect(sections[1].pages).toHaveLength(DESTINATIONS.length - 3)
    expect(sections[1].pages.map(d => d.path)).not.toContain('/settings')
  })

  it('skips a page this edition lacks, and draws no empty section', () => {
    const menu: MenuSettings = [
      { id: 'a', name: 'Craft', icon: 'hammer', pages: ['/crafting'] },
      { id: 'b', name: 'All', icon: 'star', pages: DESTINATIONS.map(d => d.path) },
    ]
    const srd = DESTINATIONS.filter(d => d.path !== '/crafting')
    expect(labels(menu, srd).map(([name]) => name)).toEqual(['All'])
    // The builder keeps the empty one, where pages go next.
    expect(resolveMenu(menu, { destinations: srd, keepEmpty: true }).map(s => s.name)).toEqual(['Craft', 'All'])
  })

  it('gives a page only the host has the last section, or More pages in a menu built without it', () => {
    const page: Destination = { path: '/only-here', label: 'Only here', icon: 'map', phase: 5, group: 'world' }
    const destinations = [...DESTINATIONS, page]
    const sections = resolveMenu(undefined, { destinations })
    expect(sections.map(s => s.name)).toEqual([...NAMES, 'World'])
    expect(sectionOf(sections, '/only-here')?.id).toBe('world')
    expect(ownerPath('/only-here', sections)).toBe('/only-here')
    // Where the host has no such page, nothing claims its path.
    expect(ownerPath('/only-here', resolveMenu(undefined))).toBeUndefined()

    const built = toMenuSettings(resolveMenu(undefined))
    expect(resolveMenu(built, { destinations }).at(-1)).toMatchObject({ id: UNPLACED_ID, pages: [page] })
  })

  it('names a blank section Untitled', () => {
    expect(labels([{ id: 'a', name: '  ', icon: 'star', pages: ['/'] }])[0][0]).toBe('Untitled')
  })

  describe('read from data.json', () => {
    it('is the default when it is not a list', () => {
      expect(mergeMenu(undefined)).toBeUndefined()
      expect(mergeMenu({ sections: [] })).toBeUndefined()
      expect(mergeMenu('menu')).toBeUndefined()
    })

    it('keeps a page once, drops Settings and what is not a path, and gives each section an id of its own', () => {
      const menu = mergeMenu([
        { id: 'a', name: ' One ', icon: 'home', pages: ['/', '/settings', 'spells', 7, '/spells'] },
        { id: 'a', name: 'Two', pages: ['/spells', '/feats'] },
        'junk',
        { pages: ['/gone-in-this-edition'] },
      ])
      expect(menu).toEqual([
        { id: 'a', name: 'One', icon: 'home', pages: ['/', '/spells'] },
        { id: 'section-1', name: 'Two', icon: 'star', pages: ['/feats'] },
        { id: 'section-2', name: '', icon: 'star', pages: ['/gone-in-this-edition'] },
      ])
    })
  })

  it('files a sheet under Characters and a note builder under Spells', () => {
    expect(ownerPath('/characters/Aria.md')).toBe('/characters')
    expect(ownerPath('/characters/new')).toBe('/characters')
    expect(ownerPath('/homebrew/new/spell')).toBe('/spells')
    expect(ownerPath('/settings')).toBe('/settings')
    expect(ownerPath('/map')).toBeUndefined()
    const sections = resolveMenu(undefined)
    expect(sectionOf(sections, '/characters/Aria.md')?.name).toBe('Heroes')
    expect(sectionOf(sections, '/settings')).toBeUndefined()
  })

  describe('the builder’s edits', () => {
    const base = (): MenuSettings => toMenuSettings(resolveMenu(undefined))

    it('adds a section with an id no other has, and renames and re-icons it', () => {
      const added = addSection(base())
      const id = added.at(-1)!.id
      expect(id).toBe('section-1')
      expect(addSection(added).at(-1)!.id).toBe('section-2')
      // Above More pages, the catch-all, when the menu ends with it.
      const caught = [...base(), { id: UNPLACED_ID, name: 'More pages', icon: 'layout-grid', pages: ['/log'] }]
      expect(addSection(caught).map(s => s.id).slice(-2)).toEqual(['section-1', UNPLACED_ID])
      const named = updateSection(added, id, { name: 'Downtime', icon: nextIcon('star') })
      expect(named.at(-1)).toMatchObject({ name: 'Downtime', icon: 'bookmark', pages: [] })
    })

    it('moves a section, clamped to the list', () => {
      expect(moveSection(base(), 'table', 0).map(s => s.id)).toEqual(['table', ...SECTIONS.filter(id => id !== 'table')])
      expect(moveSection(base(), 'home', 99).at(-1)!.id).toBe('home')
    })

    it('gives a deleted section’s pages to the first section, and never deletes the last', () => {
      const menu = removeSection(base(), 'table')
      expect(menu.map(s => s.id)).not.toContain('table')
      expect(menu[0].pages).toEqual(['/', '/gm/party', '/gm/encounter', '/gm/shop', '/gm/log', '/gm/notes'])
      const one: MenuSettings = [{ id: 'x', name: 'X', icon: 'star', pages: ['/'] }]
      expect(removeSection(one, 'x')).toBe(one)
    })

    it('drops a page before another, at the end of a section, or nowhere when dropped on itself', () => {
      const before = movePage(base(), '/gm/log', 'library', '/feats')
      expect(before.find(s => s.id === 'library')!.pages.slice(0, 3)).toEqual(['/spells', '/gm/log', '/feats'])
      expect(before.find(s => s.id === 'table')!.pages).not.toContain('/gm/log')

      const end = movePage(base(), '/spells', 'heroes')
      expect(end.find(s => s.id === 'heroes')!.pages).toEqual(['/characters', '/spells'])

      const same = base()
      expect(movePage(same, '/spells', 'library', '/spells')).toBe(same)
    })

    it('nudges a page inside its section and shifts it to the next or previous one', () => {
      expect(nudgePage(base(), '/feats', -1).find(s => s.id === 'library')!.pages.slice(0, 2)).toEqual(['/feats', '/spells'])
      // The first page cannot go further up.
      expect(nudgePage(base(), '/spells', -1).find(s => s.id === 'library')!.pages[0]).toBe('/spells')

      expect(shiftPage(base(), '/characters', 1).find(s => s.id === 'table')!.pages.at(-1)).toBe('/characters')
      expect(shiftPage(base(), '/characters', -1).find(s => s.id === 'library')!.pages.at(-1)).toBe('/characters')
      // Nothing before the first section.
      expect(shiftPage(base(), '/', -1)).toEqual(base())
    })
  })
})
