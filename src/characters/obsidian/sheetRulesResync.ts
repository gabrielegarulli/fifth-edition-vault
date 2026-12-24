import { Notice, type Plugin } from 'obsidian'

import { reported } from '../../platform'
import { ObsidianStateVault } from '../../platform/host'
import { isCharacterNote } from '../../characterModel'
import { createSheetRulesWatch, resyncEach, sheetRulesKey, type SheetRulesWatch } from '../model/sheetRulesWatch'
import { characterNoteStores, type NoteStoresHost } from './noteStores'

export interface SheetRulesResyncHost extends NoteStoresHost {
  campaignsFolder: () => string
}

/**
 * Keep every character's frontmatter `ac`, which Atlas reads, and a Vault
 * character's attacks in step with the active campaign's rules (MYDND-348).
 *
 * Before this, turning the loadout system or the armour masteries on or off
 * changed the sheet at once, because the sheet projects on every read, and the
 * `ac` property only at the character's next inventory change. Now a change to a
 * campaign note that moves those rules re-syncs every character note under the
 * character folder, one write each through `syncSheet`. So does choosing
 * another campaign, through `check`.
 *
 * The watch starts once the layout is ready, so the rules it remembers are read
 * off a filled metadata cache and opening Obsidian writes nothing.
 */
export function registerSheetRulesResync(plugin: Plugin, host: SheetRulesResyncHost): { check(): void } {
  let watch: SheetRulesWatch | null = null

  const resync = async (): Promise<void> => {
    const { syncSheet } = characterNoteStores(plugin.app, host)
    const paths = new ObsidianStateVault(plugin.app)
      .notesUnder(host.characterFolder())
      .filter(n => isCharacterNote(n.frontmatter))
      .map(n => n.path)
    const failed = await resyncEach(
      paths,
      syncSheet,
      (path, cause) => console.error(`[my-dnd-vault] updating the AC of ${path} failed`, cause),
    )
    if (failed.length > 0) {
      new Notice(
        reported(
          'Y3NK8E',
          `The campaign's rules changed, but the AC property of ${failed.length} character note(s) could not be updated: ` +
            `${failed.join(', ')}. Their sheets are right; Atlas reads the old AC until their next inventory change.`,
        ),
        20000,
      )
    }
  }

  plugin.app.workspace.onLayoutReady(() => {
    watch = createSheetRulesWatch(() => sheetRulesKey(host.campaignRules()), resync)
    plugin.registerEvent(
      plugin.app.metadataCache.on('changed', file => {
        if (file.path.startsWith(`${host.campaignsFolder()}/`)) void watch?.check().catch(() => {})
      }),
    )
  })

  return {
    check: () => {
      void watch?.check().catch(() => {})
    },
  }
}
