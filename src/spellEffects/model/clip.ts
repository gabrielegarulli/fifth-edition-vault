import type { PlacedArea } from './area'
import { tokenStrokeWidth, type Point, type SceneScale } from './beam'

/**
 * A clip on the Atlas map: a JB2A WebM played as a token for as long as it
 * runs (MYDND-325).
 *
 * Pure, so the listing, the search, the sizes and the version gate run in plain
 * Node. `obsidian/clips.ts` reads the folder, the clip's length and the scene.
 *
 * ## Why a token
 *
 * Atlas VTT 0.22.0 made a token's art a video: a WebM with transparency plays
 * on the GM's map, in the player window and for Atlas Online. Atlas has no other
 * scene object that plays a clip, so a clip is a token of our own, added
 * untracked, ringless and nameless, at the target, and removed once the clip
 * has run (`clipShownMs`). Before 0.22 a token's art is a picture, so nothing
 * plays and the row's Atlas look is drawn instead (`atlasPlaysClips`).
 *
 * **A token without a ring keeps its art's proportions** (Atlas'
 * `tokenArtBox`): its longest side fits the token's diameter. So a clip's size
 * here is its longest side, and a wide clip turned along the blow keeps its
 * shape.
 */

/** Where JB2A's library is in the lore vault, and where a new install looks. */
export const DEFAULT_CLIP_FOLDER = 'JB2A_DnD5e/Library'

/** The video files Atlas takes as token art (its `token-video` formats). */
const CLIP_EXTENSIONS = new Set(['webm', 'mp4', 'm4v'])

/** JB2A's still for a set of clips: `FireballBeam_01_Orange_Thumb.webp`. */
const THUMB = /_thumb\.(webp|png|jpe?g)$/i

const extensionOf = (path: string): string => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
const baseOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** A path as a vault path: forward slashes, no slash at either end. */
export const vaultPath = (path: string): string =>
  path
    .replace(/\\/g, '/')
    .split('/')
    .filter(s => s !== '' && s !== '.' && s !== '..')
    .join('/')

export const isClipPath = (path: string): boolean => CLIP_EXTENSIONS.has(extensionOf(path))

/** `FireballExplosion_01_Orange_800x800.webm` → `FireballExplosion 01 Orange 800x800`. */
export function clipName(path: string): string {
  return baseOf(path)
    .replace(/\.[^.]+$/, '')
    .replace(/_+/g, ' ')
    .trim()
}

/** One clip the library offers. */
export interface ClipEntry {
  /** Its vault path: what the fence stores and Atlas' token names as its art. */
  path: string
  name: string
  /** The library's first folder it is in (`Cantrip`, `3rd_Level`, `Generic`), or `''` at the top. */
  group: string
  /** Its folder under the library, for the browser's second line. */
  folder: string
  /** The vault path of its still, where JB2A ships one. */
  thumb: string | null
}

/**
 * The library's clips, from the vault paths of everything under it.
 *
 * A still goes to every clip in its folder whose name starts with the still's
 * (`FireballBeam_01_Orange_Thumb.webp` to each `FireballBeam_01_Orange_…ft`),
 * the longest such still where several match. A clip with none has its name
 * only: about two in five of JB2A's.
 */
export function clipEntries(library: string, paths: readonly string[]): ClipEntry[] {
  const root = vaultPath(library)
  const prefix = root === '' ? '' : `${root}/`
  const stills = new Map<string, { stem: string; path: string }[]>()
  for (const raw of paths) {
    const path = vaultPath(raw)
    if (!THUMB.test(path)) continue
    const folder = folderOf(path)
    const list = stills.get(folder) ?? []
    list.push({ stem: baseOf(path).replace(THUMB, '').toLowerCase(), path })
    stills.set(folder, list)
  }
  const entries: ClipEntry[] = []
  for (const raw of paths) {
    const path = vaultPath(raw)
    if (!isClipPath(path) || !path.startsWith(prefix)) continue
    const inside = folderOf(path.slice(prefix.length))
    const base = baseOf(path).toLowerCase()
    const thumb =
      (stills.get(folderOf(path)) ?? [])
        .filter(s => base.startsWith(s.stem))
        .sort((a, b) => b.stem.length - a.stem.length)[0]?.path ?? null
    entries.push({ path, name: clipName(path), group: inside.split('/')[0] ?? '', folder: inside, thumb })
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path))
}

