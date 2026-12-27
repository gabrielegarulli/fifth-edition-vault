import * as fs from 'node:fs'
import * as path from 'node:path'
import postcss, { type AtRule, type Node } from 'postcss'
import { describe, expect, it } from 'vitest'

import { BOX_MIN } from './catalogs/model/boxColumns'
import { SEARCH_KINDS } from './search/model/search'

const STYLES_PATH = path.resolve(__dirname, '../dist/styles.css')

/**
 * The built stylesheet, or a failure that says what to do about it.
 *
 * **These guards assert the built artefact on purpose** — both Tailwind 4
 * failure modes they catch (an unscoped selector, a self-referential variable)
 * are invisible in the source. The cost is a dependency on build order, and
 * reading the file directly paid it badly: in CI, where `npm test` ran before
 * `npm run build`, four assertions died with a bare
 * `ENOENT … open '/home/runner/work/…/dist/styles.css'` — while passing locally
 * off a stale `dist/` from an earlier build.
 *
 * CI now builds first. This message is the other half: a developer who runs
 * `npm test` on a clean checkout gets a sentence instead of a path.
 */
function builtStyles(): string {
  if (!fs.existsSync(STYLES_PATH)) {
    throw new Error(
      'dist/styles.css is missing — these guards assert the BUILT stylesheet, ' +
        'because an unscoped selector and a self-referential variable are both ' +
        'invisible in the source. Run `npm run build` first. (CI builds before it tests.)',
    )
  }
  return fs.readFileSync(STYLES_PATH, 'utf8')
}

/** The view's `.view-content`, unpadded by a class (MYDND-187). */
const HOST = '.my-dnd-vault-host.view-content'

/** A `@keyframes` stop (`0%`, `to`): a rule to PostCSS, never a selector (MYDND-373). */
function isKeyframeStop(rule: Node): boolean {
  const parent = rule.parent
  return parent?.type === 'atrule' && /(?:^|-)keyframes$/i.test((parent as AtRule).name)
}

/** Every `@keyframes` the stylesheets declare (MYDND-373). */
const KEYFRAMES = [
  'mydnd-drawer-in',
  'mydnd-sheet-in',
  'mydnd-sheet-out',
  'mydnd-fade-in',
  'mydnd-fade-out',
  'vs-glow',
  'vs-rise',
  'vs-pop',
  'vs-chip',
  'vs-fade',
  'vs-panel',
  'vs-spin',
  'vs-shimmer',
]

describe('styles regression guards (MYDND-9)', () => {
  it('exists and is not empty', () => {
    expect(builtStyles().length).toBeGreaterThan(0)
  })

  it('has no unscoped selector: every rule starts with .my-dnd-vault', () => {
    const content = builtStyles()
    const root = postcss.parse(content)
    const unscoped: string[] = []

    root.walkRules(rule => {
      if (isKeyframeStop(rule)) return
      for (const sel of rule.selectors) {
        // `.my-dnd-vault`, its `__` parts or `--` modifiers, not a class that
        // only starts with it; the view's host is the one rule outside the
        // root, on purpose (MYDND-187).
        if (!/^\.my-dnd-vault(?:(?:__|--)[\w-]+)?(?![\w-])/.test(sel) && sel !== HOST) {
          unscoped.push(sel)
        }
      }
    })

    expect(unscoped).toEqual([])
  })

  it('unpads the view’s .view-content with a class, not an inline style', () => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (rule.selectors.includes(HOST)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    expect(found.padding).toBe('0')
  })

  it('has no self-referential custom property (--x: var(--x))', () => {
    const content = builtStyles()
    // Matches any declaration where property name equals the referenced variable name
    const selfReferential = content.match(/--([a-zA-Z0-9_-]+)\s*:\s*var\(--\1\)/g) ?? []
    expect(selfReferential).toEqual([])
  })

  it('has no bare element selector: preflight stayed out', () => {
    const content = builtStyles()
    const root = postcss.parse(content)
    const bareElementSelectors: string[] = []

    root.walkRules(rule => {
      if (isKeyframeStop(rule)) return
      for (const sel of rule.selectors) {
        // Any selector that does not begin with a class, ID, pseudo-class, or attribute
        // or that directly targets an element outside .my-dnd-vault
        if (!sel.startsWith('.')) {
          bareElementSelectors.push(sel)
        }
      }
    })

    expect(bareElementSelectors).toEqual([])
  })

  // MYDND-373: the scoping pass prefixed keyframe stops (`.my-dnd-vault from`),
  // the minifier dropped them as invalid, and all thirteen shipped as `{}`.
  it('keeps every @keyframes stop: no animation ships empty', () => {
    const found: Record<string, string[]> = {}
    postcss.parse(builtStyles()).walkAtRules(/(?:^|-)keyframes$/i, at => {
      const stops: string[] = []
      at.walkRules(stop => {
        if (stop.nodes.some(n => n.type === 'decl')) stops.push(stop.selector)
      })
      found[at.params] = stops
    })

    expect(Object.keys(found).sort()).toEqual([...KEYFRAMES].sort())
    expect(Object.entries(found).filter(([, stops]) => stops.length === 0).map(([name]) => name)).toEqual([])
    // A stop is a percentage or from/to, never a scoped selector.
    for (const stops of Object.values(found)) {
      for (const stop of stops) expect(stop).toMatch(/^(?:from|to|[\d.]+%)(?:,\s*(?:from|to|[\d.]+%))*$/)
    }
  })

  it('emits all consolidated component classes scoped to .my-dnd-vault', () => {
    const content = builtStyles()
    const expected = [
      '.btn-ui-primary',
      '.btn-ui-primary-active',
      '.btn-ui-link',
      '.panel-container',
      '.panel-row',
      '.chip-compact',
      '.cell-title',
      '.list-row',
      '.list-row-selected',
      '.badge',
      '.chip-filter',
      '.chip-filter-selected',
      // MYDND-44: the sheet's visual roles.
      '.roll-chip',
      '.note-link',
      '.pip',
      '.pip-spent',
      '.sheet-tab',
      '.sheet-tab-active',
      '.menu-item',
      // MYDND-122: the narrow nav.
      '.nav-tab',
      '.nav-tab-active',
      '.nav-scrim',
      // MYDND-337: the rail, its flyouts and drawer, the phone's sheets.
      '.nav-rail',
      '.nav-rail__item',
      '.nav-flyout',
      '.nav-drawer',
      '.nav-tabs',
      '.nav-sheet',
      // MYDND-131: the plugin's bar.
      '.app-bar',
      '.app-bar__home',
      '.app-menu',
      '.app-menu__item',
    ]

    for (const cls of expected) {
      expect(content).toContain(`.my-dnd-vault ${cls}`)
    }
  })

  /**
   * MYDND-19. Obsidian's `button` rules are unlayered, and unlayered CSS beats
   * layered CSS whatever the specificity — so a component class inside
   * `@layer components` loses to the stock grey button, and nothing in jsdom
   * notices. Every catalog row rendered as a button and no active state showed.
   */
  it('keeps the component classes out of every cascade layer', () => {
    const root = postcss.parse(builtStyles())
    const layered: string[] = []

    root.walkRules(rule => {
      if (!/\.(btn-ui|panel-|chip-|cell-title|list-row|badge|nav-)/.test(rule.selector)) return
      for (let node: Node | undefined = rule.parent; node; node = node.parent) {
        if (node.type === 'atrule' && (node as AtRule).name === 'layer') {
          layered.push(rule.selector)
          break
        }
      }
    })

    expect(layered).toEqual([])
  })
})

