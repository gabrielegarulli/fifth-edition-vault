// The look (MYDND-357): what a user may change about how the plugin is drawn, how
// it is stored, and the contrast gate every colour they pick goes through.

/**
 * The base look. `obsidian` is the plugin's own palette, which follows
 * Obsidian's light or dark mode; `vault` is the web app's frame (MYDND-143);
 * `parchment` is a paper palette, a candlelit one in dark mode.
 */
export type ThemeBase = 'obsidian' | 'vault' | 'parchment'
export const THEME_BASES: readonly ThemeBase[] = ['obsidian', 'vault', 'parchment']

export type ColorScheme = 'dark' | 'light'

/** The font titles are set in: the plugin's IBM Plex, a serif, or Obsidian's interface font. */
export type DisplayFont = 'plex' | 'serif' | 'theme'
export const DISPLAY_FONTS: readonly DisplayFont[] = ['plex', 'serif', 'theme']

/** How a school icon, a damage type or a condition is drawn: the ink splatter, a plain disc, or the glyph alone. */
export type ArtStyle = 'splatter' | 'disc' | 'glyph'
export const ART_STYLES: readonly ArtStyle[] = ['splatter', 'disc', 'glyph']

/** The sets of art a user can restyle. Creature tokens are images, and stay `typeTokens`. */
export type ArtSet = 'schools' | 'damage' | 'conditions' | 'rarity'

/** Where an entry's icon comes from: the plugin's own, an image in the vault (by path), or a Lucide icon (by name). */
export type IconRef = { kind: 'builtin' } | { kind: 'vault'; path: string } | { kind: 'lucide'; name: string }

/** One entry's changes. A key left out keeps the built-in value. */
export interface ArtOverride {
  color?: string
  icon?: IconRef
}

/** The colours the game draws in, apart from the accent. */
export type GameColour = 'damage' | 'healing' | 'tempHp'
export const GAME_COLOURS: readonly GameColour[] = ['damage', 'healing', 'tempHp']

export interface LookSettings {
  theme: ThemeBase
  /** A hex, or `null` to follow the theme. */
  accent: string | null
  embers: boolean
  displayFont: DisplayFont
  artStyle: ArtStyle
  game: Partial<Record<GameColour, string>>
  art: Partial<Record<ArtSet, Record<string, ArtOverride>>>
}

export const DEFAULT_LOOK: LookSettings = {
  theme: 'obsidian',
  accent: null,
  embers: false,
  displayFont: 'plex',
  artStyle: 'splatter',
  game: {},
  art: {},
}

/** How a catalog lays its rows out. A page offers only the layouts it draws. */
export type PageLayout = 'adaptive' | 'cards' | 'compact'

/** One page's own settings, opened from the button in its header. */
export interface PageSettings {
  layout?: PageLayout
  /** What a card shows: the keys of `PageOptions.show` that are on. Absent means every one. */
  show?: string[]
  /** A key of the page's sort options; absent is the page's own order. */
  sort?: string
  /** Keep the filters as they were left, across tabs and restarts. */
  rememberFilters?: boolean
  /** The remembered filters, by facet id: the values ticked. Kept only while `rememberFilters` is on. */
  filters?: Record<string, string[]>
  /** The page's own accent; absent follows the look's. */
  accent?: string
}

/** Every page's settings, keyed by route (`/spells`). */
export type PagesSettings = Record<string, PageSettings>

// --- reading what was stored ---------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/

/** `#abc`, `ABCDEF` and `#AbCdEf` as `#aabbcc`; anything else `null`. */
export function normaliseHex(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let v = value.trim().toLowerCase()
  if (!v.startsWith('#')) v = `#${v}`
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
  return HEX.test(v) ? v : null
}

const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readIcon(value: unknown): IconRef | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === 'builtin') return { kind: 'builtin' }
  if (value.kind === 'vault' && typeof value.path === 'string' && value.path.trim()) return { kind: 'vault', path: value.path.trim() }
  if (value.kind === 'lucide' && typeof value.name === 'string' && value.name.trim())
    return { kind: 'lucide', name: value.name.trim().toLowerCase() }
  return undefined
}

