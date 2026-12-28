/**
 * A fence a write was about to replace, and could not read.
 *
 * **A reader degrades; a writer refuses** (ADR 0003). Every fence's reader
 * treats a block it cannot read as empty, on purpose: a hand-broken block must
 * not take out the sheet, the tracker or the log. A writer that did the same
 * would write that empty value back, and the GM's bag, fight or day would be
 * gone with no undo, because nothing in the vault is in a repository. So the
 * write throws this instead, and its message is a sentence the UI shows as is.
 *
 * A file of its own because both `fenceForWrite.ts` and the `note.ts` it imports
 * throw it (MYDND-506).
 */
export class FenceUnreadableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'FenceUnreadableError'
  }
}
