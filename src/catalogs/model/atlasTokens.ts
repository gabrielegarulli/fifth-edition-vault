// Atlas VTT's library of tokens, as much of it as a monster's token needs
// (MYDND-513): which token links to a note, and whether its art is behind.
// Pure; the calls and the bytes are `../obsidian/atlasTokens.ts`.

/**
 * A token in Atlas's library. **The types are ours**: Atlas's own are
 * AGPL-3.0-only, so these name only what is read here.
 */
export interface LibraryToken {
  id: string
  name: string
  /** The vault path of the image Atlas stored. */
  imagePath: string
  /** The note it is linked to. */
  statblockPath?: string
  /** `ring: null` is a token drawn without a ring. Absent before Atlas 0.25. */
  look?: { ring?: string | null }
}

export interface AtlasCollection {
  id: string
  name: string
}

/** Atlas's library, since its API 0.3 (Atlas VTT 0.24). */
export interface AtlasLibrary {
  collections: {
    /** Empty until Atlas has loaded its library. */
    list(): readonly AtlasCollection[]
    defaultId(): string | null
  }
  libraryTokens: {
    list(collectionId: string): Promise<readonly LibraryToken[]>
    /** `null` for an id the library does not have. */
    update(id: string, change: { image: ArrayBuffer }): Promise<{ id: string; imagePath: string } | null>
  }
}

const callable = (owner: unknown, ...names: string[]): boolean =>
  typeof owner === 'object' && owner !== null && names.every(name => typeof (owner as Record<string, unknown>)[name] === 'function')

/** The library of whatever Atlas exposes, or `null` for no Atlas and for one without these calls. */
export function libraryOf(api: unknown): AtlasLibrary | null {
  if (typeof api !== 'object' || api === null) return null
  const { collections, libraryTokens } = api as Partial<AtlasLibrary>
  return callable(collections, 'list', 'defaultId') && callable(libraryTokens, 'list', 'update') ? (api as AtlasLibrary) : null
}

/**
 * The token linked to a note, looked for in **every** collection, the default
 * one first. Atlas's own command looks in the default one alone, and gives a
 * monster whose token is elsewhere a second.
 */
export async function linkedToken(library: AtlasLibrary, notePath: string): Promise<{ token: LibraryToken; collection: string } | null> {
  const first = library.collections.defaultId()
  const collections = [...library.collections.list()].sort((a, b) => Number(b.id === first) - Number(a.id === first))
  for (const { id, name } of collections) {
    const token = (await library.libraryTokens.list(id)).find(t => t.statblockPath === notePath)
    if (token) return { token, collection: name }
  }
  return null
}

/** A file, as much of it as says which is newer. */
export interface DatedFile {
  path: string
  mtime: number
}

/**
 * Whether a token's image is behind its monster's art. Atlas resizes and
 * converts what it is given, so the bytes never match and the dates decide;
 * the answer is only ever an offer.
 *
 * **Never when the art is the token's own file**, as Lore's Aboleth has it:
 * Atlas would write its cut-down copy over the original.
 */
export function artIsNewer(art: DatedFile | null, tokenImage: DatedFile | null): boolean {
  if (!art) return false
  if (!tokenImage) return true
  return art.path !== tokenImage.path && art.mtime > tokenImage.mtime
}

/** The side of the centred square Atlas keeps of an image its API is given, as a part of the image's width. */
export const ATLAS_KEEPS = 0.8

/**
 * Where to draw an image so that Atlas's crop leaves all of it: in the middle
 * of a square wide enough that what is cut away is the empty margin. A token
 * made by Atlas's command holds the whole image, with no ring to fill.
 */
export function wholeFrame(width: number, height: number): { side: number; x: number; y: number } {
  const side = Math.ceil(Math.max(width, height) / ATLAS_KEEPS)
  return { side, x: Math.round((side - width) / 2), y: Math.round((side - height) / 2) }
}

/** The formats Atlas's API takes; anything else is converted first. */
export const ATLAS_FORMATS: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'])

/**
 * Whether an image moves: a GIF, or a WebP whose header says so. Atlas stores
 * those as they are, uncropped, and a canvas would keep one still frame.
 */
export function isAnimated(extension: string, bytes: ArrayBuffer): boolean {
  const ext = extension.toLowerCase()
  if (ext === 'gif') return true
  if (ext !== 'webp' || bytes.byteLength < 21) return false
  const head = new Uint8Array(bytes, 0, 21)
  return String.fromCharCode(...head.subarray(12, 16)) === 'VP8X' && (head[20] & 0x02) !== 0
}