function readArt(value: unknown): LookSettings['art'] {
  const art: LookSettings['art'] = {}
  if (!isRecord(value)) return art
  for (const set of ['schools', 'damage', 'conditions', 'rarity'] as const) {
    const entries = value[set]
    if (!isRecord(entries)) continue
    const out: Record<string, ArtOverride> = {}
    for (const [key, raw] of Object.entries(entries)) {
      if (!isRecord(raw)) continue
      const color = normaliseHex(raw.color)
      const icon = readIcon(raw.icon)
      const entry: ArtOverride = {}
      if (color) entry.color = color
      if (icon && icon.kind !== 'builtin') entry.icon = icon
      if (entry.color || entry.icon) out[key] = entry
    }
    if (Object.keys(out).length) art[set] = out
  }
  return art
}

/**
 * The look as stored, made whole: a missing or malformed key takes its default,
 * so a `data.json` or a browser's storage written before a key existed reads as
 * it did. `legacy` carries the two keys the look replaced, `vaultLook` and
 * `embers`, which an install before MYDND-357 still has.
 */
export function mergeLook(stored: unknown, legacy: { vaultLook?: unknown; embers?: unknown } = {}): LookSettings {
  const s = isRecord(stored) ? stored : {}
  const game: LookSettings['game'] = {}
  if (isRecord(s.game)) {
    for (const key of GAME_COLOURS) {
      const hex = normaliseHex(s.game[key])
      if (hex) game[key] = hex
    }
  }
  return {
    theme: oneOf(THEME_BASES, s.theme, legacy.vaultLook === true ? 'vault' : DEFAULT_LOOK.theme),
    accent: normaliseHex(s.accent),
    embers: typeof s.embers === 'boolean' ? s.embers : legacy.embers === true,
    displayFont: oneOf(DISPLAY_FONTS, s.displayFont, DEFAULT_LOOK.displayFont),
    artStyle: oneOf(ART_STYLES, s.artStyle, DEFAULT_LOOK.artStyle),
    game,
    art: readArt(s.art),
  }
}

/** The pages' settings as stored, each page made whole and an empty one dropped. */
export function mergePages(stored: unknown): PagesSettings {
  const pages: PagesSettings = {}
  if (!isRecord(stored)) return pages
  for (const [route, raw] of Object.entries(stored)) {
    if (!route.startsWith('/') || !isRecord(raw)) continue
    const page = cleanPage(raw)
    if (Object.keys(page).length) pages[route] = page
  }
  return pages
}

function cleanPage(raw: Record<string, unknown>): PageSettings {
  const page: PageSettings = {}
  if (raw.layout === 'adaptive' || raw.layout === 'cards' || raw.layout === 'compact') page.layout = raw.layout
  if (Array.isArray(raw.show)) page.show = raw.show.filter((v): v is string => typeof v === 'string')
  if (typeof raw.sort === 'string' && raw.sort) page.sort = raw.sort
  if (raw.rememberFilters === true) {
    page.rememberFilters = true
    if (isRecord(raw.filters)) {
      const filters: Record<string, string[]> = {}
      for (const [id, values] of Object.entries(raw.filters)) {
        if (Array.isArray(values)) filters[id] = values.filter((v): v is string => typeof v === 'string')
      }
      page.filters = filters
    }
  }
  const accent = normaliseHex(raw.accent)
  if (accent) page.accent = accent
  return page
}

/**
 * One page's settings with `patch` applied. A key set to `undefined` is
 * removed, turning "Remember filters" off forgets them, and the result is as
 * `mergePages` would read it back.
 */
export function patchPage(current: PageSettings | undefined, patch: Partial<PageSettings>): PageSettings {
  const next: Record<string, unknown> = { ...current, ...patch }
  for (const key of Object.keys(patch) as (keyof PageSettings)[]) if (patch[key] === undefined) delete next[key]
  if (next.rememberFilters !== true) delete next.filters
  return cleanPage(next)
}

