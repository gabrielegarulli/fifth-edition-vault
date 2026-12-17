import fs from 'node:fs'
import path from 'node:path'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

import { PARTY_WIDE_WIDTH } from './partyLayout'

/**
 * `/gm/party`'s wide board must fit where it starts (MYDND-360).
 *
 * The wide board is `.bst-party-main` (the rows, padded) beside
 * `.bst-party-aside` (the budget), and each row is `.bst-prow`'s fixed grid.
 * This reads those rules from the source partial, not the built sheet, so it
 * needs no build and cannot pass on a stale `dist/styles.css`.
 */
const css = fs.readFileSync(path.resolve(__dirname, '../../../styles/gm.css'), 'utf8')

function decls(selector: string): Record<string, string> {
  let found: Rule | undefined
  postcss.parse(css).walkRules(rule => {
    if (rule.selector === `.my-dnd-vault ${selector}`) found = rule
  })
  if (!found) throw new Error(`no ${selector} rule in styles/gm.css`)
  const out: Record<string, string> = {}
  found.walkDecls(d => {
    out[d.prop] = d.value
  })
  return out
}

/** Every `<n>px` in a value, as numbers. */
const pxs = (value: string): number[] => [...value.matchAll(/(\d+(?:\.\d+)?)px/g)].map(m => Number(m[1]))

/** A `padding` shorthand's left + right, in px. */
function horizontalPadding(value: string): number {
  const [top, right = top, , left = right] = pxs(value)
  return right + left
}

/**
 * A grid track list's minimum width: each fixed track's px, and `minmax(0, …)`
 * as 0. Throws on any other track, rather than guess its minimum.
 */
function tracksMinimum(value: string): { width: number; count: number } {
  const tracks = value.match(/minmax\([^)]*\)|\S+/g) ?? []
  const widths = tracks.map(t => {
    if (/^minmax\(0(px)?,/.test(t)) return 0
    if (/^\d+(\.\d+)?px$/.test(t)) return Number.parseFloat(t)
    throw new Error(`cannot size the track ${t}`)
  })
  return { width: widths.reduce((a, b) => a + b, 0), count: tracks.length }
}

/** The px the wide board needs: the rows' column at its narrowest, plus the aside. */
function wideBoardMinimum(): number {
  const row = decls('.bst-prow')
  const { width, count } = tracksMinimum(row['grid-template-columns'])
  const gap = pxs(row['gap'])[0]
  const border = pxs(row['border'])[0] * 2
  const rowWidth = width + gap * (count - 1) + horizontalPadding(row['padding']) + border
  const main = horizontalPadding(decls('.bst-party-main')['padding'])
  const aside = pxs(decls('.bst-party-aside')['width'])[0]
  // The flexible track is the HP column. Its controls wrap, but the amount
  // input cannot shrink, so the track needs at least that input's width or the
  // input spills into the passives: squeezed, with nothing overflowing.
  const hpTrack = pxs(decls('.bst-hpctl-input')['width'])[0]
  return rowWidth + hpTrack + main + aside
}

describe('the party board goes wide only where its rows fit (MYDND-360)', () => {
  it('reads the rules it sums', () => {
    // 190+150+180+110 + 4 gaps of 18 + 32 padding + 2 border, + an 84px HP
    // track, + 48 of main's padding + the 320px aside.
    expect(wideBoardMinimum()).toBe(1188)
  })

  it('switches at or above that sum', () => {
    expect(PARTY_WIDE_WIDTH).toBeGreaterThanOrEqual(wideBoardMinimum())
  })
})
