// Whether a creature can cast Counterspell, and at what save DC (MYDND-409).

import { crToPb } from '../../compendium'
import { extractFence, fromYaml } from '../../platform'

/** `Counterspell`'s range, which is also how near its trigger has to be. */
export const COUNTERSPELL_FEET = 60

export interface Counterspell {
  /** The save its target makes, or null where the note gives nothing to work it out from. */
  dc: number | null
  /** How often, as its statblock writes it (`2/Day`), for the GM to hold to. */
  usage: string | null
}

const LINK = /\[\[Counterspell(?:\|[^\]]+)?\]\]/i
const STATED_DC = /\bspell save DC (\d+)/i
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const
const CASTS_WITH = new RegExp(`\\b(${ABILITIES.join('|')})\\b (?:is|as) (?:its|the|a) spellcasting ability`, 'i')

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

const SECTIONS = ['reactions', 'actions', 'traits', 'bonus_actions'] as const

function entriesOf(statblock: Record<string, unknown>): { name: string; desc: string }[] {
  return SECTIONS.flatMap(section => {
    const raw = statblock[section]
    const list: readonly unknown[] = Array.isArray(raw) ? raw : []
    return list.filter(isRecord).map(entry => ({
      name: typeof entry.name === 'string' ? entry.name : '',
      desc: typeof entry.desc === 'string' ? entry.desc : '',
    }))
  })
}

/** 8 + proficiency + the ability the entry names, for a statblock that states no DC. */
function workedOutDc(statblock: Record<string, unknown>, desc: string): number | null {
  const ability = CASTS_WITH.exec(desc)?.[1].toLowerCase()
  const stats: readonly unknown[] = Array.isArray(statblock.stats) ? statblock.stats : []
  const score = Number(stats[ABILITIES.findIndex(name => name === ability)])
  const cr = Number(statblock.cr)
  return ability !== undefined && Number.isFinite(score) && Number.isFinite(cr) ? 8 + crToPb(cr) + Math.floor((score - 10) / 2) : null
}

/**
 * The Counterspell a monster's statblock gives it, or null for one without.
 *
 * It is found by its link, since the entry's own name is anything from
 * `Counterspell (2/Day)` to `Protective Magic`, and the reactions are read
 * first: a trait may say what happens after the reaction. Its DC is the
 * statblock's one `spell save DC`.
 */
export function counterspellFrom(note: string): Counterspell | null {
  const fence = extractFence(note, 'statblock')
  if (fence === null || !LINK.test(fence)) return null
  let statblock: unknown
  try {
    statblock = fromYaml(fence)
  } catch {
    return null
  }
  if (!isRecord(statblock)) return null
  const entry = entriesOf(statblock).find(e => LINK.test(e.desc))
  if (!entry) return null
  const stated = STATED_DC.exec(fence)
  return {
    dc: stated ? Number(stated[1]) : workedOutDc(statblock, entry.desc),
    usage: /\(([^()]*\d[^()]*)\)\s*$/.exec(entry.name)?.[1] ?? null,
  }
}
