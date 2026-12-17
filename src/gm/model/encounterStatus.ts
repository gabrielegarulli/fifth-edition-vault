import { abilityMod } from '@vault/derive/dnd5e.js'

import {
  projectVitals,
  type RosterEntry,
  type Vitals,
} from '../../characterModel'
import { abilitiesOf, flattenSaves, type StatblockFence } from '../../compendium'
import type { Combatant } from '../store/encounter'

/**
 * Pure helpers connecting `/gm/encounter` combatants to live PC `vault-vitals`
 * and monster Constitution saving throws (MYDND-309).
 *
 * Lives in `gm/model/` so every rule is tested in plain Node with zero React
 * or Obsidian imports.
 */

export interface ResolvedCombatantStatus {
  hp: number
  maxHp: number
  tempHp: number
  ac: number | null
  conditions: string[]
  concentration: string | null
  down: boolean
  dead: boolean
  stable: boolean
  deathSaves: Vitals['deathSaves'] | null
  /** True when a PC row is reading live from `vault-vitals` rather than the encounter snapshot. */
  synced: boolean
  /** PC's Constitution save modifier from its sheet, if present. */
  conSaveMod: number | null
}

/**
 * Resolve what a combatant row displays and acts on.
 *
 * For a PC with a readable roster entry and loaded `vitals`, `vault-vitals` is
 * the single source of truth (ADR 0006 §3) — HP, temp HP, AC, conditions,
 * concentration, and death saves all come from the live projection rather than
 * the stale snapshot copied when `+ Party` ran.
 *
 * For monsters, ad-hoc combatants, missing character notes, or while vitals
 * are still loading, falls back to the combatant's own encounter fields.
 */
export function resolveCombatantStatus(
  c: Combatant,
  entry: RosterEntry | null | undefined,
  vitals: Vitals | null | undefined,
): ResolvedCombatantStatus {
  if (c.kind === 'pc' && entry?.sheet && vitals) {
    const projected = projectVitals(entry.sheet, vitals)
    const maxHp = projected.hp.max ?? c.maxHp
    const hp = projected.hp.current
    const conSave = (entry.sheet.saves ?? []).find(s => s.label === 'CON')
    return {
      hp,
      maxHp,
      tempHp: projected.hp.temp,
      ac: typeof entry.sheet.ac === 'number' ? entry.sheet.ac : c.ac,
      conditions: projected.conditions,
      concentration: vitals.concentration,
      down: projected.down,
      dead: projected.dead,
      stable: projected.stable,
      deathSaves: projected.deathSaves,
      synced: true,
      conSaveMod: conSave ? conSave.total : null,
    }
  }

  const down = c.maxHp > 0 && c.hp <= 0
  return {
    hp: c.hp,
    maxHp: c.maxHp,
    tempHp: c.tempHp,
    ac: c.ac,
    conditions: c.conditions,
    concentration: c.concentration,
    down,
    dead: false,
    stable: false,
    deathSaves: null,
    synced: false,
    conSaveMod: null,
  }
}

/**
 * Translate a direct HP number edit on a PC into a `Vitals` transform.
 *
 * Unlike `takeDamage` (which spends temp HP first), typing a new HP value
 * directly sets real HP to `targetHp` (clamped to `0..max`) by adjusting
 * `damage`, and ends concentration outright if HP reaches 0.
 */
export function setPcVitalsHp(vitals: Vitals, max: number | null, targetHp: number): Vitals {
  if (max === null || !Number.isFinite(max) || max <= 0 || !Number.isFinite(targetHp)) return vitals
  const clamped = Math.max(0, Math.min(Math.floor(max), Math.floor(targetHp)))
  const damage = Math.max(0, Math.floor(max) - clamped)
  return {
    ...vitals,
    damage,
    concentration: clamped <= 0 ? null : vitals.concentration,
  }
}

/**
 * Constitution saving throw modifier for a monster statblock: explicit save
 * bonus (`constitution` / `con`) when listed, else `abilityMod(stats[2])`.
 */
export function monsterConSaveMod(fence: StatblockFence | null | undefined): number | null {
  if (!fence) return null
  const saves = flattenSaves(fence.saves)
  for (const [k, v] of Object.entries(saves)) {
    const key = k.trim().toLowerCase()
    if (key === 'constitution' || key === 'con') return v
  }
  const abilities = abilitiesOf(fence)
  if (abilities && typeof abilities.con === 'number' && Number.isFinite(abilities.con)) {
    return abilityMod(abilities.con)
  }
  return null
}