/** Whether a page has anything set: the Pages list marks it. */
export const pageChanged = (page: PageSettings | undefined): boolean => !!page && Object.keys(page).length > 0

// --- contrast ------------------------------------------------------------------

type Rgb = readonly [number, number, number]

function rgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = ([r, g, b]: Rgb): string =>
  `#${[r, g, b].map(c => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`

const linear = (c: number): number => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of a `#rrggbb`. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two `#rrggbb`, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `a` mixed with `b`, `share` of `a` (0 to 1), channel by channel in sRGB. */
export function mixHex(a: string, b: string, share: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return toHex([0, 1, 2].map(i => x[i] * share + y[i] * (1 - share)) as unknown as Rgb)
}

/** Black or white, whichever reads on `hex`: they tie at 4.58:1, so one always passes 4.5:1. */
export const inkOn = (hex: string): string => (contrastRatio(hex, '#000000') >= contrastRatio(hex, '#ffffff') ? '#000000' : '#ffffff')

/** A theme's surfaces, the text on them, and its canvas's own default accent, in one scheme. */
export interface Ground {
  surfaces: readonly string[]
  text: string
  surface: string
}

/**
 * The surfaces a colour is drawn on, per theme and scheme: the `.bst`
 * page, card and raised fills, as `styles/bst.css`, `vault-look.css` and
 * `parchment.css` declare them. A colour is measured against every one.
 */
export const GROUNDS: Record<ThemeBase, Record<ColorScheme, Ground>> = {
  obsidian: {
    dark: { surfaces: ['#17171a', '#1f1f23', '#26262b'], text: '#e6e6e8', surface: '#1f1f23' },
    light: { surfaces: ['#f7f7f9', '#ffffff', '#efeff3'], text: '#1c1c21', surface: '#ffffff' },
  },
  vault: {
    dark: { surfaces: ['#121212', '#1e1e1e', '#272727'], text: '#e6e6e8', surface: '#1e1e1e' },
    light: { surfaces: ['#f0f2f5', '#ffffff', '#e8ecf1'], text: '#1c1c21', surface: '#ffffff' },
  },
  parchment: {
    dark: { surfaces: ['#1c1712', '#241d16', '#2e251c'], text: '#efe4cf', surface: '#241d16' },
    light: { surfaces: ['#f3e9d2', '#fbf5e6', '#efe3c6'], text: '#2b2118', surface: '#fbf5e6' },
  },
}

/** Graphics and controls, WCAG 1.4.11. */
export const GRAPHIC_RATIO = 3
/** Text, WCAG 1.4.3. */
export const TEXT_RATIO = 4.5

const worst = (hex: string, surfaces: readonly string[]): number => Math.min(...surfaces.map(s => contrastRatio(hex, s)))

/** Why a picked colour cannot be used, or `null` when it can. */
export type ColourVerdict = { ok: true } | { ok: false; reason: string }

/**
 * The gate every colour a user picks goes through (MYDND-357). A picked colour
 * is drawn as a graphic, an icon, a fill or a bar, so it needs 3:1 against
 * every surface of the theme **in dark and in light**, whichever the vault is
 * in now: a vault switches. Where the plugin writes text in it, it derives a
 * darker or lighter ink that reaches 4.5:1 (`textInk`), so the pick itself is
 * held to 3:1 only. `glyph`: a white glyph is drawn on it (a school's
 * splatter or disc), which needs 3:1 too.
 */
