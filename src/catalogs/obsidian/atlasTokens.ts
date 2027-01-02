import { type App, normalizePath, TFile } from 'obsidian'

import { atlasApi } from '../../platform/host'
import { artIsNewer, ATLAS_FORMATS, type AtlasLibrary, isAnimated, libraryOf, linkedToken, type LibraryToken } from '../model/atlasTokens'
import { mimeOf, toWebp } from './webp'

/**
 * A monster's token in Atlas VTT's library, through Atlas's public API
 * (MYDND-513). It looks and it updates; **it never makes one**. Checked with
 * Atlas 0.25.0: `libraryTokens.create` takes no size, so a Large monster's
 * token comes out Medium, and it crops the art, so Atlas's own command still
 * makes the token (`tokenArt.ts`).
 */

/** Atlas's library now; `null` without Atlas, or with one before 0.24. */
export const atlasLibrary = (app: App): AtlasLibrary | null => libraryOf(atlasApi(app))

/** The image a note's `image:` names, as a file in the vault. */
function artOf(app: App, notePath: string): TFile | null {
  const note = app.vault.getFileByPath(notePath)
  const image: unknown = note ? app.metadataCache.getFileCache(note)?.frontmatter?.image : undefined
  if (typeof image !== 'string' || image.trim() === '') return null
  const path = image.trim().replace(/^!?\[\[|\]\]$/g, '').split('|')[0]
  return app.vault.getFileByPath(normalizePath(path)) ?? app.metadataCache.getFirstLinkpathDest(path, notePath)
}

const dated = (file: TFile | null) => file && { path: file.path, mtime: file.stat.mtime }

/** Whether the monster's art was changed after its token's image was made. */
export const tokenIsBehind = (app: App, notePath: string, token: LibraryToken): boolean =>
  artIsNewer(dated(artOf(app, notePath)), dated(app.vault.getFileByPath(token.imagePath)))

/** How long a new token is waited for, and how often it is looked for. */
const APPEARS_WITHIN = 10_000
const LOOK_EVERY = 250

/**
 * Whether the note has a token, waiting for one Atlas is making now: its
 * command answers before the image is converted, and tells its caller nothing.
 */
export async function tokenAppears(app: App, notePath: string): Promise<boolean> {
  for (let waited = 0; ; waited += LOOK_EVERY) {
    const library = atlasLibrary(app)
    if (library && (await linkedToken(library, notePath))) return true
    if (waited >= APPEARS_WITHIN) return false
    await new Promise<void>(resolve => window.setTimeout(resolve, LOOK_EVERY))
  }
}

/**
 * Give the note's token the note's art as it is now, in place: its uses on
 * maps and in encounters stay. Everything is looked up again, since the GM was
 * asked in between. Throws with the reason, Atlas's own where it has one.
 */
export async function updateTokenArt(app: App, notePath: string): Promise<void> {
  const library = atlasLibrary(app)
  if (!library) throw new Error('Atlas VTT is not enabled.')
  const found = await linkedToken(library, notePath)
  if (!found) throw new Error('its token is no longer in Atlas’s library.')
  const art = artOf(app, notePath)
  if (!art) throw new Error('its art is no longer in the vault.')
  if (art.path === found.token.imagePath) throw new Error('its art is the token’s own image.')
  const image = await imageFor(app, art, found.token)
  if (!(await library.libraryTokens.update(found.token.id, { image }))) throw new Error('its token is no longer in Atlas’s library.')
}

/**
 * The art as Atlas's API wants it. The API keeps the middle of an image, which
 * suits a token with a ring; one without a ring holds its whole image, so that
 * one's art goes in with a margin to lose.
 */
async function imageFor(app: App, art: TFile, token: LibraryToken): Promise<ArrayBuffer> {
  const bytes = await app.vault.readBinary(art)
  if (isAnimated(art.extension, bytes)) return bytes
  const whole = token.look?.ring === null
  if (!whole && ATLAS_FORMATS.has(art.extension.toLowerCase())) return bytes
  return toWebp(new Blob([bytes], { type: mimeOf(art.extension) }), { whole })
}
