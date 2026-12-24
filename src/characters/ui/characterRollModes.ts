// A character's roll modes read from its note, for a roll made away from its
// sheet: the encounter's initiative and "Roll party initiative" (MYDND-404).

import { useCallback } from 'react'

import { featNamesOf, rollEffects, type Sheet } from '../../characterModel'
import { resolveFeatEffects, type FeatCatalog } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { rollModes, type RollModeInfo, type RollTarget } from '../../dice'
import type { VitalsStore } from '../store/vitals'
import { useCharacters } from './context'

export type RollModesOf = (path: string, sheet: Sheet | null) => Promise<(target: RollTarget) => RollModeInfo>

/**
 * The resolver the sheet page builds for its chips, from the same effects and
 * the same vitals, read now rather than from a render: a condition set a moment
 * ago on another page counts.
 */
export async function characterRollModes(
  store: VitalsStore,
  feats: FeatCatalog,
  path: string,
  sheet: Sheet | null,
): Promise<(target: RollTarget) => RollModeInfo> {
  const vitals = await store.read(path)
  const names = featNamesOf(vitals.feats, sheet?.feats)
  const fromCatalog = names.length === 0 ? [] : (await resolveFeatEffects(feats, names)).effects
  return rollModes(rollEffects(sheet, vitals, fromCatalog), vitals.activeEffects, vitals.conditions, vitals.exhaustion)
}

export function useCharacterRollModes(): RollModesOf {
  const { vitals } = useCharacters()
  const { feats } = useCompendium()
  return useCallback((path, sheet) => characterRollModes(vitals, feats, path, sheet), [vitals, feats])
}
