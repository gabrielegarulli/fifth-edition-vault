// Area spell saving throws, half-on-save damage, and push resolution (MYDND-322).

import type { Defence, Hurt } from './attack'
import type { SaveAbility, SpellArea } from './area'
import { formatConditionOutcomes, type ConditionOutcome } from './condition'
import { pushLine, type Pushed } from './push'

/**
 * Saving throws, half-on-save damage and area push resolution (MYDND-322).
 *
 * Pure, with rolls, hurt and push injected, so every branch (save, fail,
 * half damage, zero damage, immunity/resistance, unjudged token, Thunderwave
 * push) runs deterministically in plain Node.
 */

const FULL_NAME: Record<SaveAbility, string> = {
  STR: 'strength',
  DEX: 'dexterity',
  CON: 'constitution',
  INT: 'intelligence',
  WIS: 'wisdom',
  CHA: 'charisma',
}

const STAT_INDEX: Record<SaveAbility, number> = {
  STR: 0,
  DEX: 1,
  CON: 2,
  INT: 3,
  WIS: 4,
  CHA: 5,
}

const abilityMod = (score: number): number => Math.floor((score - 10) / 2)

/**
 * Reads a creature's saving throw modifier for `ability` from its linked note.
 *
 * Supports both:
 * - Bestiary ` ```statblock ` fences: explicit `saves:` list (`- dexterity: 5`),
 *   falling back to `stats: [STR, DEX, CON, INT, WIS, CHA]`.
 * - Player ` ```charsheet ` fences: `saves:` entry (`label: "DEX"` / `total: 4`),
 *   falling back to `abilities:` (`label: "DEX"` / `mod: 4`).
 */
export function saveModFromNote(note: string, ability: SaveAbility): number | null {
  const full = FULL_NAME[ability]

  // 1. Charsheet fence (` ```charsheet `): YAML list of `{ label, total }`.
  const charsheet = /```charsheet\r?\n([\s\S]*?)```/.exec(note)?.[1]
  if (charsheet) {
    const savesSection = /^saves:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(charsheet)?.[1] ?? ''
    const saveEntry = new RegExp(`-\\s+label:\\s*["']?${ability}["']?\\r?\\n(?:[ \\t]+(?!-\\s).+\\r?\\n)*?[ \\t]+total:\\s*([+-]?\\d+)`, 'i').exec(
      savesSection,
    )
    if (saveEntry) return Number(saveEntry[1])

    const abilitiesSection = /^abilities:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(charsheet)?.[1] ?? ''
    const abilityEntry = new RegExp(
      `-\\s+label:\\s*["']?${ability}["']?\\r?\\n(?:[ \\t]+(?!-\\s).+\\r?\\n)*?[ \\t]+mod:\\s*([+-]?\\d+)`,
      'i',
    ).exec(abilitiesSection)
    if (abilityEntry) return Number(abilityEntry[1])
  }

  // 2. Monster statblock fence (` ```statblock `, or bare statblock lines in tests).
  const statblock = /```statblock\r?\n([\s\S]*?)```/.exec(note)?.[1] ?? note

  const savesBlock = /^saves:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(statblock)?.[1] ?? ''
  const explicitSave = new RegExp(`^[ \\t]+-[ \\t]+${full}:\\s*["']?([+-]?\\d+)["']?`, 'im').exec(savesBlock)
  if (explicitSave) return Number(explicitSave[1])

  // Inline `saves: Dex +5, Wis +3` fallback for hand-written notes.
  const inlineSaves = /^saves:[ \t]+(.+)$/m.exec(statblock)?.[1] ?? ''
  const inlineMatch = new RegExp(`\\b(?:${full}|${ability})\\s*[: ]\\s*([+-]?\\d+)`, 'i').exec(inlineSaves)
  if (inlineMatch) return Number(inlineMatch[1])

  // Standard `stats: [10, 16, 12, 13, 17, 12]` array (1,373/1,373 lore bestiary notes).
  const statsMatch = /^stats:\s*\[\s*([^\]]+)\]/m.exec(statblock)
  if (statsMatch) {
    const scores = statsMatch[1].split(',').map(v => Number(v.trim()))
    const score = scores[STAT_INDEX[ability]]
    if (Number.isFinite(score)) return abilityMod(score)
  }

  return null
}

export interface SaveTarget {
  id: string
  label: string
  saveMod: number | null
}

export interface SaveOutcome {
  id: string
  label: string
  roll: number | null
  saved: boolean | null
  dealt: number
  defence: Defence | null
  hp: { current: number; max: number } | null
  pushed: Pushed | null
  /** Conditions applied or blocked by immunity on a failed save (MYDND-323). */
  conditions?: ConditionOutcome[]
}

export interface AreaCastResult {
  damageRolled: number | null
  damageType: string | null
  dc: number | null
  ability: SaveAbility | null
  outcomes: SaveOutcome[]
}

/**
 * Resolves an area spell cast: rolls damage once, rolls each target's save
 * sequentially (never `Promise.all` — physical dice on Atlas), applies full or
 * half damage through `hurt` (which applies defences), and pushes failed saves
 * where `push` is provided (e.g. Thunderwave).
 */
