/**
 * What Fifth Edition Vault tells Atlas VTT's Update Hub about itself, as pure
 * logic (MYDND-511): the release notes in the shape Atlas shows, and the slice
 * of its API that takes them. When to sign in is `app/obsidian/updateHub.ts`.
 *
 * **The types are ours.** Atlas's own `atlas-api.d.ts` is AGPL-3.0-only and
 * this plugin is MIT, so nothing of it is copied: these name only what is
 * called here, as `dice/obsidian/atlas.ts` does for the dice.
 */
import type { ReleaseNotes } from './changelog'
import { isNewer } from './updates'

export interface AtlasApiVersion {
  major: number
  minor: number
}

/** The API that has the Hub: 0.4, Atlas VTT 0.25.0. An older Atlas has nothing to sign in to. */
export const HUB_API: AtlasApiVersion = { major: 0, minor: 4 }

/** One release, as Atlas takes it. */
export interface HubNote {
  version: string
  /** `YYYY-MM-DD`. */
  date: string
  title: string
  markdown: string
}

export interface HubSignIn {
  id: string
  /** `owner/name` on GitHub, whose default branch Atlas reads. */
  repository: string
  needsApi: AtlasApiVersion
  notes: HubNote[]
}

/** The Hub, where this Atlas has one. */
export interface UpdateHubApi {
  /** Answers how to leave again. */
  signIn(plugin: HubSignIn): () => void
}

/** The Hub of whatever Atlas exposes, or `null` for no Atlas and for one before 0.25. */
export function hubOf(api: unknown): UpdateHubApi | null {
  const hub = api && typeof api === 'object' ? (api as { companions?: Partial<UpdateHubApi> | null }).companions : null
  return typeof hub?.signIn === 'function' ? (hub as UpdateHubApi) : null
}

/** A release's notes as Markdown: `###` headings, bold group lines and bullets. */
export function releaseMarkdown(release: ReleaseNotes): string {
  return release.sections
    .flatMap(s => [
      `### ${s.heading}`,
      ...s.groups.flatMap(g => [...(g.title ? [`**${g.title}**`] : []), g.items.map(item => `- ${item}`).join('\n')]),
    ])
    .join('\n\n')
}

/**
 * The notes Atlas shows for the installed version and those before it, newest
 * first. The next release's, which may be drafted beside the work, stay out.
 */
export function hubNotes(releases: readonly ReleaseNotes[], installed: string): HubNote[] {
  return releases
    .filter(r => !isNewer(r.version, installed))
    .map(r => ({ version: r.version, date: r.date, title: r.title, markdown: releaseMarkdown(r) }))
}
