import { describe, expect, it } from 'vitest'

import {
  artKey,
  checkColour,
  CONDITION_ART,
  contrastRatio,
  DAMAGE_ART,
  DEFAULT_LOOK,
  failingColours,
  GAME_ART,
  GROUNDS,
  lookClasses,
  lookVars,
  mergeLook,
  mergePages,
  normaliseHex,
  parseLookFile,
  patchPage,
  RARITY_ART,
  serialiseLook,
  textInk,
  THEME_BASES,
} from './look'

describe('mergeLook', () => {
  it('reads nothing as the default look', () => {
    expect(mergeLook(undefined)).toEqual(DEFAULT_LOOK)
  })

  it('carries an install from before MYDND-357 across: vaultLook and embers', () => {
    const look = mergeLook(undefined, { vaultLook: true, embers: true })
    expect(look.theme).toBe('vault')
    expect(look.embers).toBe(true)
  })

  it('prefers the stored look over the old keys', () => {
    expect(mergeLook({ theme: 'parchment', embers: false }, { vaultLook: true, embers: true })).toMatchObject({
      theme: 'parchment',
      embers: false,
    })
  })

  it('drops what it cannot read rather than keeping it', () => {
    const look = mergeLook({
      theme: 'neon',
      accent: 'blue',
      displayFont: 7,
      game: { damage: '#F00', healing: 'nope' },
      art: { schools: { evocation: { color: '#BC3228', icon: { kind: 'lucide', name: ' Flame ' } }, illusion: { color: 'x' } } },
    })
    expect(look.theme).toBe('obsidian')
    expect(look.accent).toBeNull()
    expect(look.displayFont).toBe('plex')
    expect(look.game).toEqual({ damage: '#ff0000' })
    expect(look.art).toEqual({ schools: { evocation: { color: '#bc3228', icon: { kind: 'lucide', name: 'flame' } } } })
  })
})

describe('mergePages and patchPage', () => {
  it('keeps the filters only while remembering them', () => {
    expect(mergePages({ '/spells': { filters: { school: ['Evocation'] } } })).toEqual({})
    expect(mergePages({ '/spells': { rememberFilters: true, filters: { school: ['Evocation'] } } })).toEqual({
      '/spells': { rememberFilters: true, filters: { school: ['Evocation'] } },
    })
  })

  it('forgets the filters when remembering is turned off, and removes a key set to undefined', () => {
    const page = patchPage({ rememberFilters: true, filters: { a: ['1'] }, sort: 'name' }, { rememberFilters: undefined, sort: undefined })
    expect(page).toEqual({})
  })

  it('ignores a key that is not a route', () => {
    expect(mergePages({ spells: { sort: 'name' } })).toEqual({})
  })
})

describe('normaliseHex', () => {
  it.each([
    ['#ABC', '#aabbcc'],
    ['2b85c2', '#2b85c2'],
    [' #2B85C2 ', '#2b85c2'],
    ['#12345', null],
    [3, null],
  ])('%s is %s', (input, expected) => {
    expect(normaliseHex(input)).toBe(expected)
  })
})