/**
 * MYDND-64: the Bestiary draws the canvas's own palette and IBM Plex. Each
 * guard below is a way that can break while the page still renders.
 */
describe('the Bestiary’s own look (MYDND-64)', () => {
  /**
   * The canvas loads IBM Plex from Google Fonts. The plugin makes no network
   * call but the D&D Beyond import (ADR 0001), so the woff2 files are inlined
   * by Vite's library mode. An `@font-face` pointing anywhere but `data:` is
   * either a request this plugin must not make or a file a release does not ship.
   */
  it('embeds every font face it declares, and fetches none', () => {
    const root = postcss.parse(builtStyles())
    const faces: string[] = []
    root.walkAtRules('font-face', at => {
      at.walkDecls('src', decl => {
        faces.push(decl.value)
      })
    })
    expect(faces.length).toBe(7)
    expect(faces.filter(src => !/^url\("?data:font\/woff2;base64,/.test(src))).toEqual([])
    expect(builtStyles()).not.toMatch(/fonts\.(googleapis|gstatic)\.com/)
  })

  /**
   * Obsidian marks the theme on `body`, outside the plugin's root. Written
   * `.theme-light .bst`, the scoping post-pass would make it
   * `.my-dnd-vault .theme-light .bst` and the light twin would never apply.
   */
  /**
   * MYDND-120. The 320px box floor lives twice: `--bst-box-min` for the grids
   * CSS lays out, `BOX_MIN` for the shelves whose column count JS needs. If
   * they drift, a catalog's cards and Home's panels wrap at different widths.
   */
  it('declares --bst-box-min as BOX_MIN', () => {
    expect(builtStyles()).toContain(`--bst-box-min:${BOX_MIN}px`)
  })

  it('keeps the light twin’s selector as written, so a light theme can reach it', () => {
    expect(builtStyles()).toContain('.my-dnd-vault:is(.theme-light *) .bst{')
  })

  /**
   * Obsidian's `button` rule centres a flex button's children, and a card is a
   * button. Without its own alignment a card's text sits in the middle
   * (MYDND-67, from a screenshot).
   */
  it('reads a card from the left, whatever Obsidian’s button rule says', () => {
    const declared = (selector: string, prop: string): string[] => {
      const values: string[] = []
      postcss.parse(builtStyles()).walkRules(rule => {
        if (!rule.selectors.some(s => s.trim() === selector)) return
        rule.walkDecls(prop, d => {
          values.push(d.value.replace(/\s*!important$/, ''))
        })
      })
      return values
    }
    for (const card of ['.my-dnd-vault .bst-card']) {
      expect(declared(card, 'align-items'), card).toContain('stretch')
      expect(declared(card, 'justify-content'), card).toContain('flex-start')
    }
  })

  /**
   * The card above was one class fixed by hand. Home's Library tiles, Settings'
   * nav and the Workshop went on being centred (MYDND-169), so the reset is on
   * every `.bst-plain` button now. Inside `:where`, so it stays under any class
   * that sets its own layout. `theme.css` has no such rule, so only Obsidian
   * ever showed it.
   */
  it('takes back the layout Obsidian’s button rule sets, under every class', () => {
    const reset: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (!rule.selectors.some(s => s.trim() === '.my-dnd-vault :where(button.bst-plain)')) return
      rule.walkDecls(d => {
        reset[d.prop] = d.value
      })
    })
    expect(reset).toEqual({
      display: 'inline-block',
      'align-items': 'normal',
      'justify-content': 'normal',
      'white-space': 'normal',
    })
  })

  /**
   * Obsidian draws a checked checkbox's tick on `::after`, with a selector that
   * outranks `.bst-switch::after`. So a switch that was on lost its knob and
   * showed a tick (MYDND-169), and the web build, with no such rule, never did.
   */
  it('keeps a switch’s knob when it is on', () => {
    const declared: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (!rule.selectors.some(s => s.trim().replace('::', ':') === '.my-dnd-vault .bst-switch:checked:after')) return
      rule.walkDecls(d => {
        declared[d.prop] = d.value
      })
    })
    expect(declared).toMatchObject({ mask: 'none', width: '22px', height: '22px', top: '3px', left: '3px' })
  })

  it('emits the page’s surfaces scoped, and outside every cascade layer', () => {
    const content = builtStyles()
    // Whole selectors, not substrings: `.bst-school` must be a rule of its own,
    // not merely a prefix of `.bst-school--sm` (MYDND-66's negative control
    // renamed the rule and a substring check still passed).
    const selectors = new Set<string>()
    postcss.parse(content).walkRules(rule => {
      for (const s of rule.selectors) selectors.add(s.trim())
    })
    const hasRule = (full: string) =>
      [...selectors].some(s => s === full || s.startsWith(`${full}:`) || s.startsWith(`${full}[`))
    for (const cls of [
      '.bst',
      '.bst-card',
      '.bst-detail',
      '.bst-roll',
      '.bst-row',
      '.bst-checkbox',
      // MYDND-65: the feats catalog, drawn in the same palette.
      '.bst-feat-pip',
      '.bst-meter-seg',
      '.bst-entry-tag--on',
      // MYDND-66: the spells catalog — school icons, V S M, the ladder, the lens bar.
      '.bst-school',
      '.bst-pip--comp',
      '.bst-comp--on',
      '.bst-rung--base',
      // MYDND-69: the spell card's ruled-off header.
      '.bst-card-head',
      // MYDND-162: a school's row in the spell rail, and its icon.
      '.bst-tier--school',
      '.bst-school--xs',
      '.bst-token--code.bst-token--xs',
      // MYDND-76: the magic-items catalog — rarity tiles and dots, flags,
      // charges, the lens's attunement and load, the free slot, what it casts.
      '.bst-itile',
      '.bst-itile--rare',
      '.bst-dot--r-rare',
      '.bst-flag--attune',
      '.bst-item-summary',
      '.bst-charge--on',
      '.bst-cast',
      '.bst-load-fill',
      // MYDND-85: the items catalog — the weapons table, mastery pills, who can use it.
      '.bst-wtable',
      '.bst-wtable-row--open',
      '.bst-mastery',
      '.bst-pill',
      '.bst-whocan-row',
      // MYDND-86: the classes page — the level table, the subclass shelf, the comparison.
      '.bst-ptable',
      '.bst-ptable-row--sub',
      '.bst-ptable-row--here',
      '.bst-ptable-slot--on',
      '.bst-subcard',
      '.bst-subgroup-head',
      '.bst-compare-cell',
      '.bst-nlevel-n--sub',
      // MYDND-87: the builder — the stepper, the live sheet, the class and ability steps.
      '.bst-bprogress-seg--open',
      '.bst-bprogress-seg--current',
      // MYDND-216: the builder's frame — the tabs, the name row, errors and warnings.
      '.bst-cb-tab--current',
      '.bst-cb-tab-n',
      '.bst-cb-portrait--tall',
      '.bst-cb-col',
      '.bst-banner--err',
      '.bst-msg--warn',
      '.bst-ic--warn',
      '.bst-cb-row',
      '.bst-cb-dialog',
      '.bst-cb-acc--need',
      '.bst-cb-ab',
      '.bst-cb-opt--on',
      '.bst-cb-switch-track--on',
      '.bst-bsection--open',
      // MYDND-88: the roster — the card, its HP bar and tiles, the broken card, the add card.
      '.bst-ccard',
      '.bst-ccard--broken',
      '.bst-hp-fill--low',
      '.bst-ctile',
      // MYDND-132: the card reworked — the banner, the AC shield, the pips, the icon actions.
      '.bst-ccard-banner--6',
      '.bst-ccard-ac',
      '.bst-ccard-pip--spent',
      '.bst-ccard-icon',
      '.bst-addcard',
      '.bst-crow',
      // MYDND-90: the party board — the row, the HP controls, the budget.
      '.bst-prow',
      '.bst-hpctl-btn--dmg',
      '.bst-hp-fill--temp',
      '.bst-budget-now',
      '.bst-nprow',
      // MYDND-91 + MYDND-309: the encounter — the round pill, rows, status chips, alert, presets.
      '.bst-roundpill',
      '.bst-enc-row--acting',
      '.bst-enc-row--down',
      '.bst-enc-tile--pc',
      '.bst-enc-chip',
      '.bst-enc-chip--conc',
      '.bst-enc-mini-btn',
      '.bst-enc-conc-alert',
      '.bst-enc-presets',
      // MYDND-92: the log — the days, the kinds, the timeline.
      '.bst-log-day',
      '.bst-log-kind--none',
      '.bst-log-entry',
      '.bst-log-totals',
      // MYDND-93: session notes — the cards, the date tile, the preview's links.
      '.bst-notecard',
      '.bst-datetile',
      '.bst-notes-links',
      // MYDND-480: harvesting, one question at a time.
      '.bst-hv-rail',
      '.bst-hv-ask',
      '.bst-hv-found',
      '.bst-hv-quarry',
      '.bst-hv-seat',
      '.bst-hv-candidate',
      '.bst-hv-tile--on',
      '.bst-hv-makes',
      '.bst-hv-pill--yes',
      '.bst-hv-total',
      '.bst-hv-owner',
      '.bst-cr-tabs',
      '.bst-cr-aside',
      '.bst-cr-phase',
      '.bst-cr-ruler',
      '.bst-cr-band--boon',
      '.bst-cr-band--hit',
      '.bst-cr-quirk--flaw',
      '.bst-cr-out',
      '.bst-sh-purse',
      '.bst-sh-board',
      '.bst-sh-row',
      '.bst-sh-row--till',
      '.bst-sh-till',
      '.bst-sh-chip',
      '.bst-sh-sides',
      '.bst-st-nav',
      '.bst-st-campaigns',
      '.bst-st-campaign--on',
      '.bst-st-row',
      '.bst-switch',
      '.bst-st-bands',
      '.bst-st-problem',
      // MYDND-127: the builder's pickers in the level-up panel, without the page frame.
      '.bst.bst-embed',
    ]) {
      expect(hasRule(`.my-dnd-vault ${cls}`), cls).toBe(true)
    }
    const layered: string[] = []
    postcss.parse(content).walkRules(rule => {
      if (!/\.bst/.test(rule.selector)) return
      for (let node: Node | undefined = rule.parent; node; node = node.parent) {
        if (node.type === 'atrule' && (node as AtRule).name === 'layer') {
          layered.push(rule.selector)
          break
        }
      }
    })
    expect(layered).toEqual([])
  })
})

