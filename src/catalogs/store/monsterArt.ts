// The one write a monster note gets from this plugin (MYDND-290): its `image:`.

import { parseNote, serialiseNote, type StateVault } from '../../platform'

/** What `setMonsterImage` did: wrote the key, or left a note that already had art. */
export type ArtOutcome = 'written' | 'kept'

/**
 * Give a monster note an `image:`, the key Atlas VTT reads a stat block's token
 * art from first (`image`, then `token`, then `token-image`) and the Bestiary's
 * cards draw. One `Vault.process`; the body is never touched.
 *
 * **Frontmatter only, on purpose.** An exported note's `export_hash` is a hash
 * of its body, so the exporter still knows the note as its own and a re-export
 * goes on replacing it, while `existingImage` finds the art file and writes
 * the key back. The statblock fence's `image:` line would be the body, and the
 * note would read as hand-edited from then on.
 *
 * Without `replace`, a note that already names art is kept as it is: the bulk
 * pass must never overwrite a curated token. A missing note is refused rather
 * than created, since `StateVault.write` would make one from the transform.
 */
export async function setMonsterImage(
  vault: StateVault,
  notePath: string,
  image: string,
  { replace }: { replace: boolean },
): Promise<ArtOutcome> {
  const current = await vault.read(notePath)
  if (current === null) throw new Error(`There is no note at ${notePath}.`)
  if (!replace && hasImage(parseNote(current).frontmatter)) return 'kept'

  let outcome: ArtOutcome = 'kept'
  await vault.write(notePath, markdown => {
    const doc = parseNote(markdown)
    if (!replace && hasImage(doc.frontmatter)) {
      outcome = 'kept'
      return markdown
    }
    if (doc.frontmatter.image === image) {
      outcome = 'kept'
      return markdown
    }
    outcome = 'written'
    return serialiseNote({ frontmatter: { ...doc.frontmatter, image }, body: doc.body })
  })
  return outcome
}

const hasImage = (frontmatter: Record<string, unknown>): boolean =>
  typeof frontmatter.image === 'string' && frontmatter.image.trim() !== ''
