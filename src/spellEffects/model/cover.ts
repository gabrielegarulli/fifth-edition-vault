// Cover between an attack or an effect and its target (MYDND-409).

import { COVER_FEATS } from '../../platform'
import type { SaveAbility } from './area'
import type { Point } from './beam'
import { pointInPolygon, type RawMapFeature } from './movement'
import { crosses, onFloor } from './push'
import type { TargetSave } from './targetSave'

/**
 * Atlas lets the GM mark a map feature as giving cover (`terrain.cover`), and
 * says nothing more about it: no attack of Atlas' own reads it. So the rule is
 * here: +2 to AC and Dexterity saves behind Half Cover, +5 behind Three-Quarters,
 * and only the most protective one counts.
 *
 * Total Cover "can't be targeted directly", which is the GM's to hold to. Where
 * they aim regardless, or an area reaches round, it counts as the most the rules
 * put a number on.
 */
export type CoverKind = 'half' | 'three-quarters' | 'total'

/** What the GM says of a cast or a strike: what the map marks, or an answer of their own. */
export type CoverChoice = 'map' | 'none' | 'half' | 'three-quarters'

const BONUS: Record<CoverKind, number> = { half: 2, 'three-quarters': 5, total: 5 }
const NAME: Record<CoverKind, string> = { half: 'Half Cover', 'three-quarters': 'Three-Quarters Cover', total: 'Total Cover' }
const RANK: readonly CoverKind[] = ['half', 'three-quarters', 'total']

export const coverBonus = (cover: CoverKind | null | undefined): number => (cover ? BONUS[cover] : 0)
export const coverName = (cover: CoverKind): string => NAME[cover]

const isCover = (value: unknown): value is CoverKind => RANK.some(kind => kind === value)

const isPoint = (p: unknown): p is Point =>
  typeof p === 'object' && p !== null && Number.isFinite((p as Point).x) && Number.isFinite((p as Point).y)

/**
 * The cover the map's features give `to` against something at `from`, taken along
 * the line between the two.
 *
 * **A feature `from` stands in is no cover from it**: an archer in the rubble
 * shoots over it, and two creatures in the same rubble are not behind it from
 * each other. One the target stands in still counts, since the line enters it.
 */
export function coverBetween({
  from,
  to,
  features,
  floor = null,
  first = null,
}: {
  from: Point
  to: Point
  features: Readonly<Record<string, RawMapFeature>> | undefined
  floor?: string | null
  first?: string | null
}): CoverKind | null {
  let best: CoverKind | null = null
  for (const feature of Object.values(features ?? {})) {
    const cover = feature?.terrain?.cover
    if (!isCover(cover) || (best !== null && RANK.indexOf(cover) <= RANK.indexOf(best))) continue
    const polygon: readonly unknown[] | undefined = feature.polygon
    if (!Array.isArray(polygon) || polygon.length < 3 || !polygon.every(isPoint)) continue
    const corners: readonly Point[] = polygon
    if (!onFloor(feature, floor, first) || pointInPolygon(from, corners)) continue
    if (corners.some((corner, i) => crosses(from, to, corner, corners[(i + 1) % corners.length]))) best = cover
  }
  return best
}

/** The cover a cast or strike goes by: the GM's own answer, or else the map's. */
export const chosenCover = (choice: CoverChoice, onMap: CoverKind | null): CoverKind | null =>
  choice === 'map' ? onMap : choice === 'none' ? null : choice

const CHOICES: readonly CoverChoice[] = ['map', 'none', 'half', 'three-quarters']

export const nextCover = (choice: CoverChoice): CoverChoice => CHOICES[(CHOICES.indexOf(choice) + 1) % CHOICES.length]

export const coverChoiceLabel = (choice: CoverChoice): string =>
  choice === 'map' ? 'as marked on the map' : choice === 'none' ? 'none' : `${coverName(choice)} (+${coverBonus(choice)})`

/** A target's save with its cover on it: a Dexterity save alone, and only where there is a modifier to add to. */
export function saveBehindCover<T extends TargetSave>(save: T, ability: SaveAbility, cover: CoverKind | null): T {
  if (ability !== 'DEX' || cover === null || save.saveMod === null) return save
  return { ...save, saveMod: save.saveMod + coverBonus(cover), cover }
}

/** Sacred Flame: "The target gains no benefit from Half Cover or Three-Quarters Cover for this save." */
export const spellIgnoresCover = (note: string): boolean => /\bno benefit from (?:half |three-quarters )?cover\b/i.test(note)

/**
 * Whether one of a character's feats lets this attack ignore Half and
 * Three-Quarters Cover. A feat's name may carry its choice in brackets.
 */
export function featIgnoresCover(feats: readonly string[], attack: 'spell' | 'ranged-weapon' | null): boolean {
  const wanted = attack === null ? undefined : COVER_FEATS[attack]
  return wanted !== undefined && feats.some(feat => feat.trim().toLowerCase().replace(/\s*[([|].*$/, '') === wanted)
}
