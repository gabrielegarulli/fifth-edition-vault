// A campaign's rename (MYDND-384): what its old name keyed moves to the new
// one, and every note that names it in `campaign:` is rewritten.

import { LOG_FOLDER, parseNote, serialiseNote, type StateVault, str } from '../../platform'
import { type CampaignDependant, type CampaignRename, emptyReport, type RenameReport } from '../model/rename'

/** The log's days, `log/<campaign>/`: the dependant this domain owns. */
export const LOG_DEPENDANT: CampaignDependant = {
  label: 'the log',
  path: campaignId => `${LOG_FOLDER}/${campaignId}`,
}

/**
 * Move what a renamed campaign's old name keyed to the new one.
 *
 * A note's name is its identity (ADR 0003, Decision 4), so `log/<campaign>/`,
 * `encounters/<campaign>.md` and its presets are the campaign's only by name.
 * Renamed and left alone, they were orphaned: the log empty, the running fight
 * gone, the saved encounters with it, and all of it still on disk under a name
 * no campaign has.
 *
 * For each dependant, in order: nothing under the old name, nothing to do;
 * something under the new name already, **refused**, left as it is and said;
 * otherwise one `move`. Then every note moved, and every session note, whose
 * `campaign:` is the old name gets the new one, one write each. A note whose
 * frontmatter cannot be read is refused by `parseNote` and named, and the rest
 * go on: a rename is already done by the time this runs, so stopping halfway
 * would strand more, not less.
 *
 * Never throws: what it could not do is in the report.
 */
export async function renameCampaign(
  vault: StateVault,
  rename: CampaignRename,
  dependants: readonly CampaignDependant[],
  sessionsFolder: string,
): Promise<RenameReport> {
  const report = emptyReport()
  const rewrite: string[] = []

  for (const dependant of dependants) {
    const from = dependant.path(rename.from)
    const to = dependant.path(rename.to)
    const notes = await notesAt(vault, from)
    if (notes.length === 0) continue
    if ((await notesAt(vault, to)).length > 0) {
      report.refused.push(`${dependant.label} (${to} already exists)`)
      continue
    }
    try {
      await vault.move(from, to)
    } catch (error) {
      report.failed.push(`${from}: ${messageOf(error)}`)
      continue
    }
    report.moved.push(dependant.label)
    rewrite.push(...notes.map(path => to + path.slice(from.length)))
  }

  for (const note of vault.notesIn(sessionsFolder)) {
    if (str(note.frontmatter.campaign) === rename.from) rewrite.push(note.path)
  }

  for (const path of rewrite) {
    try {
      await vault.write(path, markdown => renamedIn(markdown, rename))
    } catch (error) {
      report.failed.push(`${path}: ${messageOf(error)}`)
    }
  }

  return report
}

/**
 * The note with `campaign:` changed to the new name, or as it was when it
 * names another campaign or none. Through `parseNote`, which throws on
 * frontmatter it cannot read rather than write `{}` back (rule 2).
 */
function renamedIn(markdown: string, rename: CampaignRename): string {
  const doc = parseNote(markdown)
  if (str(doc.frontmatter.campaign) !== rename.from) return markdown
  return serialiseNote({ ...doc, frontmatter: { ...doc.frontmatter, campaign: rename.to } })
}

/** The notes a dependant's path holds: the note, or every note under the folder. */
async function notesAt(vault: StateVault, path: string): Promise<string[]> {
  if (/\.md$/i.test(path)) return (await vault.read(path)) === null ? [] : [path]
  return vault.notesUnder(path).map(note => note.path)
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
