// What applies a condition (MYDND-334): the rules notes that link it, read
// from the notes' own `[[links]]`, sorted into those that apply it, those that
// protect against it or end it, and those that only mention it.

import { SEARCH_KINDS, type LinkedGroups, type SearchEntry, type SearchKind } from './search'

/**
 * The kinds whose notes are read for links. Not the conditions, diseases and
 * languages themselves: a condition that names another (Unconscious names
 * Incapacitated) does not apply it.
 */
export const LINKING_KINDS: ReadonlySet<SearchKind> = new Set<SearchKind>([
  'spell',
  'monster',
  'magicItem',
  'item',
  'feat',
  'class',
  'subclass',
  'species',
  'background',
  'optionalFeature',
])

/** The kinds whose preview lists what applies them. */
export const APPLIED_KINDS: ReadonlySet<SearchKind> = new Set<SearchKind>(['condition', 'disease'])

export interface AppliedBy {
  /** Notes with a sentence that gives the condition. */
  applies: SearchEntry[]
  /** Notes that never give it, and protect against it, cure it or end it. */
  counters: SearchEntry[]
  /** Notes that only name it: "a creature that has the Charmed condition". */
  mentions: SearchEntry[]
}

export const NOTHING_APPLIES: AppliedBy = { applies: [], counters: [], mentions: [] }

/** A condition's links as the search lists them: applies, then counters, then mentions. */
export function appliedGroups(by: AppliedBy): LinkedGroups {
  return [
    { use: 'applies', entries: by.applies },
    { use: 'counters', entries: by.counters },
    { use: 'mentions', entries: by.mentions },
  ]
}

/** What one sentence does with the condition it links. */
export type LinkUse = 'applies' | 'counters' | 'mentions'

// `[[target]]`, `[[folder/target|shown]]`, `[[target#heading]]`; not an embed's
// `![[…]]`, which is a picture.
const LINK = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g

// A line ends at a line break, including the `\n` a fence's YAML string keeps
// as two characters; a sentence at . ! or ? inside a line.
const LINE = /\r?\n|\\n/
const SENTENCE = /(?<=[.!?])\s+/
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/

/**
 * A sentence that keeps the condition off, or takes it away: immunity, "can't
 * be Charmed", advantage against it, ending, curing or removing it, "no
 * longer" or "isn't" it.
 */
const COUNTERS =
  /\bimmun|\b(?:can't|cannot|can not) (?:be|gain|become|have)\b|\badvantage on (?:any |the )?(?:new )?saving throws? (?:against|to avoid)|\bend(?:s|ing)?\b[^.]*\bcondition|\bconditions? ends?\b|\bend (?:one|the|a|that|this) (?:\w+ )?(?:condition|effect)|\bsuppress|\bremov|\bcur(?:e|es|ing)\b|\bprotect|\bno longer\b|\b(?:isn't|aren't|is not|are not)\b[^…]*…|\bdoesn't have the\b/i

/**
 * A sentence that names a creature by the condition it already has, and gives
 * it to no one: "a creature that is possessed by or has the Charmed condition".
 */
const MENTIONS = /\b(?:that|who|which) (?:is|are|has|have)\b/i

/**
 * A gate on the note's own effect: "a creature immune to being charmed is
 * unaffected by this spell". It names the condition and neither gives it nor
 * protects anyone from it.
 */
const GATE = /\bunaffected\b|\bimmun(?:e|ity) to this\b/i

// "(ignoring any Immunity to that condition)" says nothing about protecting.
const ASIDE = /\([^)]*\)/g

/** What the words around a link (`noteLinks`' `context`) do with it. */
export function linkUse(context: string): LinkUse {
  const read = context.replace(ASIDE, ' ')
  if (GATE.test(read)) return 'mentions'
  if (COUNTERS.test(read)) return 'counters'
  if (MENTIONS.test(read)) return 'mentions'
  return 'applies'
}

/** Which note a link means: its last path segment, case folded. */
export function linkTarget(raw: string): string {
  const last = raw.trim().split('/').pop() ?? ''
  return last.replace(/\.md$/i, '').trim().toLowerCase()
}

function stripFrontmatter(body: string): string {
  return body.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
}

// What may sit between two links of one run: "[[Charmed]], or [[Frightened]]".
const RUN_GAP = /^[\s,]*(?:(?:and\/or|or|and)\b)?[\s,]*$/i