export async function resolveAreaCast({
  spell,
  area,
  dc,
  damage,
  targets,
  rollDamage,
  rollSave,
  hurt,
  push,
  conditions,
  inflict,
}: {
  spell: string
  area: Pick<SpellArea, 'save' | 'halfOnSave'>
  dc: number | null
  damage: { formula: string; type: string | null } | null
  targets: readonly SaveTarget[]
  rollDamage: (formula: string, label: string, type: string | null) => Promise<{ total: number } | null>
  rollSave: (target: SaveTarget, ability: SaveAbility, dc: number) => Promise<{ total: number } | null>
  hurt: (targetId: string, amount: number, type: string | null) => Promise<Hurt | null>
  push?: (targetId: string) => Pushed | null
  /** Canonical lowercase conditions to inflict on a failed save (MYDND-323). */
  conditions?: readonly string[]
  /** Applies conditions to a target token (checking immunities and syncing PC vitals). */
  inflict?: (targetId: string, conditions: readonly string[]) => Promise<ConditionOutcome[]>
}): Promise<AreaCastResult> {
  const rolledDamage = damage ? await rollDamage(damage.formula, `${spell} damage`, damage.type) : null
  const damageRolled = rolledDamage?.total ?? null
  const damageType = damage?.type ?? null

  const outcomes: SaveOutcome[] = []
  for (const target of targets) {
    if (area.save) {
      if (dc === null || target.saveMod === null) {
        outcomes.push({
          id: target.id,
          label: target.label,
          roll: null,
          saved: null,
          dealt: 0,
          defence: null,
          hp: null,
          pushed: null,
        })
        continue
      }

      const saveRoll = await rollSave(target, area.save, dc)
      if (!saveRoll) {
        outcomes.push({
          id: target.id,
          label: target.label,
          roll: null,
          saved: null,
          dealt: 0,
          defence: null,
          hp: null,
          pushed: null,
        })
        continue
      }

      const saved = saveRoll.total >= dc
      const rawAmount =
        damageRolled === null ? 0 : saved ? (area.halfOnSave ? Math.floor(damageRolled / 2) : 0) : damageRolled
      const wound = rawAmount > 0 ? await hurt(target.id, rawAmount, damageType) : null
      const pushed = !saved && push ? push(target.id) : null
      const inflicted = !saved && conditions && conditions.length > 0 && inflict ? await inflict(target.id, conditions) : []

      outcomes.push({
        id: target.id,
        label: target.label,
        roll: saveRoll.total,
        saved,
        dealt: wound?.dealt ?? rawAmount,
        defence: wound?.defence ?? null,
        hp: wound ? { current: wound.current, max: wound.max } : null,
        pushed,
        ...(inflicted.length > 0 ? { conditions: inflicted } : {}),
      })
    } else {
      const rawAmount = damageRolled ?? 0
      const wound = rawAmount > 0 ? await hurt(target.id, rawAmount, damageType) : null
      outcomes.push({
        id: target.id,
        label: target.label,
        roll: null,
        saved: null,
        dealt: wound?.dealt ?? rawAmount,
        defence: wound?.defence ?? null,
        hp: wound ? { current: wound.current, max: wound.max } : null,
        pushed: null,
      })
    }
  }

  return {
    damageRolled,
    damageType,
    dc,
    ability: area.save,
    outcomes,
  }
}

/** Readable one-notice summary of an area spell's saves, damage, defences and pushes. */
export function areaCastSummary(spell: string, result: AreaCastResult): string {
  const headerBits: string[] = []
  if (result.damageRolled !== null) {
    headerBits.push(result.damageType ? `${result.damageRolled} ${result.damageType}` : `${result.damageRolled} damage`)
  }
  if (result.ability && result.dc !== null) headerBits.push(`DC ${result.dc} ${result.ability}`)
  const head = headerBits.length > 0 ? `${spell} (${headerBits.join(', ')})` : spell

  if (result.outcomes.length === 0) return `${head}: no creatures in the area.`

  const lines = result.outcomes.map(o => {
    if (result.ability && o.saved === null) {
      return result.dc === null
        ? `${o.label}: no spell save DC — resolve by hand`
        : `${o.label}: no save modifier — resolve by hand`
    }
    const parts: string[] = []
    if (o.saved !== null && o.roll !== null) {
      const state = o.saved ? 'saved' : 'failed'
      parts.push(`${state} (${o.roll}${o.defence ? `, ${o.defence}` : ''})`)
    } else if (o.defence) {
      parts.push(o.defence)
    }
    if (o.hp) {
      parts.push(o.hp.current > 0 ? `${o.hp.current}/${o.hp.max} HP` : '0 HP')
    } else if (o.dealt > 0) {
      parts.push(`${o.dealt} dmg`)
    }
    const condParts = o.conditions ? formatConditionOutcomes(o.conditions) : []
    if (condParts.length > 0) parts.push(condParts.join(', '))
    const main = `${o.label} ${parts.join(' → ')}`
    return o.pushed ? `${main}, ${pushLine(o.label, o.pushed)}` : main
  })

  return `${head}: ${lines.join('; ')}.`
}
