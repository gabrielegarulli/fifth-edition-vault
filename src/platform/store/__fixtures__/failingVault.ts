import { MemoryVault } from './memoryVault'

/**
 * A `MemoryVault` whose next matching write is refused, once, leaving the note
 * as it was: a full disk or a file another program holds (MYDND-456).
 *
 * `match` sees the note as it would have been written, so a test can stop a
 * save at the write that carries one thing (the kit's gold, the second part)
 * however many writes the code under test makes of it.
 */
export class FailingVault extends MemoryVault {
  private refuse: ((path: string, markdown: string) => boolean) | null = null

  failNextWrite(match: (path: string, markdown: string) => boolean): void {
    this.refuse = match
  }

  override async write(path: string, transform: (markdown: string) => string): Promise<void> {
    if (this.refuse?.(path, transform(this.files.get(path) ?? ''))) {
      this.refuse = null
      throw new Error('The disk is full.')
    }
    return super.write(path, transform)
  }
}
