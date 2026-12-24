// A monster's art inside its `statblock` fence (MYDND-442): whether the block
// names any, and the one line that gives it some. Pure text in and out; the
// writes are `catalogs/store/monsterArt.ts`'s and the seeder's.

import { extractFence, fromYaml, setFenceText } from '../../platform'

/**
 * Why the block and not only the frontmatter: **Atlas VTT reads a
 * `statblock: inline` note's creature from the fence alone** when Fantasy
 * Statblocks is not installed (`resolveInlineFence`, 0.21.1 to 0.24.0), so a
 * note whose `image:` is only in its properties is answered "Add an image to
 * this statblock to create a token." The exporter has always written both
 * (`withMonsterImage`), and this writes the same line in the same place.
 */

const LANG = 'statblock'

/** The keys Atlas takes a token's art from, in its order (`STATBLOCK_IMAGE_KEYS`). */
const IMAGE_KEYS = ['image', 'token', 'token-image'] as const

/** A key that names art: a string with text, or YAML's reading of a bare `[[link]]`, a nested list. */
const namesArt = (value: unknown): boolean => (typeof value === 'string' ? value.trim() !== '' : Array.isArray(value) && value.length > 0)

/** The block's keys; `null` when there is no block, or it is empty or cannot be read. */
function blockOf(text: string): Record<string, unknown> | null {
  try {
    const value = fromYaml(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * What a note's `statblock` block says of its art: `named`, `missing`, or
 * `none` when the note has no block of its own (its properties are the stat
 * block then). `unreadable` is a block that is not a set of keys.
 */
export function statblockArt(markdown: string): 'named' | 'missing' | 'none' | 'unreadable' {
  const text = extractFence(markdown, LANG)
  if (text === null || text.trim() === '') return 'none'
  const block = blockOf(text)
  if (!block) return 'unreadable'
  return IMAGE_KEYS.some(key => namesArt(block[key])) ? 'named' : 'missing'
}

/**
 * A vault path as the block says it: `[[bestiary/images/aboleth.webp]]`, which
 * Atlas and Fantasy Statblocks both resolve. A link or a web address stays as
 * it is, and so does a path a link cannot hold.
 */
export function statblockImage(image: string): string {
  const path = image.trim()
  return path.startsWith('[[') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path) || /[|#^[\]]/.test(path) ? path : `[[${path}]]`
}

/** The index past a top-level key's own lines: the key, then whatever is indented or a list item under it. */
function endOfKey(lines: readonly string[], at: number): number {
  let end = at + 1
  while (end < lines.length && /^(?:\s|-\s|-$)/.test(lines[end])) end += 1
  return end
}

/** The block without its `image`, for telling whether an edit touched anything else. */
const besidesImage = (block: Record<string, unknown>): string => JSON.stringify(Object.entries(block).filter(([key]) => key !== 'image'))

/**
 * The text (a whole note, or its body) with `image` named in its `statblock`
 * block, on the line after `cr:`, where the exporter puts it.
 *
 * - Without `replace`, a block that names art already is left as it is.
 * - No block, or an empty one: nothing to write into, so the text as it is.
 * - **One line changes, never the block's own YAML**, which the GM or the
 *   exporter laid out. The result is read back, and `null` is the answer when
 *   the block cannot be read or any other key would come out different: the
 *   caller refuses rather than write it.
 */
export function withStatblockImage(markdown: string, image: string, { replace }: { replace: boolean }): string | null {
  const state = statblockArt(markdown)
  if (state === 'unreadable') return null
  if (state === 'none' || (state === 'named' && !replace)) return markdown

  const text = extractFence(markdown, LANG) ?? ''
  const before = blockOf(text)
  const value = statblockImage(image)
  if (before?.image === value) return markdown

  const lines = text.split('\n')
  const old = lines.findIndex(line => /^image\s*:/.test(line))
  if (old !== -1) lines.splice(old, endOfKey(lines, old) - old)
  const cr = lines.findIndex(line => /^cr\s*:/.test(line))
  lines.splice(cr === -1 ? lines.length : endOfKey(lines, cr), 0, `image: ${JSON.stringify(value)}`)

  const next = lines.join('\n')
  const after = blockOf(next)
  if (!before || after?.image !== value || besidesImage(before) !== besidesImage(after)) return null
  const written = setFenceText(markdown, LANG, next)
  // `setFenceText` writes a three-backtick block; one that needed more is refused.
  return extractFence(written, LANG) === next ? written : null
}
