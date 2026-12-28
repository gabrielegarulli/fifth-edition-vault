import { useCallback } from 'react'
import { Notice } from 'obsidian'
import { useCompendium } from '../../../compendium/host'
import {
  isScalableCr,
  monsterInitiative,
  scaledMonsterName,
  scaleStatblock,
  statblockAc,
  statblockHp,
  type MonsterRow,
} from '../../../compendium'
import { addToEncounter, type EncounterState } from '../../store/encounter'
import { legendaryOf } from '../../model/legendary'
import type { MonsterEncounter } from '../../../catalogs/host'
import { useEncounter } from './useGm'
import { useInitiativeRoll } from './useInitiativeRoll'
import { useCampaignHost } from '../../../campaign/host'
import { reasonOf, reported } from '../../../platform'

/**
 * Put one monster in the encounter, the way `/gm/encounter` always has — now
 * also from the Bestiary's "Add to an encounter…" and its encounter lens
 * (MYDND-64), which is why it left `GmEncounterPage` for a hook. Two copies of
 * this would drift on exactly the parts that took a ticket each to get right.
 *
 * - **One detail read per monster**, because hit points and AC are written in
 *   the `statblock` fence. Frontmatter carries them too since MYDND-64, but a
 *   note exported before that does not, and the fence is the record either way.
 * - **Initiative is rolled in the scene** (MYDND-16), with the modifier and the
 *   mode `monsterInitiative` reads off the fence: its `"+7 (17)"`, or Dexterity
 *   when it has no such line. A monster used to arrive with none and sit at the
 *   bottom of the order until somebody typed one.
 *
 * `update` is `useEncounter().update`, passed in so a page that already holds
 * the encounter does not open a second read of it.
 */
export function useAddMonster(update: (transform: (s: EncounterState) => EncounterState) => void) {
  const { monsters } = useCompendium()
  const rollInitiative = useInitiativeRoll()

  return useCallback(
    async (
      m: Pick<MonsterRow, 'id' | 'name' | 'path' | 'cr'>,
      scaledCr: number | null = null,
      surprised = false,
    ): Promise<void> => {
      const detail = await monsters.detail(m.id)
      const baseFence = detail?.fence ?? null
      const canScale =
        baseFence !== null && isScalableCr(m.cr) && isScalableCr(scaledCr) && scaledCr !== m.cr
      const fence =
        canScale && isScalableCr(m.cr) && isScalableCr(scaledCr)
          ? scaleStatblock(baseFence, m.cr, scaledCr).fence
          : baseFence
      const displayName = canScale && isScalableCr(scaledCr) ? scaledMonsterName(m.name, scaledCr) : m.name
      const storedCr = canScale && isScalableCr(scaledCr) ? scaledCr : null
      // 0 of 0 is the row's "no HP tracked".
      const hp = statblockHp(fence?.hp) ?? 0
      const { mod, mode } = monsterInitiative(fence)
      const dexMod = mod ?? 0
      const initiative = await rollInitiative({ name: displayName, modifier: dexMod, notePath: m.path, mode, surprised })
      update(s =>
        addToEncounter(s, [
          {
            monsterId: m.id,
            scaledCr: storedCr,
            name: displayName,
            kind: 'monster',
            dexMod,
            // Null when there was no scene to roll in: "leave it for the GM",
            // which a 0 would be indistinguishable from.
            initiative,
            surprised,
            hp,
            maxHp: hp,
            ac: statblockAc(fence?.ac),
            legendary: legendaryOf(fence),
          },
        ]),
      )
    },
    [monsters, rollInitiative, update],
  )
}

/**
 * The bestiary's "Add to an encounter" (MYDND-64), as the slot the catalogs
 * draw it through (`catalogs/ui/context.tsx`, MYDND-200). gm's, because it
 * reads and writes the encounter; `app` hands it to `CatalogsProvider`.
 *
 * `null` with no monster open, or no active campaign — an encounter lives in
 * one — which the detail pane says in so many words.
 */
export function useMonsterEncounter(monster: MonsterRow | null): MonsterEncounter | null {
  const { activeCampaignId } = useCampaignHost()
  const { encounter, busy, update } = useEncounter()
  const addMonster = useAddMonster(t => {
    void update(t)
  })
  if (!monster || !activeCampaignId) return null
  const count = encounter.combatants.filter(c => c.kind === 'monster' && c.monsterId === monster.id).length
  // Caught here, where `Notice` may be imported (MYDND-376): the bestiary's
  // button only resets itself, so a failed read or roll used to vanish.
  const add = (scaledCr?: number | null): Promise<void> =>
    addMonster(monster, scaledCr ?? null).catch((error: unknown) => {
      new Notice(reported('QJXGR6', `Could not add ${monster.name} to the encounter: ${reasonOf(error)}`, error))
    })
  return { add, count, busy }
}