/** The library's first folders, in order, for the browser's folder list. */
export function clipGroups(entries: readonly ClipEntry[]): string[] {
  return [...new Set(entries.map(e => e.group).filter(g => g !== ''))].sort((a, b) => a.localeCompare(b))
}

/**
 * The clips matching a search: every word of `query` somewhere in the clip's
 * folder and name, any case, so `fire explosion orange` finds Fireball's. An
 * empty query matches all; `group` narrows to one first folder.
 */
export function searchClips(entries: readonly ClipEntry[], query: string, group = ''): ClipEntry[] {
  const words = query.toLowerCase().split(/[\s_/]+/).filter(Boolean)
  return entries.filter(e => {
    if (group !== '' && e.group !== group) return false
    const hay = `${e.folder} ${e.name}`.toLowerCase().replace(/_/g, ' ')
    return words.every(w => hay.includes(w))
  })
}

/**
 * Whether this Atlas plays a video as token art: 0.22.0 and later, a beta of
 * 0.22 included. Anything unreadable is no.
 */
export function atlasPlaysClips(version: unknown): boolean {
  if (typeof version !== 'string') return false
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim())
  if (!match) return false
  const [major, minor] = [Number(match[1]), Number(match[2])]
  return major > 0 || minor >= 22
}

/** How long a clip of unknown length is kept: JB2A's strikes and bursts run one to three seconds. */
export const CLIP_FALLBACK_MS = 2500
/** The longest a clip is kept, so a long loop does not hold the cast. */
export const CLIP_MAX_MS = 6000
const CLIP_MIN_MS = 300

/** How long a clip stays on the map, from its length in seconds. */
export function clipShownMs(seconds: number | null | undefined): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return CLIP_FALLBACK_MS
  return Math.round(Math.min(CLIP_MAX_MS, Math.max(CLIP_MIN_MS, seconds * 1000)))
}

/** Where a clip's token goes and how large it is, in Atlas' terms. */
export interface ClipPlacement extends Point {
  /** Atlas' size multiplier: a token `2n − 1` squares across. */
  size: number
  /** Degrees, 0–360, clockwise from pointing right. */
  rotation: number
}

/** How much wider than the target's footprint a clip on it is drawn: JB2A's bursts leave room round the blow. */
const OVER_TARGET = 1.5

/**
 * Atlas' size multiplier for a token whose ringless art is `widthPx` across.
 * Inverse of `tokenDiameter`: Atlas draws such art to `(cell − 2s)(2n − 1) + 2s`,
 * `s` its grid stroke (`tokenStrokeWidth`); this solves that for `n`.
 * Never under a Tiny token's 0.75.
 */
export function clipTokenSize(widthPx: number, cell: number): number {
  const stroke = tokenStrokeWidth(cell)
  const inner = Math.max(1, cell - 2 * stroke)
  const size = ((widthPx - 2 * stroke) / inner + 1) / 2
  return Math.max(0.75, Math.round(size * 100) / 100)
}

const degrees = (from: Point, to: Point): number => {
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
  return Math.round(((angle % 360) + 360) % 360)
}

/**
 * A clip on a token, struck from `from` (MYDND-325): centred on `at`, turned
 * along the blow, one and a half times the target's footprint across and never
 * under a square. Used for the end of a beam, a melee blow and a burst alike.
 */
export function clipOnTarget({
  from,
  at,
  radius,
  scale,
}: {
  from: Point
  at: Point
  /** The target's footprint radius, pixels. */
  radius: number
  scale: SceneScale
}): ClipPlacement {
  const width = Math.max(scale.cell, 2 * radius * OVER_TARGET)
  return { x: at.x, y: at.y, size: clipTokenSize(width, scale.cell), rotation: degrees(from, at) }
}

