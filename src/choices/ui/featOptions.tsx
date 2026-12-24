// How every feat list in the builder, the level-up panel and the sheet marks a
// feat (MYDND-402): held already, or with a prerequisite the character does not
// meet. The rules are `model/choices/prerequisites.ts`.

import type { FeatRow } from '../../compendium'
import type { CatalogRow } from '../../platform'
import { unmetText, type FeatOffer } from '../model/choices'
import type { Option } from './fields'
import { Message } from './Messages'

/** A row of a feat list: a note's, or a saved pick whose note is gone (`withCurrent`). */
type Listed = CatalogRow & Partial<Pick<FeatRow, 'prerequisite'>>

/**
 * One feat as an option. **Only a feat already held is refused**: an unmet
 * prerequisite is said and can still be picked, because a table may waive it.
 */
export function featOption(feat: Listed, offer: FeatOffer, current: string, group?: string): Option {
  const taken = feat.id !== current && offer.taken.has(feat.id)
  const unmet = !taken && offer.unmet({ prerequisite: feat.prerequisite ?? null }) !== null
  return {
    value: feat.id,
    label: taken ? `${feat.name} (taken)` : unmet ? `${feat.name} (prerequisite not met)` : feat.name,
    disabled: taken,
    ...(group ? { group } : {}),
  }
}

/** Why the picked feat's prerequisite is not met, under its select. */
export function UnmetPrerequisite({ feat, offer }: { feat: FeatRow | null | undefined; offer: FeatOffer }) {
  const unmet = feat ? offer.unmet(feat) : null
  return feat && unmet ? <Message kind="warning">{unmetText(feat.name, unmet)}.</Message> : null
}