describe('the contrast gate', () => {
  it('measures as WCAG does', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })

  it('refuses a colour that disappears on the dark page, and says which way to go', () => {
    const verdict = checkColour('#202020', 'obsidian')
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.reason).toMatch(/dark page.*lighter/)
  })

  it('refuses a colour that disappears on the light page', () => {
    const verdict = checkColour('#f0f0f0', 'obsidian')
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.reason).toMatch(/light page.*darker/)
  })

  // A colour that reads at 3:1 on the light page is dark enough for a white
  // glyph: the darkest light surface is lighter than white's own 3:1 bound. So
  // the glyph check never refuses what the pages pass; it stays for a theme
  // whose light page is darker. Asserted, so a new theme that breaks it says so.
  it('passes the white glyph on every colour the light pages pass', () => {
    for (const theme of THEME_BASES) {
      for (let grey = 0; grey <= 255; grey += 5) {
        const hex = `#${grey.toString(16).padStart(2, '0').repeat(3)}`
        if (checkColour(hex, theme).ok) expect(checkColour(hex, theme, { glyph: true }).ok).toBe(true)
      }
    }
  })

  it('accepts a mid-tone in every theme', () => {
    for (const theme of THEME_BASES) expect(checkColour('#3077de', theme).ok).toBe(true)
  })

  it('says a non-colour is one', () => {
    expect(checkColour('blue', 'obsidian')).toEqual({ ok: false, reason: expect.stringMatching(/six hex digits/) })
  })

  it('derives text that reaches 4.5:1 on every surface, dark and light', () => {
    for (const theme of THEME_BASES) {
      for (const scheme of ['dark', 'light'] as const) {
        const ground = GROUNDS[theme][scheme]
        const ink = textInk('#3077de', ground)
        for (const surface of ground.surfaces) expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('the built-in art', () => {
  // The defaults are drawn as icons on every theme, so they meet the gate they set for a user's pick.
  it.each([...DAMAGE_ART, ...CONDITION_ART, ...RARITY_ART, ...Object.values(GAME_ART)].map(e => [e.label, e.color]))(
    '%s (%s) reads at 3:1 on every theme, dark and light',
    (_label, color) => {
      for (const theme of THEME_BASES) expect(checkColour(color, theme)).toEqual({ ok: true })
    },
  )

  it('reads a damage type or condition as it is written in a note', () => {
    expect(artKey('damage', 'Fire')).toBe('fire')
    expect(artKey('damage', 'cold damage')).toBe('cold')
    expect(artKey('conditions', 'Paralysed')).toBe('paralyzed')
    expect(artKey('conditions', 'Hexed')).toBeNull()
  })
})

describe('lookVars', () => {
  it('sets nothing for an untouched look', () => {
    expect(lookVars(DEFAULT_LOOK, 'dark')).toEqual({})
  })

  it('sets the accent, an ink that reads, and the text on it', () => {
    const vars = lookVars({ ...DEFAULT_LOOK, accent: '#3077de' }, 'dark')
    expect(vars['--look-accent']).toBe('#3077de')
    expect(vars['--interactive-accent']).toBe('#3077de')
    expect(vars['--color-interactive-accent']).toBe('#3077de')
    expect(contrastRatio(vars['--look-accent-ink'], '#26262b')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(vars['--look-on-accent'], '#3077de')).toBeGreaterThanOrEqual(4.5)
  })

  it("prefers the page's accent, and leaves out a colour that fails the theme", () => {
    expect(lookVars({ ...DEFAULT_LOOK, accent: '#3077de' }, 'light', '#c0478a')['--look-accent']).toBe('#c0478a')
    expect(lookVars({ ...DEFAULT_LOOK, accent: '#101010' }, 'light')).toEqual({})
  })

  it('tints a rarity and gives its text an ink that reads on the tint', () => {
    const vars = lookVars({ ...DEFAULT_LOOK, art: { rarity: { rare: { color: '#3077de' } } } }, 'light')
    expect(contrastRatio(vars['--look-r-rare-fg'], vars['--look-r-rare-bg'])).toBeGreaterThanOrEqual(4.5)
  })
})

describe('lookClasses and failingColours', () => {
  it('names the theme and the font on the root', () => {
    expect(lookClasses({ ...DEFAULT_LOOK, theme: 'parchment', displayFont: 'serif' })).toEqual([
      'my-dnd-vault--parchment',
      'my-dnd-vault--font-serif',
    ])
    expect(lookClasses(DEFAULT_LOOK)).toEqual([])
  })

  it('lists the colours a theme change left unreadable', () => {
    const look = { ...DEFAULT_LOOK, accent: '#101010', game: { healing: '#298a4e' } }
    expect(failingColours(look, { '/spells': { accent: '#fafafa' } })).toEqual(['Accent', '/spells accent'])
  })
})

describe('the exported look', () => {
  it('round-trips, without the remembered filters', () => {
    const look = { ...DEFAULT_LOOK, theme: 'parchment' as const, accent: '#3077de' }
    const text = serialiseLook({ look, pages: { '/spells': { sort: 'name', rememberFilters: true, filters: { s: ['x'] } } } })
    expect(parseLookFile(text)).toEqual({ look, pages: { '/spells': { sort: 'name', rememberFilters: true } } })
  })

  it('refuses a file that is not one', () => {
    expect(() => parseLookFile('{}')).toThrow(/not an exported look/)
    expect(() => parseLookFile('nope')).toThrow(/not JSON/)
  })
})