describe('the builder frame (MYDND-216)', () => {
  const declarations = (selector: string): Record<string, string> => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    return found
  }

  it('holds the step and the name row to one 600px column, as a max-width and not a breakpoint', () => {
    expect(declarations('.my-dnd-vault .bst-cb-col')['max-width']).toBe('600px')
    expect(declarations('.my-dnd-vault .bst-cb-id')['grid-template-columns']).toContain('minmax(0,600px)')
  })

  it('scrolls the tabs sideways rather than wrapping them, and the footer wraps rather than squeezing', () => {
    expect(declarations('.my-dnd-vault .bst-cb-tabs')['overflow-x']).toBe('auto')
    expect(declarations('.my-dnd-vault .bst-cb-nav')['flex-wrap']).toBe('wrap')
    expect(declarations('.my-dnd-vault .bst-cb-next')['white-space']).toBe('nowrap')
  })

  it('keeps the portrait square, 64px and 90px while the name error shows', () => {
    const tile = declarations('.my-dnd-vault .bst-cb-portrait')
    expect([tile.width, tile.height]).toEqual(['64px', '64px'])
    const tall = declarations('.my-dnd-vault .bst-cb-portrait--tall')
    expect([tall.width, tall.height]).toEqual(['90px', '90px'])
  })

  it('gives every target at least 24px', () => {
    for (const sel of ['.bst-cb-tab', '.bst-cb-arrow', '.bst-cb-todo-row']) {
      const d = declarations(`.my-dnd-vault ${sel}`)
      expect(parseInt(d.height ?? d['min-height'], 10), sel).toBeGreaterThanOrEqual(24)
    }
    expect(parseInt(declarations('.my-dnd-vault .bst-cb-link')['min-height'], 10)).toBeGreaterThanOrEqual(24)
  })
})

