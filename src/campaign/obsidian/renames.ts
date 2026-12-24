import { Notice, type Plugin, TFile } from 'obsidian'

import { ObsidianStateVault } from '../../platform/host'
import { type CampaignDependant, campaignRename, type CampaignRename, renameNotice } from '../model/rename'
import { renameCampaign } from '../store/rename'
import { reasonOf, reported } from '../../platform'

export interface CampaignRenamesHost {
  campaignsFolder: () => string
  sessionsFolder: () => string
  /** Everything keyed by a campaign's name: the log's, and the gm's the plugin hands in. */
  dependants: () => readonly CampaignDependant[]
  /** Told first, before anything moves: the plugin rebinds the chosen campaign here. */
  onRenamed: (rename: CampaignRename) => void
}

/**
 * The owner of a campaign's rename (MYDND-384).
 *
 * A campaign *is* its note's name, so renaming the note in Obsidian renamed
 * the campaign and orphaned everything keyed by the old name: the log, the
 * running encounter, the saved encounters, and the session notes' `campaign:`.
 * The chosen campaign, a slug in `data.json`, stopped resolving too. Now a
 * rename of a note directly in the campaigns folder rebinds the choice and
 * moves the rest (`renameCampaign`), and a notice says what moved and what was
 * left.
 *
 * Only while the plugin runs: a campaign renamed with the plugin off, or on
 * another device and synced here, arrives as a delete and a create, and its
 * log stays under the old name.
 */
export function registerCampaignRenames(plugin: Plugin, host: CampaignRenamesHost): void {
  plugin.registerEvent(
    plugin.app.vault.on('rename', (file, oldPath) => {
      if (!(file instanceof TFile)) return
      const rename = campaignRename(oldPath, file.path, host.campaignsFolder())
      if (!rename) return
      host.onRenamed(rename)
      renameCampaign(new ObsidianStateVault(plugin.app), rename, host.dependants(), host.sessionsFolder())
        .then(report => {
          const text = renameNotice(rename, report)
          if (!text) return
          if (report.failed.length > 0) new Notice(reported('T9CR5G', text, report), 0)
          else new Notice(text, report.refused.length > 0 ? 0 : 8000)
        })
        .catch((error: unknown) => {
          new Notice(reported('7T5498', `Campaign renamed, but what it keys could not be moved: ${reasonOf(error)}`, error), 0)
        })
    }),
  )
}
