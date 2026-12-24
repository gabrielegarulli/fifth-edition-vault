// A campaign's rename, decided and described (MYDND-384): which vault renames
// are one, what depends on a campaign's name, and what the GM is told after.

import { normaliseFolder } from '../../platform'

/**
 * Something keyed by a campaign's name: a note or a folder whose path holds
 * the slug, like `log/<campaign>/` or `encounters/<campaign>.md`.
 *
 * A domain that keys a note by the campaign says so with one of these, and the
 * rename moves it. `gm` sits above this domain, so it hands its own in through
 * the plugin (`gm/model/campaignDependants.ts`); the log is this domain's.
 */
export interface CampaignDependant {
  /** What it is, as the notice names it: "the log", "the encounter". */
  label: string
  /** Where it is for a campaign: a note (`….md`) or a folder. */
  path(campaignId: string): string
}

/** A campaign note renamed, as slugs: `from` is the old name, `to` the new. */
export interface CampaignRename {
  from: string
  to: string
}

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const slugOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')

/**
 * The campaign renamed by a vault rename, or `null` when it is not one.
 *
 * One only when the note is a markdown note directly in the campaigns folder
 * before and after, under another name: that is the campaign the GM chose
 * under a new name. A note moved in or out of the folder is a campaign
 * created or gone, as `createCampaigns` lists them, and nothing of the old
 * name should follow it anywhere.
 */
export function campaignRename(oldPath: string, newPath: string, campaignsFolder: string): CampaignRename | null {
  const folder = normaliseFolder(campaignsFolder)
  if (folder === '' || !/\.md$/i.test(oldPath) || !/\.md$/i.test(newPath)) return null
  if (parentOf(oldPath) !== folder || parentOf(newPath) !== folder) return null
  const from = slugOf(oldPath)
  const to = slugOf(newPath)
  return from === to ? null : { from, to }
}

/**
 * The stored campaign choice after a rename: the new name when the old one
 * was chosen, else as it was. Without it, `resolveCampaignId` would answer
 * "none chosen" among several campaigns, and the log and the encounter would
 * stop writing until the GM chose again.
 */
export function reboundChoice(chosen: string | null, rename: CampaignRename): string | null {
  return chosen === rename.from ? rename.to : chosen
}

/** What a rename did, one line per dependant and note. */
export interface RenameReport {
  /** "the log": the dependants moved to the new name. */
  moved: string[]
  /** "the log (log/b already exists)": left under the old name. */
  refused: string[]
  /** "sessions/Session 3.md: …": a note that could not be moved or rewritten, with why. */
  failed: string[]
}

export const emptyReport = (): RenameReport => ({ moved: [], refused: [], failed: [] })

/**
 * The notice after a rename, or `null` when nothing depended on the name.
 *
 * A refusal or a failure is said, by name, because what it leaves behind is
 * a log or an encounter the campaign no longer finds; a plain move is said in
 * one line, because a folder appearing under a new name with no word is the
 * other kind of surprise.
 */
export function renameNotice(rename: CampaignRename, report: RenameReport): string | null {
  const lines: string[] = []
  if (report.moved.length > 0) {
    lines.push(`Campaign renamed to "${rename.to}": moved ${listed(report.moved)} with it.`)
  }
  if (report.refused.length > 0) {
    lines.push(
      `Left under "${rename.from}", because the new name was already taken: ${listed(report.refused)}. ` +
        'Move or merge them by hand.',
    )
  }
  if (report.failed.length > 0) {
    lines.push(`Could not update ${report.failed.length === 1 ? 'one note' : `${report.failed.length} notes`}: ${report.failed.join('; ')}`)
  }
  return lines.length > 0 ? lines.join('\n') : null
}

function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
