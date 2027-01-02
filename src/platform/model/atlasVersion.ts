/**
 * The version of the Atlas VTT that is running, from its manifest, or null with
 * none: not installed, turned off, or the web build. For what no call in its API
 * tells, such as how long a note it can read (MYDND-538).
 *
 * `app` is Obsidian's `App`, as `unknown` so that a test in plain Node can load
 * this; `atlasApi` (`platform/host`) finds the API itself. Ask each time, since
 * Atlas updates while we run.
 */
export function atlasVersion(app: unknown): string | null {
  const { plugins } = app as { plugins?: { plugins?: Record<string, { manifest?: { version?: unknown } } | undefined> } }
  const version = plugins?.plugins?.['atlas-vtt']?.manifest?.version
  return typeof version === 'string' ? version : null
}

/** The parts of a version, or null for anything that is not one. */
function partsOf(version: unknown): { numbers: number[]; beta: boolean } | null {
  const match = typeof version === 'string' ? /^(\d+)\.(\d+)\.(\d+)(-)?/.exec(version.trim()) : null
  return match ? { numbers: match.slice(1, 4).map(Number), beta: match[4] !== undefined } : null
}

/**
 * Whether this Atlas VTT version is `minimum` or a later one (MYDND-538).
 *
 * A beta comes before the release it is named after, so `0.25.0-beta.0` is not
 * yet 0.25.0. To take the betas too, name one: `0.22.0-beta.0` as the minimum
 * lets in every 0.22.0. Anything unreadable is no.
 */
export function atlasIsAtLeast(version: unknown, minimum: string): boolean {
  const running = partsOf(version)
  const wanted = partsOf(minimum)
  if (!running || !wanted) return false
  const at = running.numbers.findIndex((n, i) => n !== wanted.numbers[i])
  if (at >= 0) return running.numbers[at] > wanted.numbers[at]
  return wanted.beta || !running.beta
}