describe('the vault search (MYDND-334)', () => {
  const declarations = (selector: string): Record<string, string> => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    return found
  }

  it('ships the canvas’s animations', () => {
    const names = new Set<string>()
    postcss.parse(builtStyles()).walkAtRules('keyframes', at => void names.add(at.params))
    for (const k of ['vs-glow', 'vs-rise', 'vs-pop', 'vs-chip', 'vs-fade', 'vs-panel']) expect(names.has(k), k).toBe(true)
    // The breathing glow, as the minifier writes the shorthand. The reduced-motion
    // rule after it says `none`, so this reads the sheet, not the last value.
    expect(builtStyles()).toMatch(/\.vs-glow:focus-within\{animation:[^;}]*3\.2s[^;}]*vs-glow/)
  })

  it('gives every kind the search finds a tone, or its dot and badge have no colour (MYDND-421)', () => {
    // The minifier joins neighbours of one tone into a list of selectors.
    const css = builtStyles()
    for (const kind of SEARCH_KINDS) expect(new RegExp(`\\.vs-tone--${kind}[,{]`).test(css), kind).toBe(true)
  })

  it('cuts every entrance to a fade, and stops the glow, under reduced motion', () => {
    const reduced: string[] = []
    postcss.parse(builtStyles()).walkAtRules('media', at => {
      if (at.params.includes('prefers-reduced-motion')) at.walkRules(rule => void reduced.push(...rule.selectors))
    })
    for (const sel of ['.vs-in-panel', '.vs-in-pop', '.vs-in-rise', '.vs-chips>.vs-chip', '.vs-glow:focus-within', '.vs-split', '.vs-pop', '.vs-hero']) {
      expect(reduced, sel).toContain(`.my-dnd-vault ${sel}`)
    }
  })

  it('gives the chips and the Esc button at least 24px', () => {
    for (const sel of ['.vs-chip', '.vs-esc']) {
      expect(parseInt(declarations(`.my-dnd-vault ${sel}`)['min-height'], 10), sel).toBeGreaterThanOrEqual(24)
    }
  })
})

