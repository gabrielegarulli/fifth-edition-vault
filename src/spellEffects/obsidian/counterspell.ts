// Who on the map could answer a character's cast with Counterspell (MYDND-409).

import type { App } from 'obsidian'

import { casterId, targetsFrom } from '../model/beam'
import { COUNTERSPELL_FEET, counterspellFrom, type Counterspell } from '../model/counterspell'
import { onFloor, withinFeet } from '../model/push'
import type { TargetSave } from '../model/targetSave'
import { atlasTab, incapacitatedIn, linkedNote, saveOfToken, scaleOf, sideOfToken, tokenOf } from './scene'

export interface Counterspeller extends Counterspell {
  label: string
}

export interface CounterspellAim {
  /** Those near enough whose notes have it, nearest first. A note that will not read has none. */
  find(): Promise<Counterspeller[]>
  /** What the character brings to the Constitution save. */
  save(): Promise<TargetSave>
}

/**
 * The opponents near enough to counter this character's spell, or null where
 * there are none, so a cast with nobody to answer it waits for nothing.
 *
 * An opponent is a token on another side from the character's, as Atlas has it,
 * on the same floor, within 60 feet and not Incapacitated. Whether it can see
 * the caster, and still has its Reaction, is the GM's to say in the prompt.
 */
export function aimCounterspell(
  app: App,
  character: { name?: string; notePath?: string } | null | undefined,
): CounterspellAim | null {
  const tab = atlasTab(app)
  const state = tab?.store.getState()
  const tokens = state?.objects?.tokens
  if (!tab || !tokens) return null
  const caster = casterId(tokens, character)
  const from = caster ? tokenOf(tab, caster) : null
  if (!caster || !from) return null

  const scale = scaleOf(tab)
  const hex = /hex/i.test(state?.grid?.type ?? '')
  const bottom = state?.levels?.[0]?.id
  const first = typeof bottom === 'string' ? bottom : null
  const mine = tokens[caster]
  const floor = typeof mine.level === 'string' ? mine.level : first
  const side = sideOfToken(app, mine, true)
  const incapacitated = incapacitatedIn(tab)
  const near = targetsFrom(tokens, caster, from, scale).filter(({ id }) => {
    const token = tokens[id]
    return (
      onFloor(token, floor, first) &&
      sideOfToken(app, token) !== side &&
      !incapacitated(token) &&
      withinFeet(mine, token, COUNTERSPELL_FEET, scale, hex)
    )
  })
  if (near.length === 0) return null

  return {
    async find() {
      const found = await Promise.all(
        near.map(async ({ id, label }) => {
          const file = linkedNote(app, tokens[id])
          if (!file || typeof app.vault?.cachedRead !== 'function') return null
          const has = await app.vault.cachedRead(file).then(counterspellFrom, () => null)
          return has && { ...has, label }
        }),
      )
      return found.filter(who => who !== null)
    },
    save: () => saveOfToken(app, tab, caster, 'CON', true),
  }
}
