// A monster's token art (MYDND-290): which creature type it is, the default
// token drawn for that type, and where its art goes so a re-export keeps it.
// Pure: the image bytes are the obsidian edge's (`../obsidian/tokenArt.ts`).

export const CREATURE_TYPES = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const
export type CreatureType = (typeof CREATURE_TYPES)[number]

/** A type token's key: one of the fourteen, or `other` for a creature outside them. */
export type TypeTokenKey = CreatureType | 'other'
export const TYPE_TOKEN_KEYS: readonly TypeTokenKey[] = [...CREATURE_TYPES, 'other']

/** The key a monster's type token is found under. */
export const typeTokenKey = (type: string | null | undefined): TypeTokenKey => creatureTypeOf(type) ?? 'other'

/**
 * The GM's own image for each type (MYDND-290): vault paths, from the
 * plugin's settings. A key left out, or naming no file, falls back to the
 * token drawn here.
 */
export type TypeTokenImages = Partial<Record<TypeTokenKey, string>>

/**
 * The type a token is drawn for, from the note's `type:`. The first type named
 * wins, so `celestial or fiend` is a celestial and `humanoid (elf)` a humanoid;
 * a swarm is drawn as what it is a swarm of. `null` is the generic token: no
 * type, or one outside the fourteen (ten lore notes say `creature`).
 */
export function creatureTypeOf(type: string | null | undefined): CreatureType | null {
  const words = (type ?? '').toLowerCase().match(/[a-z]+/g) ?? []
  for (const word of words) {
    const singular = word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
    const hit = CREATURE_TYPES.find(t => t === word || t === singular)
    if (hit) return hit
  }
  return null
}

/**
 * `bestiary/images/aboleth.webp` for `bestiary/aboleth.md`: an `images/`
 * folder beside the note, named by its slug. It is exactly where the exporter
 * looks (`existingImage`), so a re-export keeps the art without remembering
 * it; a homebrew monster gets the same shape in its own folder.
 *
 * **Always `.webp`**, whatever the art was: the exporter tries webp first, so
 * an older `aboleth.png` beside it can never win over the art just chosen.
 * The edge converts anything else on the way in.
 */
export function artPath(notePath: string): string {
  const slash = notePath.lastIndexOf('/')
  const dir = slash === -1 ? '' : notePath.slice(0, slash + 1)
  const slug = notePath.slice(slash + 1).replace(/\.md$/i, '')
  return `${dir}images/${slug}.webp`
}

/** What a pass of type art did, for the notice and the page. */
export interface TypeArtReport {
  written: number
  /** Notes that already had art, left as they were. */
  kept: number
  failed: Array<{ name: string; message: string }>
}

/** The monster, as much of it as the art needs. */
export interface ArtTarget {
  name: string
  path: string
  creatureType: string | null
}

/**
 * What "Import to Atlas" did (MYDND-513): `made` a token, `linked` when the
 * monster already had one, `behind` when it has one and its art here is newer,
 * which the page then asks about, or `failed`. All but `behind` said so in a notice.
 */
export type AtlasImport = 'made' | 'linked' | 'behind' | 'failed'

/**
 * The catalogs' token-art slot (MYDND-290), which the plugin fills in both
 * editions and the web build never does: the bytes are written through
 * Obsidian's vault, and Atlas VTT is a plugin beside this one.
 */
export interface TokenArtHost {
  /** Pick an image under `folders` and make it the monster's art. `false` when the picker was closed. */
  pickArt(monster: ArtTarget, folders: readonly string[]): Promise<boolean>
  /** Give each monster its type's default token; with `replace: false` a note with art is kept. */
  typeArt(monsters: readonly ArtTarget[], options: { replace: boolean }): Promise<TypeArtReport>
  /**
   * The monsters whose art Atlas cannot see (MYDND-442): their properties name
   * it and their `statblock` block does not. Reads each note with art once per
   * change to it.
   */
  hiddenFromAtlas(monsters: readonly ArtTarget[]): Promise<ArtTarget[]>
  /** Name each monster's own art in its `statblock` block, for the ones above. No image is drawn or replaced. */
  showToAtlas(monsters: readonly ArtTarget[]): Promise<TypeArtReport>
  /** Whether Atlas VTT is enabled and offers its import, checked when drawn. */
  atlasImportAvailable(): boolean
  /** Atlas's own "Import tokens from Fantasy Statblocks", which turns every note with art into a linked token. */
  openAtlasImport(): void
  /**
   * Whether Atlas makes this monster's token in one click (MYDND-300): its
   * "Create token from statblock image" is registered, and the note has the
   * `statblock: true | inline` that command asks of it. Checked when drawn.
   */
  atlasOneClickAvailable(monster: ArtTarget): boolean
  /**
   * One click. A monster that already has a token in Atlas's library is left
   * as it is (MYDND-513). Otherwise the type token first if the note has no
   * art, its art named in the `statblock` block if it is not there
   * (MYDND-442), then Atlas's own command run on the note, which imports its
   * image as a library token linked to it and says so in its notice.
   */
  importToAtlas(monster: ArtTarget): Promise<AtlasImport>
  /** Give the monster's token in Atlas's library the art its note has now. `false` when it could not. */
  updateAtlasToken(monster: ArtTarget): Promise<boolean>
}

