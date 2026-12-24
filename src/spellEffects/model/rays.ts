// An area spell that rolls a ray for each target: Prismatic Spray (MYDND-418).

import { STANDARD_CONDITIONS } from '../../compendium'
import type { SaveAbility } from './area'
import type { HurtStrikes } from './attack'
import type { ConditionOutcome } from './condition'
import { judgeSave, takenAfterSave, type AreaCastResult, type SaveOutcome, type SaveTarget } from './save'

/**
 * The note's table gives each target its own ray, and a ray either deals the
 * damage in its own type or imposes a condition, never both. The table is read
 * off the note; the rolls, the damage and the conditions are injected, as in
 * `resolveAreaCast`, so all of it runs in plain Node.
 */

/** One row of the table. */
export interface SpellRay {
  /** `Red`. */
  name: string
  /** The type its damage has, lowercase; null where it deals none. */
  type: string | null
  /** What it imposes on a failed save, lowercase. */
  conditions: string[]
  /** "Struck by two rays. Roll twice, rerolling any 8." */
  twice?: true
}

const HEADER = /^\|\s*1d(\d+)\s*\|/im
const ROW = /^\|\s*(\d+)\s*\|\s*\*\*([^*|]+?)\.\*\*\s*([^|\r\n]+?)\s*\|\s*$/gm

function rayFrom(name: string, text: string): SpellRay | null {
  if (/\bstruck\s+by\s+two\s+rays\b/i.test(text)) return { name, type: null, conditions: [], twice: true }
  const type = /\b\d+d\d+\s+([a-z]+)\s+damage\b/i.exec(text)?.[1].toLowerCase() ?? null
  // The failure's own sentence: what a ray does turns later is the GM's.
  const [failure] = text.split(/(?<=[.!?])\s+/)
  const conditions = STANDARD_CONDITIONS.filter(c => new RegExp(`\\bhas\\s+the\\s+(?:\\[\\[)?${c}\\b`, 'i').test(failure))
  return type || conditions.length > 0 ? { name, type, conditions } : null
}

/** The rays of a note's table in the order of its die, or null where it has no whole one. */
export function parseSpellRays(body: string): SpellRay[] | null {
  const sides = Number(HEADER.exec(body)?.[1])
  if (!(sides > 0)) return null
  const rays: SpellRay[] = []
  for (const [, face, name, text] of body.matchAll(ROW)) {
    const ray = rayFrom(name, text)
    if (!ray || Number(face) !== rays.length + 1) return null
    rays.push(ray)
  }
  return rays.length === sides ? rays : null
}

/** More rerolls than a die would ever ask for: past it the ray is the GM's. */
const MOST_ROLLS = 40

/** The ray one target is struck by, or two; null where the die was not rolled. */
async function drawRays(rays: readonly SpellRay[], roll: () => Promise<{ total: number } | null>): Promise<SpellRay[] | null> {
  const drawn: SpellRay[] = []
  let wanted = 1
  for (let rolled = 0; rolled < MOST_ROLLS && drawn.length < wanted; rolled += 1) {
    const ray = rays[((await roll())?.total ?? 0) - 1] as SpellRay | undefined
    if (!ray) return null
    if (ray.twice) wanted = 2
    else drawn.push(ray)
  }
  return drawn.length === wanted ? drawn : null
}

/**
 * Resolves the cast target by target: its save, its ray, then what that ray
 * does. The damage is rolled once, at the first ray that deals any, because
 * the spell hurts everyone at the same time. A target whose save cannot be read
 * still gets its ray, for the GM to finish.
 */
export async function resolveRayCast({
  spell,
  save: ability,
  halfOnSave,
  rays,
  dc,
  damage,
  targets,
  rollRay,
  rollDamage,
  rollSave,
  hurt,
  conditions = [],
  inflict,
}: {
  spell: string
  save: SaveAbility
  halfOnSave: boolean
  rays: readonly SpellRay[]
  dc: number | null
  damage: { formula: string } | null
  targets: readonly SaveTarget[]
  /** The die of one target's ray. */
  rollRay: (target: SaveTarget, formula: string) => Promise<{ total: number } | null>
  rollDamage: (formula: string, label: string, type: string | null) => Promise<{ total: number } | null>
  rollSave: (target: SaveTarget, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>
  hurt: HurtStrikes
  /** The conditions the player lets it impose; a ray imposes its own among these. */
  conditions?: readonly string[]
  inflict?: (targetId: string, conditions: readonly string[]) => Promise<ConditionOutcome[]>
}): Promise<AreaCastResult> {
  const outcomes: SaveOutcome[] = []
  const pool = { rolled: false, total: null as number | null }
  const damageOnce = async (): Promise<number | null> => {
    if (damage && !pool.rolled) {
      pool.rolled = true
      pool.total = (await rollDamage(damage.formula, `${spell} damage`, null))?.total ?? null
    }
    return pool.total
  }

  for (const target of targets) {
    const judged = await judgeSave(target, ability, dc, rollSave)
    const drawn = await drawRays(rays, () => rollRay(target, `1d${rays.length}`))
    const named = drawn?.map(ray => ray.name).join(' + ') ?? 'no ray rolled'
    const outcome: SaveOutcome = {
      id: target.id,
      label: target.label,
      roll: judged?.roll ?? null,
      saved: judged?.saved ?? null,
      rays: named,
      dealt: 0,
      defence: null,
      hp: null,
      pushed: null,
    }
    outcomes.push(outcome)
    if (!judged) continue
    if (judged.failedBy !== null) outcome.failedBy = judged.failedBy
    else if (target.cover) outcome.cover = target.cover
    if (!drawn) continue

    const hurting = drawn.filter(ray => ray.type !== null)
    const total = hurting.length > 0 ? await damageOnce() : null
    if (total !== null) {
      const { taken, evaded } = takenAfterSave(total, judged.saved, target, { save: ability, halfOnSave })
      if (evaded) outcome.evaded = true
      if (taken > 0) {
        // One strike, a part to each ray: each type meets its own defence.
        const wounds = await hurt(target.id, [{ parts: hurting.map(ray => ({ amount: taken, type: ray.type })), critical: false }])
        outcome.dealt = wounds ? wounds.parts.reduce((sum, part) => sum + part.dealt, 0) : taken * hurting.length
        if (wounds) {
          outcome.hp = { current: wounds.current, max: wounds.max }
          const met = (ray: SpellRay): string => {
            const defence = wounds.parts[hurting.indexOf(ray)]?.defence
            return defence ? `${ray.name} ${defence}` : ray.name
          }
          outcome.rays = drawn.map(met).join(' + ')
        }
      }
    }
    const imposed = judged.saved ? [] : conditions.filter(c => drawn.some(ray => ray.conditions.includes(c)))
    if (imposed.length > 0 && inflict) outcome.conditions = await inflict(target.id, imposed)
  }

  return { damageRolled: pool.total, damageType: null, dc, ability, outcomes }
}
