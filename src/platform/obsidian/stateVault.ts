import { type App, normalizePath } from 'obsidian'

import { ObsidianVaultSource } from './source'
import type { NoteRef, StateVault } from '../store/vault'

/**
 * **The only writer-side file that imports `obsidian`** — the counterpart of
 * `./source.ts`, and for the same reason.
 */

/**
 * Writes to the host vault through Obsidian's own APIs.
 *
 * `Vault.process` is the whole write path. It is Obsidian's atomic
 * read-modify-write: it reads the current contents, hands them to the transform
 * and writes the result in one operation, retrying if the file changed
 * underneath. That is why `StateVault` exposes nothing else — a `setFrontmatter`
 * paired with a `setBody` would be two writes and a window in which the note is
 * half-updated, which is exactly what the plan's "one file write" rules out.
 *
 * **Creating a note is not atomic**, so writes to one path are queued and run
 * one after another (MYDND-376, `queues` below).
 *
 * **`FileManager.processFrontMatter` is deliberately not used**, even though it
 * is the obvious API for editing frontmatter. It only edits frontmatter, so a
 * mutation that also touches a fence — every harvest, and every character in
 * MYDND-6 — would need it *and* a `process`, and that is the two-write shape
 * again. One primitive that can express both is worth re-serialising the
 * frontmatter ourselves for.
 */
export class ObsidianStateVault implements StateVault {
  /** Reading a folder is identical to the content layer's, so it is that code. */
  private readonly source: ObsidianVaultSource

  constructor(private readonly app: App) {
    this.source = new ObsidianVaultSource(app)
  }

  notesIn(folder: string): NoteRef[] {
    return this.source.notesIn(folder)
  }

  notesUnder(folder: string): NoteRef[] {
    return this.source.notesUnder(folder)
  }

  async read(path: string): Promise<string | null> {
    const file = this.app.vault.getFileByPath(normalizePath(path))
    if (!file) return null
    // `cachedRead`, not `read`: the only caller is the harvest detail view, and
    // a note about to be *written* goes through `process`, which reads for
    // itself. Taking the cached copy here cannot therefore go stale under a
    // write.
    return this.app.vault.cachedRead(file)
  }

  /**
   * The last write queued on each path, settled either way (MYDND-376).
   *
   * `Vault.process` is atomic, but *creating* a note is not: it is an index
   * check, an awaited `ensureFolder` and `exists`, then `create`. Two writes to
   * one new path — the first two lines of a day's log, a roll's settle and a
   * damage line — both saw no file, and the second was refused as "on disk, but
   * not indexed yet". Queued, the second starts once the first has created the
   * note, finds it in the index and `process`es it.
   *
   * Stored settled, so a failed write releases the next rather than failing it
   * too; dropped once nothing follows it, so the map holds only paths with a
   * write in flight.
   */
  private readonly queues = new Map<string, Promise<void>>()

  write(path: string, transform: (markdown: string) => string): Promise<void> {
    const target = normalizePath(path)
    const run = (this.queues.get(target) ?? Promise.resolve()).then(() => this.writeNow(target, transform))
    const settled = run.then(
      () => undefined,
      () => undefined,
    )
    this.queues.set(target, settled)
    void settled.then(() => {
      if (this.queues.get(target) === settled) this.queues.delete(target)
    })
    return run
  }

  private async writeNow(target: string, transform: (markdown: string) => string): Promise<void> {
    if (await this.processIfIndexed(target, transform)) return

    // A vault that has never had a campaign has no `campaigns/` folder, which is
    // the normal first-run state rather than an error. `create` does not make
    // parents.
    await this.ensureFolder(target)
    // `create` asks the disk, and `getFileByPath` above asks Obsidian's index,
    // which matches capitals exactly where macOS and Windows do not. A file the
    // index has not got under this spelling would be refused with Obsidian's
    // bare "File already exists." and no path (MYDND-299): say which, and why.
    //
    // The queue covers this plugin's own writes. A note that something else
    // created while `ensureFolder` was awaited (a sync, another window) is in
    // the index by now more often than not, and is then `process`ed instead.
    const { adapter } = this.app.vault
    if (await adapter.exists(target)) {
      if (await this.processIfIndexed(target, transform)) return
      throw new Error(
        (await adapter.exists(target, true))
          ? `${target} is on disk, but Obsidian has not indexed it yet. Wait a moment and try again.`
          : `a file named ${target} with different capitals is already on disk. Rename or move it, then try again.`,
      )
    }
    try {
      await this.app.vault.create(target, transform(''))
    } catch (error) {
      // Created by someone else between `exists` and `create`.
      if (await this.processIfIndexed(target, transform)) return
      throw error
    }
  }

  /** `process` the note at `target` if Obsidian's index has it; `false` if not. */
  private async processIfIndexed(target: string, transform: (markdown: string) => string): Promise<boolean> {
    const file = this.app.vault.getFileByPath(target)
    if (!file) return false
    await this.app.vault.process(file, transform)
    return true
  }

  /**
   * Create every missing ancestor folder of `path`.
   *
   * Each `createFolder` is wrapped because Obsidian throws "Folder already
   * exists" rather than succeeding quietly, and two writes racing to create the
   * same folder is a real sequence — the settings page can create a campaign
   * while an import is writing harvests. An existing folder is the outcome
   * wanted either way, so the throw carries no information worth propagating;
   * anything else fails the `create` immediately afterwards, where the error is
   * about the actual problem.
   *
   * **Except a folder spelled with other capitals (MYDND-299).** A folder
   * setting of `characters` in a vault whose folder is `Characters` finds no
   * folder in the index, and on macOS or Windows the note is then written
   * into `Characters/` on disk, where every lookup by `characters/` misses it:
   * the character is converted and nowhere to be seen, and the next attempt
   * fails on the file it left. Refused before anything is written, naming the
   * setting to change. The case-sensitive `exists` tells it from a folder the
   * index has not caught up with yet, which is the race above.
   */
  private async ensureFolder(path: string): Promise<void> {
    const { adapter } = this.app.vault
    const parts = path.split('/').slice(0, -1)
    for (let i = 1; i <= parts.length; i += 1) {
      const folder = parts.slice(0, i).join('/')
      if (folder === '' || this.app.vault.getFolderByPath(folder)) continue
      if ((await adapter.exists(folder)) && !(await adapter.exists(folder, true))) {
        throw new Error(
          `the folder "${folder}" is spelled with different capitals in this vault. ` +
            "Set this plugin's folder to the folder's exact name, in its settings.",
        )
      }
      try {
        await this.app.vault.createFolder(folder)
      } catch {
        /* already there, or about to fail louder on `create` */
      }
    }
  }
}