describe('a rail’s filters (MYDND-163)', () => {
  const declarations = (selector: string): Record<string, string> => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    return found
  }

  it('gives a catalog’s rail 320px, and its search all of that', () => {
    expect(declarations('.my-dnd-vault .bst-rail--filters').width).toBe('320px')
    expect(declarations('.my-dnd-vault .bst-rail--filters .bst-search').width).toBe('100%')
  })

  it('pads every catalog’s rail 1rem, with the scrollbar inside that, not added to it', () => {
    const rail = declarations('.my-dnd-vault .bst-rail--filters')
    expect(rail.padding).toBe('1rem calc(1rem - 8px) 1rem 1rem')
    expect(rail.gap).toBe('1rem')
    expect(rail['scrollbar-gutter']).toBe('stable')
    expect(declarations('.my-dnd-vault .bst-rail--filters::-webkit-scrollbar').width).toBe('8px')
  })

  it('has no second spacing for a page to fall back on', () => {
    expect(declarations('.my-dnd-vault .bst-rail--spells')).toEqual({})
    expect(declarations('.my-dnd-vault .bst-rail--loose')).toEqual({})
  })

  it('leaves a rail of links at 220px', () => {
    expect(declarations('.my-dnd-vault .bst-rail').width).toBe('220px')
  })

  it('draws Clear filters red, from the palette’s pair, which has a light twin', () => {
    const clear = declarations('.my-dnd-vault .bst-active-chip--clear')
    expect(clear.background).toContain('--bst-r-artifact-bg')
    expect(clear.color).toContain('--bst-r-artifact-fg')
  })

  it('hangs the source panel from the picker, never from the window', () => {
    expect(declarations('.my-dnd-vault .bst-picker').position).toBe('relative')
    expect(declarations('.my-dnd-vault .bst-picker-panel').position).toBe('absolute')
  })

  it('edges the source field for AA, and draws the keyboard’s row with more than a tint', () => {
    expect(declarations('.my-dnd-vault .bst-picker-input').border).toContain('--bst-muted')
    expect(declarations('.my-dnd-vault .bst-picker-opt--active').outline).toContain('--bst-accent')
  })

  it('keeps a selected filter’s chip a target AA accepts', () => {
    expect(parseInt(declarations('.my-dnd-vault .bst-active-chip')['min-height'], 10)).toBeGreaterThanOrEqual(24)
  })

  it('edges a checkbox in the muted colour, because a line colour is under AA’s 3:1', () => {
    expect(declarations('.my-dnd-vault .bst-checkbox').border).toContain('--bst-muted')
  })

  it('wraps a long label rather than cutting it off', () => {
    const label = declarations('.my-dnd-vault .bst-check-label')
    expect(label['overflow-wrap']).toBe('anywhere')
    expect(label['white-space']).toBeUndefined()
  })

  it('keeps a filter’s heading a target AA accepts', () => {
    expect(parseInt(declarations('.my-dnd-vault .bst-fold')['min-height'], 10)).toBeGreaterThanOrEqual(24)
  })
})

describe('the frame colour', () => {
  // `.bst` is transparent in the frame whether or not the embers are on, so the
  // root must paint the page colour without the canvas, or the page shows
  // whatever is behind the pane.
  // `--frame` is on the root that mounts `App`, so it is there with the embers
  // off; it replaced `:has(> .my-dnd-vault__main)`, which the directory's CSS
  // lint counted (MYDND-214).
  it('hangs off the frame class, which is always there, and not the opt-in canvas', () => {
    const css = builtStyles()
    expect(css).toContain('.my-dnd-vault.my-dnd-vault--frame{background:#17171a}')
    expect(css).toContain('.my-dnd-vault.my-dnd-vault--frame:is(.theme-light *){background:#f7f7f9}')
  })

  // Obsidian's directory lints the stylesheet source, and every `:has` there is
  // a Risk on the plugin's page. Electron supports it; the page counts it.
  it('uses no `:has`', () => {
    expect(builtStyles()).not.toContain(':has(')
  })
})

describe('the Vault look (MYDND-143)', () => {
  // Opt-in: every rule keys off the class `view.tsx` puts on the root, and the
  // light twins must survive the post-pass as written, or a light vault would
  // get the dark chrome with nothing to say why.
  it('keeps each light twin as written', () => {
    const css = builtStyles()
    for (const tail of ['{', ' .my-dnd-vault__main{', ' .app-bar{', ' .nav-rail--docked :is(', ' .bst{']) {
      expect(css).toContain(`.my-dnd-vault.my-dnd-vault--vault-look:is(.theme-light *)${tail}`)
    }
  })

  it('reaches nothing without the class: every rule of it names the class', () => {
    const css = builtStyles()
    const block = css.slice(css.indexOf('.my-dnd-vault.my-dnd-vault--vault-look{'))
    const selectors = [...block.matchAll(/(?:^|})([^{}@]+)\{/g)].map(m => m[1].trim()).filter(Boolean)
    expect(selectors.length).toBeGreaterThan(8)
    expect(selectors.filter(s => !s.startsWith('.my-dnd-vault.my-dnd-vault--vault-look'))).toEqual([])
  })

  it('drops the gutter in a docked pane, by a container query on the root', () => {
    const rule =
      /@container mydnd-pane[^{]*\{\.my-dnd-vault\.my-dnd-vault--vault-look \.my-dnd-vault__main\{([^}]*)\}/.exec(
        builtStyles(),
      )?.[1] ?? ''
    // The minifier orders the declarations as it likes.
    expect(rule.split(';').sort()).toEqual(['border-radius:0', 'margin:0'])
  })
})

/**
 * The open row's panel (MYDND-444). Text only: `e2e/monsterPanel.spec.ts` lays
 * it out in Obsidian, where the buttons were pushed out of the panel.
 */
describe('the open row’s panel keeps its buttons (MYDND-444)', () => {
  const declarations = (selector: string, under?: string): Record<string, string> => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      const parent = rule.parent
      // The minifier writes `height < 840px` as `not (height >= 840px)`.
      const at = parent?.type === 'atrule' ? (/^bst-monster\b.*?(\d+px)/.exec((parent as AtRule).params)?.[1] ?? 'other') : undefined
      if (at === under && rule.selectors.includes(selector)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    return found
  }

  it('gives the body only what the head and the foot leave', () => {
    expect(declarations('.my-dnd-vault .bst-detail-scroll')['flex-basis']).toMatch(/^0(px)?$/)
    // The builder's preview is as tall as its content: a basis of 0 there is a body 0px tall.
    expect(declarations('.my-dnd-vault .bst-nb-detail .bst-detail-scroll')['flex-basis']).toBe('auto')
  })

  it('scrolls a short monster panel as one, its foot on the bottom edge', () => {
    for (const panel of ['.my-dnd-vault .bst-detail--monster', '.my-dnd-vault .bst-enc-monster']) {
      expect(declarations(panel).container.replace(/\s/g, '')).toBe('bst-monster/size')
      expect(declarations(panel).overflow).toBe('hidden auto')
    }
    const short = '840px'
    expect(declarations('.my-dnd-vault .bst-detail-scroll', short).overflow).toBe('visible')
    expect(declarations('.my-dnd-vault .bst-detail-foot', short)).toMatchObject({ position: 'sticky', bottom: '0' })
  })

  it('counts the Vault look’s margin in the width the rail expands from', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'app/ui/railState.tsx'), 'utf8')
    const gutter = /const VAULT_LOOK_GUTTER = (\d+)/.exec(source)?.[1]
    expect(declarations('.my-dnd-vault.my-dnd-vault--vault-look .my-dnd-vault__main').margin).toBe(`0 ${gutter}px ${gutter}px`)
  })
})

