import type { NoteRef } from '../model/source'

/**
 * The vault, as the state layer needs it — the exact counterpart of
 * `VaultSource` for the content layer, and the only thing on the write side that
 * has an Obsidian implementation (`../obsidian/stateVault.ts`).
 *
 * **Writing is one method, and that is the design.** The plan's requirement for
 * this phase is that "each write should still be one file write, not a
 * sequence". Expressing the whole write API as a single atomic read-modify-write
 * makes that structural rather than a promise somebody has to keep: there is no
 * `setFrontmatter` to pair with a `setBody`, so a caller cannot accidentally
 * spend two writes — or leave a note half-updated between them — on one
 * mutation. Obsidian's `Vault.process` is exactly this primitive.
 *
 * Nothing here imports `obsidian`, so every writer above it is testable in plain
 * Node against the in-memory implementation in `__fixtures__/memoryVault.ts` —
 * the same property that lets the readers be verified against a fixture vault.
 */
export interface StateVault {
  /**
   * Every markdown note directly inside `folder`, frontmatter already parsed.
   * Empty when the folder does not exist, which is the normal state of a vault
   * nothing has been written to yet.
   */
  notesIn(folder: string): NoteRef[]

  /**
   * Every markdown note under `folder`, at any depth, frontmatter already
   * parsed. An empty `folder` answers `[]`: nothing walks the vault from its
   * root (MYDND-226, ADR 0013).
   *
   * Needed by the character writers: a character is identified by its
   * `vc_ddb_id` frontmatter and not by its filename, so re-syncing one in place
   * means finding it wherever under the character folder the player has moved
   * or renamed it (MYDND-7). Resolving by folder and filename instead is what
   * produces a second note claiming the same character.
   */
  notesUnder(folder: string): NoteRef[]

  /** The full text of one note, or `null` when there is no such note. */
  read(path: string): Promise<string | null>

  /**
   * Transform one note atomically: read, apply, write, in one operation.
   *
   * `transform` is handed `''` when the note does not exist, and the note — and
   * any missing parent folders — are created from what it returns. It must be
   * pure: Obsidian may call it again if the file changed underneath, and a
   * transform with a side effect would run that side effect twice.
   */
  write(path: string, transform: (markdown: string) => string): Promise<void>

  /**
   * Move a note, or a folder and everything in it, from `from` to `to`
   * (MYDND-384). The one change a `write` cannot make: a note's name is its
   * identity, so what a campaign's name keys (`log/<campaign>/`,
   * `encounters/<campaign>.md`) has to follow the campaign when it is renamed,
   * and rewriting each one under a new name would be a create and a delete,
   * not one write. Missing parent folders are created.
   *
   * **It refuses rather than merges.** With nothing at `from`, or anything
   * already at `to`, it rejects and moves nothing: two days' logs under one
   * name are two notes to reconcile by hand, and overwriting one would lose a
   * note no repository holds a copy of. It changes no file's contents; Obsidian
   * updates links to it as its own setting says.
   */
  move(from: string, to: string): Promise<void>
}

/**
 * A `write` transform that creates a note and never replaces one (MYDND-376).
 *
 * For a writer whose note is new by construction, like a harvest, which takes
 * a free name from `notesIn` and builds the whole note without reading the old
 * one. If the name was taken after all (the index had not caught up, or two
 * writes picked it at once), the transform is handed the note that is there,
 * and replacing it would destroy a note no repository holds a copy of. It
 * refuses instead, and the write rejects with nothing written.
 *
 * A transform rather than a `StateVault` option, so it holds on every vault
 * and every wrapper around one: a flag a test double or a wrapping vault
 * forgot to pass on would quietly turn the overwrite back on.
 */
export function createOnly(path: string, markdown: string): (existing: string) => string {
  return existing => {
    if (existing !== '') throw new Error(`${path} already exists, so it was left as it is. Try again.`)
    return markdown
  }
}

export type { NoteRef }
