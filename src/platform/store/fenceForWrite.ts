// Reading a ` ```vault-* ` fence for a write: ADR 0003's rule 2 for fences
// (MYDND-369). The readers' parsers degrade; these refuse.

import { extractFence } from '../model/fence'
import { fromYaml } from './note'

/**
 * A fence a write was about to replace, and could not read.
 *
 * **A reader degrades; a writer refuses** (ADR 0003). Every fence's reader
 * treats a block it cannot read as empty, on purpose: a hand-broken block must
 * not take out the sheet, the tracker or the log. A writer that did the same
 * would write that empty value back, and the GM's bag, fight or day would be
 * gone with no undo, because nothing in the vault is in a repository. So the
 * write throws this instead, and its message is a sentence the UI shows as is.
 */
export class FenceUnreadableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'FenceUnreadableError'
  }
}

const describe = (value: unknown): string =>
  value === null ? 'empty' : Array.isArray(value) ? 'a list' : typeof value === 'object' ? 'a mapping' : `the ${typeof value} ${JSON.stringify(value)}`

const blockIn = (lang: string, where: string): string => `The \`${lang}\` block in ${where}`

/**
 * The fence's YAML, parsed, for a write that will replace it.
 *
 * - **Absent, blank or `null`**: `null`. There is nothing to lose, so the write
 *   goes ahead and creates it.
 * - **YAML that does not parse**: throws.
 *
 * `where` names the note in the message: its path, or "this note".
 */
export function readFenceForWrite(markdown: string, lang: string, where = 'this note'): unknown {
  const text = extractFence(markdown, lang)
  if (text === null || text.trim() === '') return null
  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message.split('\n')[0] : String(cause)
    throw new FenceUnreadableError(`${blockIn(lang, where)} is not valid YAML (${reason}), so it cannot be written to safely. Fix it in Obsidian first.`, { cause })
  }
  return parsed ?? null
}

/** `value` as a mapping, or a refusal naming `what`. `null`/`undefined` pass as absent. */
export function mappingForWrite(
  value: unknown,
  lang: string,
  what: string,
  where = 'this note',
): Record<string, unknown> | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new FenceUnreadableError(
      `${blockIn(lang, where)} has ${describe(value)} where ${what} should be a set of keys, so it cannot be written to safely. Fix it in Obsidian first.`,
    )
  }
  return value as Record<string, unknown>
}

/**
 * `value` as a list whose every entry is a mapping, or a refusal.
 *
 * `null`/`undefined` pass as absent. An entry that is not a mapping (a bare `-`
 * is `null`) is refused rather than skipped, because skipping it is what writes
 * the rest of the list back without it.
 */
export function mappingListForWrite(
  value: unknown,
  lang: string,
  what: string,
  where = 'this note',
): Record<string, unknown>[] | null {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value)) {
    throw new FenceUnreadableError(
      `${blockIn(lang, where)} has ${describe(value)} where ${what} should be a list, so it cannot be written to safely. Fix it in Obsidian first.`,
    )
  }
  const bad = value.findIndex(entry => entry === null || typeof entry !== 'object' || Array.isArray(entry))
  if (bad !== -1) {
    throw new FenceUnreadableError(
      `${blockIn(lang, where)} has ${describe(value[bad])} as entry ${bad + 1} of ${what}, so it cannot be written to safely. Fix it in Obsidian first.`,
    )
  }
  return value as Record<string, unknown>[]
}
