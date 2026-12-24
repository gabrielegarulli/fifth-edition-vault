// A volley's strikes on a character, from the Atlas map, in one write (MYDND-412).

import {
  characterDefences,
  damageReductions,
  featNamesOf,
  projectVitals,
  rollEffects,
  strikeVitals,
  type DealtPart,
  type ProjectedVitals,
  type Strike,
} from '../../characterModel'
import { resolveFeatEffects, type FeatCatalog } from '../../compendium'
import type { VitalsStore } from '../store/vitals'

/** What the strikes did: each part after the character's defences, in order, and its hit points now. */
export interface StruckCharacter {
  parts: DealtPart[]
  current: number
  max: number
}

/**
 * Deals one target's strikes to a character note: the `SyncVitalsDamage` the
 * sheet page hands the Atlas bridges, beside the conditions' sync.
 *
 * Its defences are the ones its Defences tab shows (`characterDefences`). The
 * feats' come from the catalog, which the state layer does not hold, so they
 * are looked up first from the note as it is; everything else is read inside
 * the one write, from the note as it is then. **That sheet has what is worn on
 * it** (MYDND-449): a ring's resistance, Heavy armor (MYDND-438) and the hit
 * points an Amulet of Health gives. Each strike is one `takeDamage` with its
 * critical, so three beams on a character at 0 are three death-save failures
 * (MYDND-396) and one write (ADR 0003).
 *
 * Answers null, having written, where the character has no maximum: there is
 * no current to hand the token, which then takes the damage on its own.
 */
export async function strikeCharacter(
  store: VitalsStore,
  feats: FeatCatalog,
  characterPath: string,
  strikes: readonly Strike[],
): Promise<StruckCharacter | null> {
  const [before, bare] = await Promise.all([store.read(characterPath), store.readSheet(characterPath)])
  const names = featNamesOf(before.feats, bare?.feats)
  const fromCatalog = names.length === 0 ? [] : (await resolveFeatEffects(feats, names)).effects

  let parts: DealtPart[] = []
  let hp: ProjectedVitals['hp'] | null = null
  await store.mutate(characterPath, (vitals, sheet) => {
    const struck = strikeVitals(
      vitals,
      sheet?.hp?.max ?? null,
      strikes,
      characterDefences(sheet, vitals, fromCatalog),
      damageReductions(sheet, rollEffects(sheet, vitals, fromCatalog), vitals.activeEffects),
    )
    parts = struck.parts
    hp = projectVitals(sheet, struck.vitals).hp
    return struck.vitals
  })
  const after = hp as ProjectedVitals['hp'] | null
  return after && after.max !== null ? { parts, current: after.current, max: after.max } : null
}