describe('WCAG 2.1 AA (MYDND-165, MYDND-365)', () => {
  const luminance = (hex: string): number => {
    const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, c => c + c) : hex
    const [r, g, b] = [1, 3, 5]
      .map(i => parseInt(full.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  /**
   * A scheme's `--bst-*` hexes, from every block of exactly these selectors,
   * later ones over earlier. A token the look can recolour is
   * `var(--look-x, #hex)` (MYDND-357): its own colour is the fallback, and a
   * custom one passes `checkColour` before it is drawn.
   */
  const palette = (selectors: string | readonly string[]): Record<string, string> => {
    const css = builtStyles()
    const tokens: Record<string, string> = {}
    for (const selector of typeof selectors === 'string' ? [selectors] : selectors) {
      for (const block of css.split(`}${selector}{`).slice(1)) {
        const body = block.slice(0, block.indexOf('}'))
        for (const [, name, value] of body.matchAll(/(--bst-[\w-]+):(?:var\(--look-[\w-]+,\s*)?(#[0-9a-f]{3,6})\b/gi)) {
          tokens[name] = value
        }
      }
    }
    return tokens
  }
  const DARK = '.my-dnd-vault .bst'
  const LIGHT = '.my-dnd-vault:is(.theme-light *) .bst'
  const SCHEMES: Record<string, readonly string[]> = {
    dark: [DARK],
    light: [LIGHT],
    // MYDND-357: Parchment restates the surfaces, the text and the accent, and
    // keeps the canvas's hues, which must read on its paper too.
    'Parchment dark': [DARK, '.my-dnd-vault.my-dnd-vault--parchment .bst'],
    'Parchment light': [LIGHT, '.my-dnd-vault.my-dnd-vault--parchment:is(.theme-light *) .bst'],
  }
  // The search's own palette (MYDND-426): its tones are the badges' text, on a
  // plain row, a hovered one, the highlighted one and the preview.
  describe.each([
    ['dark', '.my-dnd-vault .vs'],
    ['light', '.my-dnd-vault:is(.theme-light *) .vs'],
  ])('the search’s %s palette', (_scheme, selector) => {
    const tokens = () => {
      const css = builtStyles()
      const body = css
        .split(`}${selector}{`)
        .slice(1)
        .map(block => block.slice(0, block.indexOf('}')))
        .join(';')
      return Object.fromEntries([...body.matchAll(/(--vs-[\w-]+):(#[0-9a-f]{3,6})\b/gi)].map(m => [m[1], m[2]]))
    }

    it('keeps its text and every kind’s tone at 4.5:1 on every surface', () => {
      const found = tokens()
      const inks = Object.keys(found).filter(name => name.startsWith('--vs-tone-'))
      expect(inks.length).toBeGreaterThanOrEqual(7)
      for (const ink of [...inks, '--vs-text', '--vs-muted']) {
        for (const surface of ['--vs-bg', '--vs-surface', '--vs-raised', '--vs-sunken', '--vs-selected']) {
          expect(contrast(found[ink], found[surface]), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
  })

  const SURFACES = ['--bst-bg', '--bst-surface', '--bst-raised', '--bst-sunken', '--bst-selected']

  /** Every rule of `selector`, as one string of declarations. */
  const declarations = (selector: string): string =>
    builtStyles()
      .split(`}${selector}{`)
      .slice(1)
      .map(block => block.slice(0, block.indexOf('}')))
      .join(';')

  describe.each(Object.entries(SCHEMES))('the %s palette', (_scheme, selector) => {
    it('reads the canvas’s tokens, so the checks below have something to check', () => {
      expect(Object.keys(palette(selector)).length).toBeGreaterThan(40)
    })

    it.each(['--bst-text', '--bst-text-2', '--bst-muted', '--bst-dim', '--bst-faint', '--bst-teal', '--bst-orange', '--bst-gold', '--bst-rose'])(
      'keeps %s at 4.5:1 on every surface',
      token => {
        const tokens = palette(selector)
        for (const surface of SURFACES) {
          expect(contrast(tokens[token], tokens[surface]), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      },
    )

    // MYDND-216: the builder's errors and warnings, as text on every surface and
    // on their own tint, and the mark inside each icon on its fill.
    it.each(['--bst-err', '--bst-warn'])('keeps %s at 4.5:1 on every surface and on its tint', token => {
      const tokens = palette(selector)
      for (const surface of [...SURFACES, `${token}-bg`]) {
        expect(contrast(tokens[token], tokens[surface]), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    })

    it.each([
      ['--bst-on-err', '--bst-err'],
      ['--bst-on-warn', '--bst-warn'],
    ])('keeps %s at 3:1 on a %s fill, so the icon’s mark reads', (ink, fill) => {
      const tokens = palette(selector)
      expect(contrast(tokens[ink], tokens[fill])).toBeGreaterThanOrEqual(3)
    })

    it.each(['--bst-accent', '--bst-orange', '--bst-teal'])('keeps --bst-on-accent at 4.5:1 on a %s fill', fill => {
      const tokens = palette(selector)
      expect(contrast(tokens['--bst-on-accent'], tokens[fill])).toBeGreaterThanOrEqual(4.5)
    })

    it('keeps --bst-control-line at 3:1 on every surface (SC 1.4.11, MYDND-312)', () => {
      const tokens = palette(selector)
      for (const surface of SURFACES) {
        expect(contrast(tokens['--bst-control-line'], tokens[surface]), `--bst-control-line on ${surface}`).toBeGreaterThanOrEqual(3)
      }
    })

    // MYDND-480: who does what on /harvesting, as text on every surface and on
    // its own tint, with the text that sits beside it there. The same 4.5:1
    // covers the borders and the marks, which need 3:1 (SC 1.4.11).
    it.each(['--bst-hv-as', '--bst-hv-ca', '--bst-hv-he', '--bst-hv-no'])('keeps %s at 4.5:1 on every surface and on its tint', token => {
      const tokens = palette(selector)
      for (const surface of [...SURFACES, `${token}-bg`]) {
        expect(contrast(tokens[token], tokens[surface]), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
      for (const ink of ['--bst-text', '--bst-text-2']) {
        expect(contrast(tokens[ink], tokens[`${token}-bg`]), `${ink} on ${token}-bg`).toBeGreaterThanOrEqual(4.5)
      }
    })

    // Declared twice, once as the rarity's colour, so one can move without the other.
    it.each([
      ['--bst-r-none', '--bst-faint'],
      ['--bst-r-uncommon', '--bst-teal'],
      ['--bst-r-legendary', '--bst-orange'],
      ['--bst-r-artifact', '--bst-rose'],
    ])('keeps %s the same colour as %s', (rarity, token) => {
      const tokens = palette(selector)
      expect(tokens[rarity]).toBe(tokens[token])
    })
  })

  describe.each(
    Object.entries({
      'vault-look dark': '.my-dnd-vault.my-dnd-vault--vault-look .bst',
      'vault-look light': '.my-dnd-vault.my-dnd-vault--vault-look:is(.theme-light *) .bst',
    }),
  )('the %s palette (MYDND-312)', (_scheme, selector) => {
    it('keeps --bst-control-line at 3:1 on every surface', () => {
      const tokens = palette(selector)
      for (const surface of SURFACES) {
        expect(contrast(tokens['--bst-control-line'], tokens[surface]), `--bst-control-line on ${surface}`).toBeGreaterThanOrEqual(3)
      }
    })
  })

  // MYDND-480: `:hover:not(:disabled)` outranks `[aria-pressed]`, so a chosen
  // answer under the mouse took the tint and kept its light text: 1.2:1.
  it.each(['bst-hv-option', 'bst-hv-owner', 'bst-hv-stop'])('leaves the chosen .%s its fill under the mouse', name => {
    const hovers = [...builtStyles().matchAll(new RegExp(`\\.${name}:hover[^{,]*(?:,[^{]*)?\\{`, 'g'))].map(m => m[0])
    expect(hovers.length).toBeGreaterThan(0)
    for (const rule of hovers) expect(rule).toMatch(/:not\([^{]*aria-(pressed|current)/)
  })

  it('rings every control with an outline, because Obsidian’s ring is a box-shadow `shadow-none` deletes', () => {
    const rule = /\.my-dnd-vault :is\(([^)]*)\):focus-visible,[^{]*\{([^}]*)\}/.exec(builtStyles())
    expect(rule?.[1]).toContain('button')
    expect(rule?.[1]).toContain('summary')
    expect(rule?.[2]).toContain('outline:2px solid var(--text-normal)')
  })

  it('keeps the ring outside every cascade layer, and ahead of the canvas’s own', () => {
    const css = builtStyles()
    const ring = css.indexOf('.my-dnd-vault :is(a,button,')
    expect(ring).toBeGreaterThan(-1)
    expect(ring).toBeLessThan(css.indexOf('.my-dnd-vault .bst-plain:focus-visible'))
    const unlayered = postcss.parse(css).nodes.filter(n => n.type === 'rule').map(n => n.selector)
    expect(unlayered.some(s => s.includes(':focus-visible') && s.includes(':is(a,button,'))).toBe(true)
  })

  it('reads --text-faint as muted, on the root, where --color-faint resolves', () => {
    expect(declarations('.my-dnd-vault')).toContain('--text-faint:var(--text-muted)')
  })

  it('chooses the text on the accent by its luminance, where black and white tie', () => {
    expect(declarations('.my-dnd-vault')).toMatch(/--text-on-accent:color\(from var\(--interactive-accent\) srgb-linear clamp\(0, calc\(\(\.179 - /)
  })

  // Opacity on a parent is invisible to a check of the text's own colour, and
  // all of these took text under AA. A disabled control is exempt, so this
  // names the rules rather than banning the property.
  it.each(['bst-tab-count', 'bst-pill-count', 'bst-log-kind-n', 'bst-cr-band-range', 'bst-enc-row--down', 'bst-sh-row--refused', 'bst-hv-small'])(
    'draws .%s at full strength',
    name => {
      const rules = declarations(`.my-dnd-vault .${name}`)
      expect(rules.length).toBeGreaterThan(0)
      expect(rules).not.toContain('opacity')
    },
  )

  // MYDND-312: control boundaries, focus outlines, targets and switch/track contrast.
  it.each(['bst-search', 'bst-input', 'bst-select', 'bst-enc-mini-btn'])('borders .%s with --bst-control-line', name => {
    expect(declarations(`.my-dnd-vault .${name}`)).toContain('var(--bst-control-line)')
  })

  it.each(['bst-search:focus', 'bst-input:focus', 'app-menu__item:focus-visible', 'vs-input:focus-visible'])(
    'does not strip focus outline on .%s',
    selector => {
      expect(declarations(`.my-dnd-vault .${selector}`)).not.toMatch(/outline:(?:none|0)\b/)
    },
  )

  it('keeps .bst-link at least a 24px target height (2.2’s SC 2.5.8, kept as built)', () => {
    const match = /min-height:(\d+)px/.exec(declarations('.my-dnd-vault .bst-link'))
    expect(Number(match?.[1] ?? 0)).toBeGreaterThanOrEqual(24)
  })

  it('draws .bst-switch with a 3:1 off track and high-contrast checked knob', () => {
    expect(declarations('.my-dnd-vault .bst-switch')).toContain('background:var(--bst-control-line)')
    const knob: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (!rule.selectors.some(s => s.trim().replace('::', ':') === '.my-dnd-vault .bst-switch:checked:after')) return
      rule.walkDecls(d => void (knob[d.prop] = d.value))
    })
    expect(knob.background).toBe('var(--bst-on-accent)')
  })

  it.each(['bst-bprogress-seg', 'bst-hp-bar', 'bst-load-bar'])(
    'frames empty .%s tracks with an inset --bst-control-line ring',
    name => {
      expect(declarations(`.my-dnd-vault .${name}`)).toContain('inset 0 0 0 1px var(--bst-control-line)')
    },
  )
})

describe('a menu entry that cannot be chosen now (MYDND-419)', () => {
  // It is not `disabled`, so nothing of the browser's or Obsidian's dims it.
  it('is muted, and does not light up under the pointer', () => {
    expect(builtStyles()).toMatch(/\.menu-item\[aria-disabled=true\]\{[^}]*color:var\(--color-muted\)/)
    expect(builtStyles()).toMatch(/\.menu-item\[aria-disabled=true\]:hover\{background-color:#0000\}/)
  })
})

describe('a view switch lights on aria-current (MYDND-166)', () => {
  // `role="tab"` went, and `aria-selected` is not valid on a plain button. A
  // selector left on it matches nothing, and every switch just looks unselected.
  it.each(['bst-tab', 'bst-toggle--tab', 'bst-cr-tab', 'bst-sh-side'])('.%s', name => {
    expect(builtStyles()).toContain(`.${name}[aria-current=`)
    expect(builtStyles()).not.toContain(`.${name}[aria-selected=`)
  })
})

describe('a pip’s target box (MYDND-164)', () => {
  const declarations = (selector: string): Record<string, string> => {
    const found: Record<string, string> = {}
    postcss.parse(builtStyles()).walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(d => void (found[d.prop] = d.value))
    })
    return found
  }

  // The visual dot is 14px, drawn on `::before`; the button itself is a 24px
  // target, the 2.2 floor (SC 2.5.8) kept as built under 2.1 AA (MYDND-365),
  // and clears Obsidian's hover fill.
  it.each(['.my-dnd-vault .pip', '.my-dnd-vault .pip-spent'])(
    'gives %s at least a 24×24px button box',
    selector => {
      const box = declarations(selector)
      expect(parseInt(box.width, 10)).toBeGreaterThanOrEqual(24)
      expect(parseInt(box.height, 10)).toBeGreaterThanOrEqual(24)
      expect(parseInt(box['min-width'], 10)).toBeGreaterThanOrEqual(24)
      expect(parseInt(box['min-height'], 10)).toBeGreaterThanOrEqual(24)
    },
  )
})

/**
 * `styles/index.css` imports one partial per area (MYDND-315). A partial it
 * does not import builds into nothing, with no error anywhere, so its rules
 * just stop applying; and an import naming a file that is gone fails only the
 * build. This reads the source, because the built sheet keeps no trace of
 * which file a rule came from.
 */
describe('styles/index.css imports every partial (MYDND-315)', () => {
  const dir = path.resolve(__dirname, '../styles')
  const index = fs.readFileSync(path.join(dir, 'index.css'), 'utf8')
  const imported = [...index.matchAll(/^@import "\.\/([\w-]+\.css)";/gm)].map(m => m[1])
  const partials = fs.readdirSync(dir).filter(f => f.endsWith('.css') && f !== 'index.css')

  it('imports each partial in styles/, once', () => {
    expect([...imported].sort()).toEqual([...partials].sort())
    expect(new Set(imported).size).toBe(imported.length)
  })

  it('holds no rule of its own: only the layer order, imports and @source', () => {
    const root = postcss.parse(index)
    const kinds = root.nodes.filter(n => n.type !== 'comment').map(n => (n.type === 'atrule' ? `@${n.name}` : n.type))
    expect(new Set(kinds)).toEqual(new Set(['@layer', '@import', '@source']))
  })
})
