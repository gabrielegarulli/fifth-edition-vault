/**
 * A statblock's languages line, cut at every language a note exists for
 * (MYDND-332), so the bestiary can link "Common, Giant plus telepathy 60 ft."
 * to the Common and Giant notes and leave the rest as text.
 *
 * Whole words only, case ignored, the longest name first: "Deep Speech" before
 * a homebrew "Deep", and "Common" never inside "Common Sign Language" when that
 * has a note of its own.
 */
export interface LanguageSegment {
  text: string
  /** The note's path, for a segment that names one. */
  path: string | null
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const key = (s: string) => s.trim().toLowerCase().replace(/[’`]/g, "'")

export function languageSegments(text: string, notes: ReadonlyArray<{ name: string; path: string }>): LanguageSegment[] {
  const byKey = new Map(notes.map(n => [key(n.name), n.path] as const))
  const names = [...byKey.keys()].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!text || names.length === 0) return text ? [{ text, path: null }] : []
  const alternatives = names.map(n => escape(n).replace(/'/g, "['’]")).join('|')
  const pattern = new RegExp(`(?<![\\p{L}'’])(${alternatives})(?![\\p{L}'’])`, 'giu')
  const out: LanguageSegment[] = []
  let at = 0
  for (const m of text.matchAll(pattern)) {
    const i = m.index ?? 0
    if (i > at) out.push({ text: text.slice(at, i), path: null })
    out.push({ text: m[0], path: byKey.get(key(m[0])) ?? null })
    at = i + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at), path: null })
  return out
}