/** The colours a type's token is drawn in: a dark field, so the light glyph reads at 3:1 and better. */
const PALETTE: Record<TypeTokenKey, { field: string; ring: string }> = {
  aberration: { field: '#4c1d95', ring: '#a78bfa' },
  beast: { field: '#3f6212', ring: '#a3e635' },
  celestial: { field: '#854d0e', ring: '#fde047' },
  construct: { field: '#374151', ring: '#9ca3af' },
  dragon: { field: '#7f1d1d', ring: '#f87171' },
  elemental: { field: '#9a3412', ring: '#fb923c' },
  fey: { field: '#831843', ring: '#f9a8d4' },
  fiend: { field: '#450a0a', ring: '#ef4444' },
  giant: { field: '#57534e', ring: '#d6d3d1' },
  humanoid: { field: '#1e3a8a', ring: '#93c5fd' },
  monstrosity: { field: '#14532d', ring: '#4ade80' },
  ooze: { field: '#115e59', ring: '#5eead4' },
  plant: { field: '#166534', ring: '#86efac' },
  undead: { field: '#1f2937', ring: '#e5e7eb' },
  other: { field: '#334155', ring: '#cbd5e1' },
}

/**
 * Each type's glyph, drawn for this plugin on a 100×100 grid centred on
 * (50, 50), in the token's light colour. Original shapes, not D&D Beyond's
 * icons, so they can ship in the public SRD edition.
 */
