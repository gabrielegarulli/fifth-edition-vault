import { type App, Notice } from 'obsidian'

import { itemDataSource, type SheetRules } from '../../characterModel'
import { createVaultCompendium } from '../../compendium/host'
import { type NoteFoldersSettings, reasonOf, reported } from '../../platform'
import { ObsidianStateVault } from '../../platform/host'
import { createCharacterStores } from '../store/characterStores'

/**
 * What a host says about the vault before a character note is written.
 *
 * **Every field is required.** `campaignRules` and `noteFolders` were optional
 * trailing arguments, and the save left both the rules and the item notes out
 * with nothing to say so: each save wrote Atlas an AC without the armour worn
 * and weapons without damage (MYDND-450).
 */
export interface NoteStoresHost {
  characterFolder: () => string
  noteFolders: () => NoteFoldersSettings
  /** The active campaign's rules, read live (MYDND-278, MYDND-344). */
  campaignRules: () => SheetRules
}

/** The character stores over a host `App`, with everything a projection reads. */
export function characterNoteStores(app: App, host: NoteStoresHost) {
  const compendium = createVaultCompendium(app, host.noteFolders)
  // `source` reads each worn item's fence, where an armour's AC and a weapon's
  // damage are (MYDND-57).
  const content = { items: compendium.items, magicItems: compendium.magicItems, source: itemDataSource(compendium) }
  const stores = createCharacterStores(new ObsidianStateVault(app), host.characterFolder, host.campaignRules, content)

  /** Lay what is worn over the numbers Atlas reads: `ac`, `hp` and a Vault character's attacks. */
  const syncSheet = (path: string): Promise<void> => stores.inventory.syncSheet(path, content)

  /**
   * `syncSheet` after a save. **Never throws**: the character is already in its
   * note, so failing here must not read as "could not save", which makes the
   * player save again, and a new character's second save is a second note.
   */
  const syncAfterSave = async (path: string, name: string): Promise<void> => {
    try {
      await syncSheet(path)
    } catch (err) {
      new Notice(
        reported(
          'H8V3QM',
          `${name} was saved, but the AC, hit points and attacks Atlas reads could not be updated: ${reasonOf(err)}. ` +
            'The sheet here is right; Atlas shows them without worn gear until the next save or inventory change.',
          err,
        ),
        20000,
      )
    }
  }

  return { compendium, characters: stores.characters, syncSheet, syncAfterSave }
}
