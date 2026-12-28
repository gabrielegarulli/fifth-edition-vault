// A monster's legendary actions and resistances, read off its stat block.

import type { StatblockFence } from '../../compendium'
import type { LegendaryPools } from '../store/encounter'

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }
const toCount = (text: string): number => WORDS[text.toLowerCase()] ?? Number(text)

/**
 * `Legendary Action Uses: 3 (4 in Lair)`, or the older `can take 3 legendary
 * actions`. Null where the block does not say.
 */
export function legendaryActionUses(fence: StatblockFence | null): { uses: number; lair: number } | null {
  const text = typeof fence?.legendary_description === 'string' ? fence.legendary_description : ''
  const uses = /Legendary Action Uses:\s*(\d+)/i.exec(text) ?? /take (\d+|one|two|three|four|five) legendary/i.exec(text)
  if (!uses) return null
  const lair = /\((?:or )?(\d+) in (?:its |their )?lair\)/i.exec(text)
  return { uses: toCount(uses[1]), lair: lair ? Number(lair[1]) : toCount(uses[1]) }
}

/** Both pools, full, or null for a monster with neither. */
export function legendaryOf(fence: StatblockFence | null): LegendaryPools | null {
  const has = Array.isArray(fence?.legendary_actions) && fence.legendary_actions.length > 0
  // 3 is what nearly every one of them has, and what the Party check assumes.
  const actions = has ? (legendaryActionUses(fence) ?? { uses: 3, lair: 3 }) : { uses: 0, lair: 0 }
  let resistances = 0
  let lairResistances = 0
  for (const trait of Array.isArray(fence?.traits) ? fence.traits : []) {
    // `Legendary Resistance (3/Day, or 4/Day in Lair)`
    const m = /^Legendary Resistances? \((\d+)\/Day(?:,? or (\d+)\/Day in (?:its )?Lair)?/i.exec(String(trait?.name ?? ''))
    if (!m) continue
    resistances = Number(m[1])
    lairResistances = m[2] ? Number(m[2]) : resistances
  }
  if (actions.uses === 0 && resistances === 0) return null
  return { actions: actions.uses, lairActions: actions.lair, resistances, lairResistances, lair: false, actionsUsed: 0, actionsBefore: 0, resistancesUsed: 0 }
}

/** What is left of each pool, and how large it is where the monster is now. */
export function legendaryLeft(l: LegendaryPools): { actions: { left: number; max: number }; resistances: { left: number; max: number } } {
  const pool = (max: number, used: number) => ({ left: Math.max(0, max - used), max })
  return {
    actions: pool(l.lair ? l.lairActions : l.actions, l.actionsUsed),
    resistances: pool(l.lair ? l.lairResistances : l.resistances, l.resistancesUsed),
  }
}

export const lairMatters = (l: LegendaryPools): boolean => l.lairActions !== l.actions || l.lairResistances !== l.resistances

/** Spend one of a pool (`+1`), or take one back (`-1`), never past either end. */
export function spendLegendary(l: LegendaryPools, pool: 'actions' | 'resistances', by: 1 | -1): LegendaryPools {
  const { max } = legendaryLeft(l)[pool]
  const key = pool === 'actions' ? 'actionsUsed' : 'resistancesUsed'
  return { ...l, [key]: Math.max(0, Math.min(max, l[key] + by)) }
}
