/**
 * The vault's change journal (MYDND-374): a generation that moves on every
 * change, and the paths each change named.
 *
 * A catalog keeps its rows against a generation and, when the generation has
 * moved, asks `since(gen)` what changed in between: a set of paths it can test
 * against its own folders, or `'all'` when something changed that no path
 * describes (a folder setting, Obsidian's startup `resolved`) or when the
 * journal no longer remembers that far back. `'all'` is always a safe answer;
 * an empty set never is unless nothing happened.
 *
 * Pure, so the host (`platform/obsidian/vaultJournal.ts`), `FixtureVault` and a
 * test all record into the same thing. **Recording is immediate**: a cache
 * read right after a write must see it, so the 250ms coalescing stays in the
 * hook layer, which subscribes here.
 */
import type { VaultChanges } from './source'

export type Changes = 'all' | ReadonlySet<string>

/** One recorded change: the paths it named, or `null` for "everything". */
export type ChangeListener = (paths: readonly string[] | null, immediate: boolean) => void

/** How many changes `since` can answer exactly; older generations get `'all'`. */
const KEEP = 512

export class ChangeJournal {
  private gen = 0
  /** The paths of generations `gen - entries.length + 1 … gen`, oldest first. */
  private readonly entries: Array<readonly string[] | null> = []
  private readonly listeners = new Set<ChangeListener>()

  generation(): number {
    return this.gen
  }

  /**
   * Record a change. `paths` empty or `null` means everything; `immediate` is
   * for the subscribers, saying the change should not wait for coalescing (a
   * folder setting, MYDND-184).
   */
  record(paths: readonly string[] | null, immediate = false): void {
    const named = paths && paths.length > 0 ? [...paths] : null
    this.gen += 1
    this.entries.push(named)
    if (this.entries.length > KEEP) this.entries.shift()
    for (const fn of [...this.listeners]) fn(named, immediate)
  }

  /** What changed after generation `gen`. */
  since(gen: number): Changes {
    if (gen >= this.gen) return EMPTY
    const back = this.gen - gen
    if (back > this.entries.length) return 'all'
    const out = new Set<string>()
    for (const paths of this.entries.slice(this.entries.length - back)) {
      if (paths === null) return 'all'
      for (const p of paths) out.add(p)
    }
    return out
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

const EMPTY: ReadonlySet<string> = new Set()

/**
 * A value worked out from the vault, kept until a change touches what it read
 * (MYDND-382): the plugin's `campaignRules`, which lists the campaigns, and
 * with Armour Masteries on reads the optional features, was asked on every
 * character read.
 *
 * Kept per journal generation, and over a change none of whose paths
 * `touches` (a roll's `log/` append, a character's own edit); rebuilt when
 * `key` answers differently (a setting no file holds, such as the active
 * campaign), on `'all'`, and on every call where `changes` answers `null`,
 * since then nothing says when the value went stale.
 */
export function memoOnChanges<T>(options: {
  changes: () => VaultChanges | null
  key: () => string
  touches: (path: string) => boolean
  build: () => T
}): () => T {
  let kept: { journal: VaultChanges; generation: number; key: string; value: T } | null = null
  return () => {
    const journal = options.changes()
    if (!journal) return options.build()
    const generation = journal.generation()
    const key = options.key()
    if (kept && kept.journal === journal && kept.key === key) {
      if (kept.generation === generation) return kept.value
      const since = journal.since(kept.generation)
      if (since !== 'all' && ![...since].some(options.touches)) {
        kept.generation = generation
        return kept.value
      }
    }
    const value = options.build()
    kept = { journal, generation, key, value }
    return value
  }
}
