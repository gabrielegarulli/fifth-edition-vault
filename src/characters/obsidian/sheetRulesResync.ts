import { Notice, type Plugin } from 'obsidian'

import type { NoteFoldersSettings } from '../../platform'
import { ObsidianStateVault } from '../../platform/host'
import { createVaultCompendium } from '../../compendium/host'
import { isCharacterNote, itemDataSource, type SheetRules } from '../../characterModel'
import { createCharacterStores } from '../store/characterStores'
import { createSheetRulesWatch, resyncEach, sheetRulesKey, type SheetRulesWatch } from '../model/sheetRulesWatch'

export interface SheetRulesResyncHost {
  campaignRules: () => SheetRules
  characterFolder: () => string
  campaignsFolder: () => string
  noteFolders: () => NoteFoldersSettings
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
    const vault = new ObsidianStateVault(plugin.app)
    const compendium = createVaultCompendium(plugin.app, host.noteFolders)
    // `source` reads each worn item's fence, where an armour's AC is (MYDND-57).
    const content = { items: compendium.items, magicItems: compendium.magicItems, source: itemDataSource(compendium) }
    const { inventory } = createCharacterStores(vault, host.characterFolder, host.campaignRules, compendium)
    const paths = vault
      .notesUnder(host.characterFolder())
      .filter(n => isCharacterNote(n.frontmatter))
      .map(n => n.path)
    const failed = await resyncEach(
      paths,
      path => inventory.syncSheet(path, content),
      (path, cause) => console.error(`[my-dnd-vault] updating the AC of ${path} failed`, cause),
    )
    if (failed.length > 0) {
      new Notice(
        `The campaign's rules changed, but the AC property of ${failed.length} character note(s) could not be updated: ` +
          `${failed.join(', ')}. Their sheets are right; Atlas reads the old AC until their next inventory change.`,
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
