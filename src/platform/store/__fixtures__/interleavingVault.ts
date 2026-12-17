import { MemoryVault } from './memoryVault'

/**
 * A `MemoryVault` that runs `between` once, just before the next write to
 * `path` applies its transform: the store has read the note and is about to
 * write, and something else writes first (MYDND-367, shared since MYDND-371).
 */
export class InterleavingVault extends MemoryVault {
  private pending: { path: string; between: () => Promise<unknown> } | null = null

  beforeNextWrite(path: string, between: () => Promise<unknown>): void {
    this.pending = { path, between }
  }

  override async write(path: string, transform: (markdown: string) => string): Promise<void> {
    const pending = this.pending
    if (pending && pending.path === path) {
      this.pending = null
      await pending.between()
    }
    return super.write(path, transform)
  }
}
