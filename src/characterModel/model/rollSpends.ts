// The rerolls a character pays for: Heroic Inspiration and Indomitable, as the
// dice interventions the roller offers (MYDND-405).

import type { ResolvedEffect } from '../../compendium'
import type { OfferCost } from '../../dice'
import type { Sheet } from './sheet/sheet'
import { classesOfSheet } from './spells/slots'
import { setInspiration, spendUse, type Vitals } from './vitals'

/** The key `@vault/derive`'s pool for it has. */
const INDOMITABLE = 'indomitable'

/**
 * What this character could spend on a roll right now.
 *
 * **Built from the state, not authored on a note.** Whether each is on offer is
 * a fact in `vault-vitals` (held, uses left), and the bonus is a class level off
 * the sheet, so both work on a sheet projected before MYDND-405. They come after
 * every authored effect: Halfling Luck is free, and is offered first.
 */
export function spendableRerolls(sheet: Sheet | null | undefined, vitals: Vitals): ResolvedEffect[] {
  const out: ResolvedEffect[] = []

  const pool = (Array.isArray(sheet?.class_resources) ? sheet.class_resources : []).find(r => r?.key === INDOMITABLE)
  const level = sheet ? (classesOfSheet(sheet).find(c => c.name.toLowerCase() === 'fighter')?.level ?? 0) : 0
  const left = pool ? pool.uses - (vitals.featureUsesUsed[INDOMITABLE] ?? 0) : 0
  if (pool && level > 0 && left > 0) {
    out.push(
      reroll('Indomitable', INDOMITABLE, {
        scope: 'save',
        sides: 20,
        bonus: level,
        // The sheet does not know the DC, so the player says whether it failed.
        prompt: `Failed the save? Reroll it with +${level} (${left} of ${pool.uses} left)`,
        spends: { kind: 'use', key: INDOMITABLE, max: pool.uses } satisfies OfferCost,
      }),
    )
  }

  if (vitals.heroicInspiration) {
    out.push(
      reroll('Heroic Inspiration', 'heroic_inspiration', {
        choose: true,
        prompt: 'Spend it to reroll one die? You must use the new roll.',
        spends: { kind: 'inspiration' } satisfies OfferCost,
      }),
    )
  }
  return out
}

function reroll(source: string, id: string, payload: Record<string, unknown>): ResolvedEffect {
  return {
    type: 'dice_intervention',
    mode: 'reroll',
    ...payload,
    source,
    sourceKind: 'feat',
    sourceFeatureId: id,
    benefitKey: null,
    benefitName: null,
  }
}

/** The write an accepted offer costs. Already spent is left as it is. */
export function payFor(vitals: Vitals, cost: OfferCost): Vitals {
  return cost.kind === 'inspiration' ? setInspiration(vitals, false) : spendUse(vitals, cost.key, cost.max)
}
