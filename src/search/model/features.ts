// What is inside a class, a subclass and a species, as things the search finds
// (MYDND-423): Sneak Attack, Wild Shape, Stonecunning. They are in the notes'
// fences, not their frontmatter, so `ui/useFeatures.ts` reads the notes.

import { num, str } from '../../platform'
import type { CompendiumRows } from './entries'
import { compendiumEntries } from './entries'
import { entryKey, type SearchEntry, type SearchKind } from './search'

/** The catalogs whose notes hold features. */
export const FEATURE_CATALOGS = ['classes', 'subclasses', 'species'] as const

/** The kinds this file makes. */
export const FEATURE_KINDS: ReadonlySet<SearchKind> = new Set<SearchKind>(['classFeature', 'trait'])

/** A note with features: its own entry, whose page and note its features open, and the name they show it by. */
export interface FeatureOwner {
  entry: SearchEntry
  /** "Fighter", "Champion · Fighter". */
  line: string
}

/** Every class, subclass and species, in that order. */
export function featureOwners(rows: Pick<CompendiumRows, (typeof FEATURE_CATALOGS)[number]>): FeatureOwner[] {
  const classOf = new Map(rows.subclasses.map(s => [s.id, s.className]))
  const entries = compendiumEntries({
    spells: [],
    monsters: [],
    magicItems: [],
    items: [],
    feats: [],
    backgrounds: [],
    conditions: [],
    diseases: [],
    optionalFeatures: [],
    languages: [],
    variantRules: [],
    classes: rows.classes,
    subclasses: rows.subclasses,
    species: rows.species,
  })
  return entries.map(entry => {
    const parent = entry.kind === 'subclass' ? classOf.get(entry.catalog?.id ?? '') : null
    return { entry, line: [entry.name, parent].filter(Boolean).join(' · ') }
  })
}

interface Feature {
  name: string
  level: number | null
  text: string | null
}

/**
 * A fence's named features, whichever kind of note it ends: a class's and a
 * subclass's `features`, a species' `traits`. `unknown`, because the fence is a
 * person's YAML and may hold anything.
 */
function featuresIn(fence: unknown): Feature[] {
  if (!fence || typeof fence !== 'object') return []
  const lists: unknown[] = ['features' in fence ? fence.features : null, 'traits' in fence ? fence.traits : null]
  const out: Feature[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    const items: readonly unknown[] = list
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const name = 'name' in item ? str(item.name) : null
      if (!name) continue
      out.push({
        name,
        level: 'level' in item ? num(item.level) : null,
        text: ('description' in item ? str(item.description) : null) ?? ('text' in item ? str(item.text) : null),
      })
    }
  }
  return out
}

/** "You gain a subclass" and "you gain a feature from it": a line of the class table, not a feature. */
const PLACEHOLDER = /(^| )subclass( feature)?$/i

/** What every species note states as a trait, and its own line already says. */
const SPECIES_FACTS: ReadonlySet<string> = new Set(['size', 'creature type', 'speed', 'age', 'alignment', 'languages'])

const sameName = (name: string): string => name.trim().toLowerCase()

/** "Level 5", "Levels 2 and 17", "Levels 4, 8 and 12"; empty for a trait. */
export function levelsLine(levels: readonly number[]): string {
  const sorted = [...new Set(levels)].sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  if (sorted.length === 1) return `Level ${sorted[0]}`
  return `Levels ${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1]}`
}

/**
 * One owner's features, a row per name: Action Surge is in the Fighter's fence
 * at 2 and at 17, and is one row that says so. Each opens where its owner
 * does.
 */
export function featureEntries({ entry: owner, line }: FeatureOwner, fence: unknown): SearchEntry[] {
  const { catalog } = owner
  if (!catalog) return []
  const kind: SearchKind = owner.kind === 'species' ? 'trait' : 'classFeature'
  const byName = new Map<string, { name: string; levels: number[] }>()
  for (const { name, level } of featuresIn(fence)) {
    const id = sameName(name)
    if (owner.kind === 'class' && PLACEHOLDER.test(id)) continue
    if (owner.kind === 'species' && SPECIES_FACTS.has(id)) continue
    const found = byName.get(id) ?? { name, levels: [] }
    if (level !== null) found.levels.push(level)
    byName.set(id, found)
  }
  return [...byName].map(([id, { name, levels }]) => ({
    key: entryKey(kind, `${owner.key}:${id}`),
    kind,
    name,
    sub: [line, levelsLine(levels)].filter(Boolean).join(' · '),
    terms: '',
    route: owner.route,
    notePath: owner.notePath,
    catalog: { ...catalog, part: name },
  }))
}

/**
 * A feature's text out of its owner's fence, or null for none. A name there
 * more than once gives every text it has, each under its level, unless they all
 * say the same.
 */
export function featureText(fence: unknown, name: string): string | null {
  const parts = featuresIn(fence).filter(f => f.text !== null && sameName(f.name) === sameName(name))
  if (new Set(parts.map(p => p.text)).size <= 1) return parts[0]?.text ?? null
  parts.sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
  return parts.map(p => (p.level === null ? p.text : `**Level ${p.level}**\n\n${p.text}`)).join('\n\n')
}
