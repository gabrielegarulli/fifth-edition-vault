import { Notice, type Plugin } from 'obsidian'

import { reasonOf, reported } from '../../platform'
import { pressedCounters } from '../store/atlasCounters'
import { characterNoteStores, type NoteStoresHost } from './noteStores'

/**
 * Counts a slot, a use or a hit die spent on Atlas's card into the sheet as it
 * is pressed (MYDND-436, ADR 0016). A press by a player at an Atlas Online table
 * is the same: the GM's Atlas writes it into the note.
 *
 * Atlas writes the press into the note's properties, the metadata cache reports
 * it, and this answers with one write that folds it in and stamps the counters
 * again, so the next report has nothing pressed. A note this plugin wrote
 * matches its stamp already.
 *
 * **Never twice for the same presses.** Should a write leave them standing (the
 * vitals block cannot be read, a row the sheet no longer has), the next report
 * of them is dropped: a write loop on a player's note is worse than one press
 * left to the next write, which folds it anyway (`mirroringVault`).
 */
export function registerAtlasCounterFold(plugin: Plugin, host: NoteStoresHost): void {
  let stores: ReturnType<typeof characterNoteStores> | null = null
  const tried = new Map<string, string>()

  plugin.registerEvent(
    plugin.app.metadataCache.on('changed', (file, _text, cache) => {
      const pressed = pressedCounters(cache.frontmatter ?? {})
      if (pressed === '') {
        tried.delete(file.path)
        return
      }
      if (tried.get(file.path) === pressed) return
      tried.set(file.path, pressed)
      stores ??= characterNoteStores(plugin.app, host)
      stores.foldAtlasCounters(file.path).catch((err: unknown) => {
        new Notice(reported('T6WQ4N', `What was spent on ${file.basename}'s Atlas card is not on the sheet: ${reasonOf(err)}`, err), 20000)
      })
    }),
  )
}
