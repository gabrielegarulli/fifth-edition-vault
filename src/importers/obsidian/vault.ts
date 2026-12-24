import { type App, normalizePath } from 'obsidian'

import { createFolderOnDisk } from '../../platform/host'
import type { WritableVault } from '../5e-tools/importers/entityImporter'

/**
 * Builds the vault adapter the 5e-tools importer uses to read JSON and write notes.
 *
 * `exists` asks the disk as well as Obsidian's index, which matches capitals
 * where Windows' and macOS' disks do not (MYDND-299). A note there under other
 * capitals then cannot be read, so the importer leaves it and goes on, where
 * `create` would have stopped the import half-way (MYDND-451). A `sensitive`
 * check is of the path the user typed to import, which must be the index's.
 *
 * @param app Obsidian app.
 * @returns Writable vault backed by the app vault.
 */
export function writableVaultFromApp(app: App): WritableVault {
  return {
    exists: async (path, sensitive) => {
      const target = normalizePath(path)
      if (app.vault.getAbstractFileByPath(target)) return true
      return sensitive ? false : app.vault.adapter.exists(target)
    },
    list: path => app.vault.adapter.list(normalizePath(path)),
    read: async path => {
      const file = app.vault.getFileByPath(normalizePath(path))
      if (!file) throw new Error(`The JSON file was not found: ${path}`)
      return app.vault.read(file)
    },
    create: (path, content) => app.vault.create(normalizePath(path), content),
    process: async (path, transform) => {
      const file = app.vault.getFileByPath(normalizePath(path))
      if (!file) throw new Error(`The note was not found: ${path}`)
      return app.vault.process(file, transform)
    },
    createFolder: path => createFolderOnDisk(app, normalizePath(path)),
    getFolderByPath: path => app.vault.getFolderByPath(normalizePath(path)),
  }
}