export function checkColour(hex: string, theme: ThemeBase, options: { glyph?: boolean } = {}): ColourVerdict {
  const c = normaliseHex(hex)
  if (!c) return { ok: false, reason: 'Not a colour: write it as six hex digits, like #2b85c2.' }
  for (const scheme of ['dark', 'light'] as const) {
    const ratio = worst(c, GROUNDS[theme][scheme].surfaces)
    if (ratio < GRAPHIC_RATIO) {
      const way = scheme === 'dark' ? 'lighter' : 'darker'
      return {
        ok: false,
        reason: `${ratio.toFixed(1)}:1 against the ${scheme} page, under the 3:1 an icon needs. Try a ${way} colour, or one in between that reads in both.`,
      }
    }
  }
  if (options.glyph && contrastRatio(c, '#ffffff') < GRAPHIC_RATIO) {
    return {
      ok: false,
      reason: `The white glyph on it is ${contrastRatio(c, '#ffffff').toFixed(1)}:1, under 3:1. Try a darker colour, or the "glyph only" style.`,
    }
  }
  return { ok: true }
}

/**
 * Text in `hex` on the theme's surfaces: `hex` itself where it reaches 4.5:1,
 * otherwise `hex` mixed toward the theme's text colour, a twentieth at a time,
 * until it does. The text colour always passes, so this always ends.
 */
export function textInk(hex: string, ground: Ground, on?: string): string {
  const surfaces = on ? [on] : ground.surfaces
  for (let share = 1; share > 0; share -= 0.05) {
    const ink = mixHex(hex, ground.text, share)
    if (worst(ink, surfaces) >= TEXT_RATIO) return ink
  }
  return ground.text
}

// --- the built-in art ------------------------------------------------------------

/** An entry of a set: what it is called, its colour and its icon when nobody has changed them. */
export interface ArtEntry {
  key: string
  label: string
  color: string
  /** A Lucide icon; the schools draw their own glyph instead. */
  icon?: string
}

/** The damage types, each with an icon and a colour that reads at 3:1 on every theme, dark and light. */
export const DAMAGE_ART: readonly ArtEntry[] = [
  { key: 'acid', label: 'Acid', color: '#468826', icon: 'droplets' },
  { key: 'bludgeoning', label: 'Bludgeoning', color: '#867665', icon: 'hammer' },
  { key: 'cold', label: 'Cold', color: '#3480a5', icon: 'snowflake' },
  { key: 'fire', label: 'Fire', color: '#cf511b', icon: 'flame' },
  { key: 'force', label: 'Force', color: '#8a63d2', icon: 'sparkles' },
  { key: 'lightning', label: 'Lightning', color: '#3077de', icon: 'zap' },
  { key: 'necrotic', label: 'Necrotic', color: '#688136', icon: 'skull' },
  { key: 'piercing', label: 'Piercing', color: '#847869', icon: 'crosshair' },
  { key: 'poison', label: 'Poison', color: '#388851', icon: 'flask-conical' },
  { key: 'psychic', label: 'Psychic', color: '#c34e8f', icon: 'brain' },
  { key: 'radiant', label: 'Radiant', color: '#927517', icon: 'sun' },
  { key: 'slashing', label: 'Slashing', color: '#867764', icon: 'sword' },
  { key: 'thunder', label: 'Thunder', color: '#5a78c4', icon: 'waves' },
]

/** The conditions, likewise. */
export const CONDITION_ART: readonly ArtEntry[] = [
  { key: 'blinded', label: 'Blinded', color: '#767884', icon: 'eye-off' },
  { key: 'charmed', label: 'Charmed', color: '#c34e8f', icon: 'heart' },
  { key: 'deafened', label: 'Deafened', color: '#767884', icon: 'ear-off' },
  { key: 'exhaustion', label: 'Exhaustion', color: '#9f7128', icon: 'battery-low' },
  { key: 'frightened', label: 'Frightened', color: '#8a63d2', icon: 'ghost' },
  { key: 'grappled', label: 'Grappled', color: '#867764', icon: 'hand' },
  { key: 'incapacitated', label: 'Incapacitated', color: '#c75445', icon: 'circle-slash' },
  { key: 'invisible', label: 'Invisible', color: '#3480a5', icon: 'scan' },
  { key: 'paralyzed', label: 'Paralyzed', color: '#5a78c4', icon: 'lock' },
  { key: 'petrified', label: 'Petrified', color: '#7e786f', icon: 'mountain' },
  { key: 'poisoned', label: 'Poisoned', color: '#388851', icon: 'flask-conical' },
  { key: 'prone', label: 'Prone', color: '#9f7128', icon: 'arrow-down-to-line' },
  { key: 'restrained', label: 'Restrained', color: '#867764', icon: 'link' },
  { key: 'stunned', label: 'Stunned', color: '#927517', icon: 'star' },
  { key: 'unconscious', label: 'Unconscious', color: '#7074b3', icon: 'moon' },
]

