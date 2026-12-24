// The one write a monster note gets from this plugin (MYDND-290): its `image:`,
// in the frontmatter and in the `statblock` block (MYDND-442).

import { bodyHash, withStatblockImage } from '../../compendium'
import { FenceUnreadableError, parseNote, serialiseNote, type StateVault } from '../../platform'

/** What a write did: named the art somewhere it was missing, or left a note that had it. */
export type ArtOutcome = 'written' | 'kept'

/**
 * Give a monster note its art in both places it is read from. The frontmatter
 * is what the Bestiary's cards and a Base draw; the `statblock` block is what
 * Atlas VTT builds a token from (`compendium/model/statblockArt.ts`).
 *
 * **The block is the body, and `export_hash` is a hash of the body**, so the
 * stamp follows this write: the note stays the exporter's, and an update still
 * reaches it, carrying the art over (`stampedWrite`). A note already edited
 * by hand keeps its old stamp, because a new one would bless the edit and the
 * next update would overwrite it.
 *
 * Without `replace`, art the note names is kept: the bulk pass must never
 * overwrite a curated token. A note whose frontmatter names art and whose block
 * does not gets **its own** art written into the block, not `image`.
 */
export function setMonsterImage(vault: StateVault, notePath: string, image: string, { replace }: { replace: boolean }): Promise<ArtOutcome> {
  return writeArt(vault, notePath, own => (replace || own === null ? image : own), replace)
}

/**
 * Name the art a note's frontmatter already has in its `statblock` block too
 * (MYDND-442), for every note given art before the block was written. A note
 * with no art, or whose block names some, is left as it is.
 */
export function completeMonsterImage(vault: StateVault, notePath: string): Promise<ArtOutcome> {
  return writeArt(vault, notePath, own => own, false)
}

/** How often a note may change under a write before it is given up on. */
const TRIES = 3

/**
 * Work out the note's next text, then write it in one `StateVault.write` over
 * the text it was worked out from. The hash is async and the transform is not,
 * so a note that changed in between is read and worked out again.
 *
 * A missing note is refused rather than created, since `write` would make one
 * from the transform.
 */
async function writeArt(vault: StateVault, notePath: string, choose: (own: string | null) => string | null, replace: boolean): Promise<ArtOutcome> {
  for (let n = 0; n < TRIES; n += 1) {
    const before = await vault.read(notePath)
    if (before === null) throw new Error(`There is no note at ${notePath}.`)
    const next = await withArt(before, notePath, choose, replace)
    if (next === null) return 'kept'
    let raced = false
    await vault.write(notePath, current => {
      if (current === before) return next
      raced = true
      return current
    })
    if (!raced) return 'written'
  }
  throw new Error(`${notePath} kept changing while its art was written. Try again.`)
}

/** The note with its art in both places, or `null` when it already says so. */
async function withArt(markdown: string, notePath: string, choose: (own: string | null) => string | null, replace: boolean): Promise<string | null> {
  const { frontmatter, body } = parseNote(markdown)
  const own = typeof frontmatter.image === 'string' && frontmatter.image.trim() !== '' ? frontmatter.image : null
  const image = choose(own)
  if (image === null) return null

  const nextBody = withStatblockImage(body, image, { replace })
  if (nextBody === null) {
    throw new FenceUnreadableError(`The \`statblock\` block in ${notePath} cannot be read, so its art cannot be written to safely. Fix it in Obsidian first.`)
  }
  if (frontmatter.image === image && nextBody === body) return null

  const stamped = typeof frontmatter.export_hash === 'string' && frontmatter.export_hash === (await bodyHash(body))
  return serialiseNote({
    frontmatter: { ...frontmatter, image, ...(stamped && { export_hash: await bodyHash(nextBody) }) },
    body: nextBody,
  })
}