const GLYPHS: Record<TypeTokenKey, string> = {
  // An eye with a slit pupil, and tentacles under it.
  aberration:
    '<path d="M18 46 Q50 18 82 46 Q50 74 18 46 Z" fill="none" stroke="currentColor" stroke-width="6"/>' +
    '<ellipse cx="50" cy="46" rx="6" ry="13"/>' +
    '<path d="M34 64 Q30 76 38 82 M50 68 Q50 80 46 86 M66 64 Q70 76 62 82" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
  // A paw: four toes over a pad.
  beast:
    '<ellipse cx="32" cy="38" rx="7" ry="9"/><ellipse cx="45" cy="28" rx="7" ry="9"/>' +
    '<ellipse cx="58" cy="28" rx="7" ry="9"/><ellipse cx="70" cy="38" rx="7" ry="9"/>' +
    '<path d="M51 48 C66 48 74 62 70 70 C66 78 58 74 51 74 C44 74 36 78 32 70 C28 62 36 48 51 48 Z"/>',
  // A halo over a radiant star.
  celestial:
    '<ellipse cx="50" cy="22" rx="18" ry="6" fill="none" stroke="currentColor" stroke-width="5"/>' +
    '<path d="M50 34 L56 54 L76 58 L56 62 L50 82 L44 62 L24 58 L44 54 Z"/>',
  // A cog.
  construct:
    '<path d="M44 16 H56 L58 26 L67 30 L76 24 L84 32 L78 41 L82 50 L92 52 V64 L82 66 L78 75 L84 84 L76 92 L67 86 L58 90 L56 100 H44 L42 90 L33 86 L24 92 L16 84 L22 75 L18 66 L8 64 V52 L18 50 L22 41 L16 32 L24 24 L33 30 L42 26 Z" transform="translate(50 50) scale(0.72) translate(-50 -58)"/>' +
    '<circle cx="50" cy="50" r="11" fill="var(--field)"/>',
  // A horned head with a long jaw, seen from the front.
  dragon:
    '<path d="M30 20 L40 36 L50 30 L60 36 L70 20 L68 42 L62 58 L56 80 L50 86 L44 80 L38 58 L32 42 Z"/>' +
    '<path d="M42 50 L47 54 M58 50 L53 54" stroke="var(--field)" stroke-width="4" stroke-linecap="round"/>',
  // A flame.
  elemental:
    '<path d="M50 14 C58 30 72 38 72 58 C72 72 62 84 50 84 C38 84 28 72 28 58 C28 46 36 40 40 30 C44 40 46 46 52 48 C50 38 48 26 50 14 Z"/>' +
    '<path d="M50 54 C56 60 60 64 60 70 C60 76 56 80 50 80 C44 80 40 76 40 70 C40 64 46 60 50 54 Z" fill="var(--field)"/>',
  // Butterfly wings.
  fey:
    '<path d="M48 48 C38 26 18 22 16 34 C14 46 30 52 48 52 Z"/>' +
    '<path d="M52 48 C62 26 82 22 84 34 C86 46 70 52 52 52 Z"/>' +
    '<path d="M48 54 C34 56 24 66 30 76 C36 84 46 70 48 58 Z"/>' +
    '<path d="M52 54 C66 56 76 66 70 76 C64 84 54 70 52 58 Z"/>' +
    '<rect x="47" y="34" width="6" height="40" rx="3"/>',
  // Curved horns over a pointed brow.
  fiend:
    '<path d="M24 16 C18 34 26 48 40 50 L36 42 C30 36 28 28 24 16 Z"/>' +
    '<path d="M76 16 C82 34 74 48 60 50 L64 42 C70 36 72 28 76 16 Z"/>' +
    '<path d="M36 46 L64 46 L60 70 L50 84 L40 70 Z"/>' +
    '<path d="M42 56 L48 60 M58 56 L52 60" stroke="var(--field)" stroke-width="4" stroke-linecap="round"/>',
  // A tall figure beside a small one.
  giant:
    '<circle cx="40" cy="20" r="9"/><path d="M28 32 H52 L56 62 H48 L46 86 H34 L32 62 H24 Z"/>' +
    '<circle cx="70" cy="60" r="5"/><path d="M64 67 H76 L78 80 H74 L73 88 H67 L66 80 H62 Z"/>',
  // A head and shoulders.
  humanoid: '<circle cx="50" cy="34" r="14"/><path d="M22 84 C22 62 34 54 50 54 C66 54 78 62 78 84 Z"/>',
  // Three claw marks.
  monstrosity:
    '<path d="M28 18 C34 40 34 62 26 84 L32 84 C42 62 42 40 34 18 Z"/>' +
    '<path d="M47 14 C53 38 53 62 45 88 L51 88 C61 62 61 38 53 14 Z"/>' +
    '<path d="M66 18 C72 40 72 62 64 84 L70 84 C80 62 80 40 72 18 Z"/>',
  // A drop, with bubbles.
  ooze:
    '<path d="M50 16 C62 36 72 48 72 62 C72 76 62 86 50 86 C38 86 28 76 28 62 C28 48 38 36 50 16 Z"/>' +
    '<circle cx="42" cy="64" r="5" fill="var(--field)"/><circle cx="56" cy="72" r="3" fill="var(--field)"/>' +
    '<circle cx="76" cy="26" r="5"/><circle cx="24" cy="34" r="3"/>',
  // A leaf, with its vein.
  plant:
    '<path d="M24 80 C20 44 44 20 80 18 C82 54 58 80 24 80 Z"/>' +
    '<path d="M28 76 C42 62 54 48 70 30" fill="none" stroke="var(--field)" stroke-width="4" stroke-linecap="round"/>',
  // A skull.
  undead:
    '<path d="M50 16 C70 16 82 30 82 48 C82 58 76 64 70 66 V80 H30 V66 C24 64 18 58 18 48 C18 30 30 16 50 16 Z"/>' +
    '<circle cx="37" cy="48" r="8" fill="var(--field)"/><circle cx="63" cy="48" r="8" fill="var(--field)"/>' +
    '<path d="M50 56 L45 66 H55 Z" fill="var(--field)"/>' +
    '<path d="M40 72 V80 M50 72 V80 M60 72 V80" stroke="var(--field)" stroke-width="3"/>',
  // A question of what it is: a plain diamond.
  other: '<path d="M50 16 L80 50 L50 84 L20 50 Z" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/><circle cx="50" cy="50" r="8"/>',
}

/** The size, in pixels, a default token is drawn and saved at. Atlas draws tokens at 256. */
export const TOKEN_SIZE = 256

/**
 * A type's default token as a standalone SVG: a ring and a field in the
 * type's colours, its glyph in the middle. `other` is the generic token.
 * The glyphs say `currentColor` and `var(--field)`, and both are replaced by
 * the literal colours here: drawn as an `<img>` to be rasterised, an SVG
 * resolves neither reliably in a presentation attribute.
 */
export function typeTokenSvg(key: TypeTokenKey): string {
  const { field, ring } = PALETTE[key]
  const glyph = GLYPHS[key].replaceAll('var(--field)', field).replaceAll('currentColor', ring)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TOKEN_SIZE}" height="${TOKEN_SIZE}" viewBox="0 0 100 100" fill="${ring}">` +
    `<circle cx="50" cy="50" r="48" fill="${field}" stroke="${ring}" stroke-width="4"/>` +
    `<g transform="translate(50 50) scale(0.8) translate(-50 -50)">${glyph}</g>` +
    `</svg>`
  )
}