/**
 * The rarities. Their built-in colours are the canvas's, a pair per scheme
 * (`styles/magic-items.css`); this one is what the settings show as the swatch.
 */
export const RARITY_ART: readonly ArtEntry[] = [
  { key: 'common', label: 'Common', color: '#797981' },
  { key: 'uncommon', label: 'Uncommon', color: '#288674' },
  { key: 'rare', label: 'Rare', color: '#3876dc' },
  { key: 'veryrare', label: 'Very rare', color: '#8362e7' },
  { key: 'legendary', label: 'Legendary', color: '#ac6a2a' },
  { key: 'artifact', label: 'Artifact', color: '#c25469' },
]

/** The game colours' built-in values, for the swatches: the theme's red, green and blue. */
export const GAME_ART: Record<GameColour, ArtEntry> = {
  damage: { key: 'damage', label: 'Damage', color: '#d24b3f' },
  healing: { key: 'healing', label: 'Healing', color: '#298a4e' },
  tempHp: { key: 'tempHp', label: 'Temporary hit points', color: '#3876dc' },
}

/** A damage type or a condition as written in a note (`Fire`, `fire damage`), as its art key, or `null`. */
export function artKey(set: 'damage' | 'conditions', name: string | null | undefined): string | null {
  if (!name) return null
  const key = name.trim().toLowerCase().replace(/\s+damage$/, '').replace(/^paralysed$/, 'paralyzed')
  const entries = set === 'damage' ? DAMAGE_ART : CONDITION_ART
  return entries.some(e => e.key === key) ? key : null
}

/** A set's entries with the user's changes laid over the built-in ones. */
export function resolveArt(look: LookSettings, set: 'damage' | 'conditions' | 'rarity', key: string): ArtEntry & { iconRef?: IconRef } {
  const entries = set === 'damage' ? DAMAGE_ART : set === 'conditions' ? CONDITION_ART : RARITY_ART
  const base = entries.find(e => e.key === key) ?? { key, label: key, color: '#808080' }
  const override = look.art[set]?.[key]
  const color = override?.color && checkColour(override.color, look.theme).ok ? override.color : base.color
  return { ...base, color, iconRef: override?.icon }
}

// --- what the look puts on the page ------------------------------------------------

/**
 * The custom properties the look sets, for one theme and scheme: the accent
 * (the page's own, else the look's), the game colours and the rarities. A
 * colour that fails `checkColour` for the theme now in use is left out, so the
 * built-in one is drawn instead; the settings say which. Only what is set is
 * returned, so an untouched look sets nothing.
 *
 * They are read through `var(--look-…, <built-in>)` in the stylesheet, on the
 * element that draws them, never restated on the root (`styling.md`).
 */
