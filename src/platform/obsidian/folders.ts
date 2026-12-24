import type { App } from 'obsidian'

/**
 * Create one folder, its parent being there already.
 *
 * `createFolder` is wrapped because Obsidian throws "Folder already exists"
 * rather than succeeding quietly, and two writes racing to create the same
 * folder is a real sequence — the settings page can create a campaign while an
 * import is writing harvests. An existing folder is the outcome wanted either
 * way, so the throw carries no information worth propagating; anything else
 * fails the `create` immediately afterwards, where the error is about the
 * actual problem.
 *
 * **Except a folder spelled with other capitals (MYDND-299).** A folder
 * setting of `characters` in a vault whose folder is `Characters` finds no
 * folder in the index, and on macOS or Windows the note is then written into
 * `Characters/` on disk, where every lookup by `characters/` misses it: the
 * character is converted and nowhere to be seen, and the next attempt fails on
 * the file it left. Refused before anything is written, naming the setting to
 * change. The case-sensitive `exists` tells it from a folder the index has not
 * caught up with yet, which is the race above.
 */
export async function createFolderOnDisk(app: App, folder: string): Promise<void> {
  const { adapter } = app.vault
  if (folder === '' || app.vault.getFolderByPath(folder)) return
  if ((await adapter.exists(folder)) && !(await adapter.exists(folder, true))) {
    throw new Error(
      `the folder "${folder}" is spelled with different capitals in this vault. ` +
        "Set this plugin's folder to the folder's exact name, in its settings.",
    )
  }
  try {
    await app.vault.createFolder(folder)
  } catch {
    /* already there, or about to fail louder on `create` */
  }
}