/**
 * A JB2A ranged clip: a bolt that flies from one point to another, named for
 * the distance it covers and its frame, `EldritchBlast_01_Regular_Purple_30ft_1600x400.webm`.
 * JB2A ships each at 5, 15, 30, 60 and 90 ft.
 */
export interface RangedClip {
  feet: number
  /** The frame, pixels. */
  width: number
  height: number
}

const RANGED = /_(\d+)ft_(\d+)x(\d+)\.[^./]+$/i

/**
 * Where a ranged clip's bolt leaves and lands, in from each side of its frame
 * (MYDND-328). JB2A's frames are `400 + 40 px a foot` wide, and Sequencer's
 * template for them is 200 in, 200 in: measured on Eldritch Blast's 30 ft clip,
 * the cast flare sits at x ≈ 200 and the impact peaks at x ≈ 1400 of 1600.
 */
export const RANGED_MARGIN_PX = 200

/** A clip's distance and frame, read off its name, or null for a burst, an impact or a loop. */
export function rangedClipOf(path: string): RangedClip | null {
  const match = RANGED.exec(baseOf(path))
  if (!match) return null
  const [feet, width, height] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (!(feet > 0) || !(height > 0) || width <= 2 * RANGED_MARGIN_PX) return null
  return { feet, width, height }
}

/** A ranged clip's name less its distance and frame: what its five variants share. */
const rangedStem = (path: string): string => vaultPath(path).replace(RANGED, '').toLowerCase()

/**
 * Of a ranged clip and its siblings, the variant whose distance is nearest the
 * shot's, the longer on a tie (MYDND-328): the row stores whichever one the GM
 * picked, and a 5 ft bolt stretched to 60 ft is a smear. Only a sibling with
 * the same name, colour and extension counts. Anything else answers `path`.
 */
export function rangedVariant(path: string, siblings: readonly string[], feet: number): string {
  const own = rangedClipOf(path)
  if (!own || !Number.isFinite(feet)) return path
  const stem = rangedStem(path)
  const extension = extensionOf(path)
  const folder = folderOf(vaultPath(path))
  let best = { path, feet: own.feet }
  for (const raw of siblings) {
    const sibling = vaultPath(raw)
    const ranged = rangedClipOf(sibling)
    if (!ranged || folderOf(sibling) !== folder || extensionOf(sibling) !== extension || rangedStem(sibling) !== stem) continue
    const gap = Math.abs(ranged.feet - feet)
    const bestGap = Math.abs(best.feet - feet)
    if (gap < bestGap || (gap === bestGap && ranged.feet > best.feet)) best = { path: sibling, feet: ranged.feet }
  }
  return best.path
}

/**
 * A ranged clip flown from `from` to `to` (MYDND-328): its bolt's start on the
 * caster and its end on the target (or the miss point), so the frame is centred
 * between them, turned along the shot and stretched to it. Ringless art is drawn
 * its longest side across, which for a ranged clip is its width.
 */
export function clipBetween({
  from,
  to,
  clip,
  scale,
}: {
  from: Point
  to: Point
  clip: RangedClip
  scale: SceneScale
}): ClipPlacement {
  const span = Math.hypot(to.x - from.x, to.y - from.y)
  const width = (clip.width * span) / (clip.width - 2 * RANGED_MARGIN_PX)
  return {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    size: clipTokenSize(Math.max(scale.cell, width), scale.cell),
    rotation: degrees(from, to),
  }
}

/**
 * A clip filling a placed area (MYDND-325): a circle's diameter on its centre;
 * a cone, line or cube along its length, on its middle, turned from its origin.
 */
export function clipOnArea(placed: PlacedArea, scale: SceneScale): ClipPlacement {
  const [origin, end] = placed.points
  const length = Math.hypot(end.x - origin.x, end.y - origin.y)
  if (placed.shape === 'circle') {
    return { x: origin.x, y: origin.y, size: clipTokenSize(Math.max(scale.cell, 2 * length), scale.cell), rotation: 0 }
  }
  return {
    x: (origin.x + end.x) / 2,
    y: (origin.y + end.y) / 2,
    size: clipTokenSize(Math.max(scale.cell, length), scale.cell),
    rotation: degrees(origin, end),
  }
}
