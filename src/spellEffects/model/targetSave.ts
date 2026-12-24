// What a target brings to a saving throw besides its modifier: a condition that
// fails it outright, and Advantage or Disadvantage on the roll (MYDND-403).

import { BOOK_EVASION_CLASSES, extractFence, fromYaml } from '../../platform'
import type { SaveAbility } from './area'
import type { CoverKind } from './cover'
import { INCAPACITATING } from './passing'

/** One target's save, as a cast asks for it. */
export interface TargetSave {
  /** Its modifier, or null where its note has none to read. */
  saveMod: number | null
  /** The condition that fails this save with no roll, as `Paralyzed`; absent or null where it is rolled. */
  fails?: string | null
  /** The roll's mode; absent or null for a plain one. */
  mode?: 'advantage' | 'disadvantage' | null
  /** Evasion counts for this save: it takes nothing on a success and half on a failure, where a success would halve (MYDND-409). */
  evades?: boolean
  /** The cover already added to `saveMod` (`saveBehindCover`). */
  cover?: CoverKind
}

/** The conditions that fail Strength and Dexterity saves outright (2024). */
const FAILS_STR_AND_DEX = ['paralyzed', 'petrified', 'stunned', 'unconscious'] as const

/** Every condition this reads off a target, for a caller that has to look each one up. */
export const SAVE_CONDITIONS: readonly string[] = [...new Set([...FAILS_STR_AND_DEX, 'restrained', ...INCAPACITATING])]

/**
 * Whether a statblock has the Magic Resistance trait, by its exact name. Limited
 * Magic Resistance holds out of sunlight alone and Greater Magic Resistance
 * succeeds outright, so neither is this one.
 */
export function hasMagicResistance(note: string): boolean {
  const statblock = /```statblock\r?\n([\s\S]*?)```/.exec(note)?.[1] ?? ''
  return /^[ \t]*-[ \t]+name:[ \t]*(["']?)Magic Resistance\1[ \t]*\r?$/im.test(statblock)
}

/** The classes with Evasion at 7th level: each Lore class note was read (`realVault.test.ts` holds them to it). */
const EVASION_CLASSES: ReadonlySet<string> = new Set(['monk', 'rogue', ...BOOK_EVASION_CLASSES])
const EVASION_LEVEL = 7

/** `Fighter 1 / Rogue (Soulknife) 14` as class levels; a class with no number of its own has the character's level. */
function classLevels(classes: string, level: number): { name: string; level: number }[] {
  return classes.split('/').map(part => {
    const own = /\s(\d+)\s*$/.exec(part)
    const name = part.replace(/\s\d+\s*$/, '').replace(/\(.*$/, '')
    return { name: name.trim().toLowerCase(), level: own ? Number(own[1]) : level }
  })
}

/**
 * Whether a creature has Evasion: a monster by a trait of that exact name (22 in
 * Lore), a character by its class levels on the ` ```charsheet `. What someone
 * else shares with it is the GM's to apply.
 */
export function hasEvasion(note: string): boolean {
  const statblock = extractFence(note, 'statblock')
  if (statblock !== null && /^[ \t]*-[ \t]+name:[ \t]*(["']?)Evasion\1[ \t]*\r?$/im.test(statblock)) return true
  const fence = extractFence(note, 'charsheet')
  if (fence === null) return false
  let sheet: { classes?: unknown; level?: unknown } | null
  try {
    sheet = fromYaml(fence) as typeof sheet
  } catch {
    return false
  }
  if (typeof sheet?.classes !== 'string') return false
  return classLevels(sheet.classes, typeof sheet.level === 'number' ? sheet.level : 0).some(
    c => EVASION_CLASSES.has(c.name) && c.level >= EVASION_LEVEL,
  )
}

/**
 * The save a target makes, from the conditions it is under (lowercase) and its
 * Magic Resistance, which counts only against a spell: a Topple is not one.
 * Advantage and Disadvantage together leave a plain roll.
 */
export function targetSave({
  ability,
  saveMod,
  conditions,
  magicResistance,
  spell,
  evasion = false,
}: {
  ability: SaveAbility
  saveMod: number | null
  conditions: readonly string[]
  magicResistance: boolean
  spell: boolean
  /** Whether it has Evasion, which an Incapacitated creature cannot use. */
  evasion?: boolean
}): TargetSave {
  const failing = ability === 'STR' || ability === 'DEX' ? FAILS_STR_AND_DEX.find(c => conditions.includes(c)) : undefined
  const advantage = spell && magicResistance
  const disadvantage = ability === 'DEX' && conditions.includes('restrained')
  return {
    saveMod,
    fails: failing ? failing[0].toUpperCase() + failing.slice(1) : null,
    mode: advantage === disadvantage ? null : advantage ? 'advantage' : 'disadvantage',
    ...(evasion && ability === 'DEX' && !INCAPACITATING.some(c => conditions.includes(c)) ? { evades: true } : {}),
  }
}