/**
 * Every link in a note's text, each with its **context**: the words of its
 * sentence around it, so a reader can tell "has the Charmed condition" from
 * "Immunity to the Charmed condition".
 *
 * - **Links in a run share their words.** "is no longer possessed, Charmed, or
 *   Frightened" counters both; and the words stop at the next run, so "no
 *   longer Poisoned, but it is Charmed" counters Poisoned and gives Charmed.
 * - **A list item is read after its list's lead-in**, the last clause of the
 *   line above the list: Greater Restoration's "remove one of the following
 *   effects:" is what makes "- The Charmed condition" a cure.
 * - The frontmatter is skipped: it names things, it does not say what happens.
 */
export function noteLinks(body: string): { target: string; context: string }[] {
  const out: { target: string; context: string }[] = []
  let leadIn = ''
  for (const line of stripFrontmatter(body).split(LINE)) {
    const item = LIST_ITEM.test(line)
    const sentences = line.split(SENTENCE)
    for (const sentence of sentences) {
      const runs: { start: number; end: number; targets: string[] }[] = []
      for (const match of sentence.matchAll(LINK)) {
        const start = match.index
        const end = start + match[0].length
        const target = linkTarget(match[1] ?? '')
        const last = runs[runs.length - 1]
        if (last && RUN_GAP.test(sentence.slice(last.end, start))) {
          last.end = end
          last.targets.push(target)
        } else runs.push({ start, end, targets: [target] })
      }
      runs.forEach((run, i) => {
        const before = sentence.slice(runs[i - 1]?.end ?? 0, run.start)
        const after = sentence.slice(run.end, runs[i + 1]?.start ?? sentence.length)
        const context = `${item && leadIn ? `${leadIn} ` : ''}${before} … ${after}`
        for (const target of run.targets) out.push({ target, context })
      })
    }
    // The lead-in's last clause only: Pestilence's "the target is no longer
    // Poisoned, but it is subjected to the chosen contagion:" introduces a
    // list of what it gives.
    if (!item && line.trim()) leadIn = (sentences[sentences.length - 1] ?? '').split(/[,;]\s/).pop()?.trim() ?? ''
  }
  return out
}

const KIND_ORDER = new Map(SEARCH_KINDS.map((k, i) => [k, i]))

function byKindThenName(a: SearchEntry, b: SearchEntry): number {
  return (KIND_ORDER.get(a.kind) ?? 0) - (KIND_ORDER.get(b.kind) ?? 0) || a.name.localeCompare(b.name)
}

const RANK: Record<LinkUse, number> = { mentions: 0, counters: 1, applies: 2 }

/**
 * For each of `names` (the conditions and diseases, by name), the notes that
 * link it, each listed once, under the strongest thing any of its sentences
 * does: a note that gives Frightened and later ends it applies it; one that
 * only cures it counters it; one that only names it mentions it.
 */
export function indexAppliedBy(
  notes: readonly { entry: SearchEntry; body: string }[],
  names: Iterable<string>,
): Map<string, AppliedBy> {
  const wanted = new Set([...names].map(n => n.trim().toLowerCase()))
  const found = new Map<string, Map<string, { entry: SearchEntry; use: LinkUse }>>()
  for (const { entry, body } of notes) {
    for (const { target, context } of noteLinks(body)) {
      if (!wanted.has(target)) continue
      let byNote = found.get(target)
      if (!byNote) found.set(target, (byNote = new Map<string, { entry: SearchEntry; use: LinkUse }>()))
      const use = linkUse(context)
      const seen = byNote.get(entry.key)
      if (!seen) byNote.set(entry.key, { entry, use })
      else if (RANK[use] > RANK[seen.use]) seen.use = use
    }
  }
  const index = new Map<string, AppliedBy>()
  for (const [name, byNote] of found) {
    const all = [...byNote.values()]
    const pick = (use: LinkUse) => all.filter(n => n.use === use).map(n => n.entry).sort(byKindThenName)
    index.set(name, { applies: pick('applies'), counters: pick('counters'), mentions: pick('mentions') })
  }
  return index
}

/** `entries` grouped by kind, in the search's kind order. */
export function groupByKind(entries: readonly SearchEntry[]): { kind: SearchKind; entries: SearchEntry[] }[] {
  const groups = new Map<SearchKind, SearchEntry[]>()
  for (const e of entries) {
    const list = groups.get(e.kind)
    if (list) list.push(e)
    else groups.set(e.kind, [e])
  }
  return [...groups].sort(([a], [b]) => (KIND_ORDER.get(a) ?? 0) - (KIND_ORDER.get(b) ?? 0)).map(([kind, list]) => ({ kind, entries: list }))
}
