// The first area a spell's prose names: its shape, its size, where it starts, and where in the prose it is (MYDND-322, MYDND-447).

import type { SpellArea } from './area'

export type ShapeMatch = Pick<SpellArea, 'shape' | 'kind' | 'sizeFeet' | 'widthFeet' | 'origin'>

/** A shape, and where in the prose it is named: what comes before it can say whose it is. */
export interface NamedShape {
  shape: ShapeMatch
  index: number
}

/** Whether the note's prose says the area starts at the caster. */
const originatesFromCaster = (body: string, range?: string | null): boolean =>
  /\boriginating from you\b|\bemanat(?:es?|ing) from you\b|\bshoots? forth from you\b|\bblasts? out from you\b|\bcentered on you\b|\bcentred on you\b|\bfrom you in a direction\b/i.test(
    body,
  ) || /^self\b/i.test((range ?? '').trim())

/** "100-foot-long, 5-foot-wide Line", "90-foot long, 20-foot wide Line", "5-foot-wide, 100-foot-long line", or "A line ... 30 feet long and 5 feet wide". */
function lineIn(body: string, range?: string | null): NamedShape | null {
  const longWide =
    /\b(\d+)-foot[- ]long(?:,\s*|\s+and\s+)(\d+)-foot[- ]wide\s+line\b/i.exec(body) ??
    /\bline\b[^.\n]{0,40}?\b(\d+)\s+feet\s+long\s+and\s+(\d+)\s+feet\s+wide\b/i.exec(body)
  const wideLong = /\b(\d+)-foot[- ]wide(?:,\s*|\s+and\s+)(\d+)-foot[- ]long\s+line\b/i.exec(body)
  const fromPoint = /\ba point you choose within range\b/i.test(body) && !originatesFromCaster(body, range)
  for (const [match, long, wide] of [[longWide, 1, 2], [wideLong, 2, 1]] as const) {
    if (!match) continue
    const sizeFeet = Number(match[long])
    const widthFeet = Number(match[wide])
    if (sizeFeet > 0 && widthFeet > 0) {
      return { shape: { shape: 'line', kind: 'Line', sizeFeet, widthFeet, origin: fromPoint ? 'point' : 'caster' }, index: match.index }
    }
  }
  return null
}

/** "20-foot-radius Sphere", "20-foot-radius, 40-foot-high Cylinder", "10-foot Emanation", "15-foot Cone", "15-foot Cube", "20-foot square". */
function solidIn(body: string, range?: string | null): NamedShape | null {
  const match =
    /\b(\d+)-foot(?:[- ]radius)?(?:,\s*\d+-foot-(?:high|tall))?\s+(Sphere|Cylinder|Emanation|Cone|Cube|Square)\b/i.exec(body)
  if (!match) return null
  const sizeFeet = Number(match[1])
  if (!(sizeFeet > 0)) return null
  const { index } = match
  const kind = match[2].toLowerCase()

  if (kind === 'emanation') return { shape: { shape: 'circle', kind: 'Emanation', sizeFeet, origin: 'emanation' }, index }
  if (kind === 'cone') return { shape: { shape: 'cone', kind: 'Cone', sizeFeet, origin: 'caster' }, index }
  if (kind === 'cube' || kind === 'square') {
    const fromSelf = originatesFromCaster(body, range)
    return { shape: { shape: 'square', kind: kind === 'square' ? 'Square' : 'Cube', sizeFeet, origin: fromSelf ? 'caster' : 'point' }, index }
  }
  const centeredOnSelf = /\bcentered on you\b|\bcentred on you\b|\bemanating from you\b/i.test(body)
  return { shape: { shape: 'circle', kind: kind === 'cylinder' ? 'Cylinder' : 'Sphere', sizeFeet, origin: centeredOnSelf ? 'emanation' : 'point' }, index }
}

/**
 * The first shape the prose names, or null. A Line has wordings of its own, and
 * was tried before any other shape until MYDND-447: an Emanation whose later
 * action makes a Line was then cast as the Line.
 */
export function shapeIn(body: string, range?: string | null): NamedShape | null {
  const line = lineIn(body, range)
  const solid = solidIn(body, range)
  if (!line || !solid) return line ?? solid
  return solid.index < line.index ? solid : line
}