export function lookVars(look: LookSettings, scheme: ColorScheme, pageAccent?: string): Record<string, string> {
  const ground = GROUNDS[look.theme][scheme]
  const vars: Record<string, string> = {}
  const accent = [pageAccent, look.accent].find(a => a && checkColour(a, look.theme).ok)
  if (accent) {
    const ink = textInk(accent, ground)
    const on = inkOn(accent)
    const tint = mixHex(accent, ground.surface, 0.2)
    Object.assign(vars, {
      '--look-accent': accent,
      '--look-accent-ink': ink,
      '--look-on-accent': on,
      '--look-accent-tint': tint,
      // Obsidian's own variables, for the controls, and Tailwind's tokens,
      // which resolve where they are declared and so must be restated too.
      '--interactive-accent': accent,
      '--interactive-accent-hover': accent,
      '--text-on-accent': on,
      '--text-accent': ink,
      '--text-accent-hover': ink,
      '--color-interactive-accent': accent,
      '--color-interactive-accent-hover': accent,
      '--color-on-accent': on,
      '--color-accent': ink,
      '--color-accent-hover': ink,
    })
  }
  for (const key of GAME_COLOURS) {
    const hex = look.game[key]
    if (!hex || !checkColour(hex, look.theme).ok) continue
    vars[`--look-${key}`] = hex
    vars[`--look-${key}-ink`] = textInk(hex, ground)
  }
  for (const [key, override] of Object.entries(look.art.rarity ?? {})) {
    const hex = override.color
    if (!hex || !checkColour(hex, look.theme).ok) continue
    const bg = mixHex(hex, ground.surface, 0.18)
    vars[`--look-r-${key}`] = hex
    vars[`--look-r-${key}-bg`] = bg
    vars[`--look-r-${key}-fg`] = textInk(hex, ground, bg)
  }
  return vars
}

/** The classes the look puts on the plugin's root: the theme and the title font. */
export function lookClasses(look: LookSettings): string[] {
  const classes: string[] = []
  if (look.theme === 'vault') classes.push('my-dnd-vault--vault-look')
  if (look.theme === 'parchment') classes.push('my-dnd-vault--parchment')
  if (look.displayFont !== 'plex') classes.push(`my-dnd-vault--font-${look.displayFont}`)
  return classes
}

/** Every class `lookClasses` can return, so a change can take off the ones no longer wanted. */
export const LOOK_CLASSES: readonly string[] = [
  'my-dnd-vault--vault-look',
  'my-dnd-vault--parchment',
  'my-dnd-vault--font-serif',
  'my-dnd-vault--font-theme',
]

/** Every colour in a look that fails its theme now, by where it is set: what the settings warn about after a theme change. */
export function failingColours(look: LookSettings, pages: PagesSettings): string[] {
  const failing: string[] = []
  const fails = (hex: string | null | undefined, glyph = false) => !!hex && !checkColour(hex, look.theme, { glyph }).ok
  if (fails(look.accent)) failing.push('Accent')
  for (const key of GAME_COLOURS) if (fails(look.game[key])) failing.push(GAME_ART[key].label)
  for (const set of ['schools', 'damage', 'conditions', 'rarity'] as const) {
    for (const [key, o] of Object.entries(look.art[set] ?? {})) {
      if (fails(o.color, set === 'schools' && look.artStyle !== 'glyph')) failing.push(`${SET_LABELS[set]}: ${key}`)
    }
  }
  for (const [route, page] of Object.entries(pages)) if (fails(page.accent)) failing.push(`${route} accent`)
  return failing
}

export const SET_LABELS: Record<ArtSet, string> = {
  schools: 'Spell schools',
  damage: 'Damage types',
  conditions: 'Conditions',
  rarity: 'Item rarity',
}

/** The whole look and the pages as one file a user exports and imports, and what reads it back. */
export interface LookFile {
  look: LookSettings
  pages: PagesSettings
}

export function serialiseLook(file: LookFile): string {
  return `${JSON.stringify({ kind: 'my-dnd-vault-look', version: 1, ...file }, null, 2)}\n`
}

/** A file `serialiseLook` wrote, made whole; throws with a reason on anything else. */
export function parseLookFile(text: string): LookFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('That file is not JSON.')
  }
  if (!isRecord(raw) || raw.kind !== 'my-dnd-vault-look') throw new Error('That file is not an exported look.')
  // The page filters are this install's state, not a look to share.
  const pages = mergePages(raw.pages)
  for (const page of Object.values(pages)) delete page.filters
  return { look: mergeLook(raw.look), pages }
}
