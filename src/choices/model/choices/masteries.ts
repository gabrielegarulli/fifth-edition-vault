import { cleanColLabel, tableVal } from '@vault/derive/classTable.js'
import type { ResolvedProficiencies } from '@vault/derive/proficiency.js'
import { resolveWeaponData, weaponProficiency, type Weapon } from '@vault/derive/weaponActions.js'

import { itemDataFromFence } from '../../../characterModel'
import type { ClassFence, ItemFence, ItemRow, SubclassFence } from '../../../compendium'
import type { BuilderDraft } from '../draft'

import type { ClassContext } from './types'

// Weapon masteries: how many, and which weapons can take one.
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.

/**
 * How many weapons a class (and its subclass) masters at a level — the web
 * builder's `getMasteryCountAtLevel`: the class's `weaponMasteryProgression`
 * when it has one, else a `Weapon Mastery` column in its table.
 */
export function masteryCountAt(
  fence: ClassFence | null,
  subclassFence: SubclassFence | null,
  level: number,
): number {
  const prog = fence?.data?.weaponMasteryProgression
  if (Array.isArray(prog)) {
    const sub = subclassFence?.data?.weaponMasteryProgression
    return Number(prog[level - 1] ?? 0) + (Array.isArray(sub) ? Number(sub[level - 1] ?? 0) : 0)
  }
  const groups = (fence?.data?.classTableGroups ?? []) as Array<{ colLabels?: string[]; rows?: unknown[][] }>
  for (const group of groups) {
    if (!Array.isArray(group.rows)) continue
    const ci = group.colLabels?.findIndex(l => cleanColLabel(l) === 'Weapon Mastery') ?? -1
    if (ci < 0) continue
    const n = parseInt(String(tableVal(group.rows[level - 1]?.[ci]) ?? '0'), 10)
    return Number.isNaN(n) ? 0 : n
  }
  return masteryCountFromText(fence, level)
}

/**
 * How many weapons the whole draft masters: every class's own count at its
 * level, added up. One pool, since `masteredWeapons` is one list.
 *
 * **Summed since MYDND-408; it was the highest of them.** The multiclassing
 * rules give each class's features and name the ones that do not add (Extra
 * Attack, Spellcasting, Armor Class), and Weapon Mastery is not among them. No
 * line says it outright, so this is a reading, and it is Gabriele's.
 *
 * A Weapon Master feat's weapon is not in the count: it is the feat's own
 * question (`originFeatSpec`), for a character whose classes ask none.
 */
export function masteryCountFor(draft: BuilderDraft, contexts: readonly ClassContext[]): number {
  return contexts.reduce(
    (sum, c) => sum + masteryCountAt(c.source?.fence ?? null, c.subclassFence, draft.classes[c.index]?.level ?? 1),
    0,
  )
}

const COUNT_WORDS: Record<string, number> ={ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

function masteryCountFromText(fence: ClassFence | null, level: number): number {
  const feature = (fence?.features ?? []).find(f => f?.name === 'Weapon Mastery' && typeof f.level === 'number' && f.level <= level)
  const said = /mastery properties of (\w+) kinds?\b/i.exec(String(feature?.description ?? ''))?.[1]?.toLowerCase()
  if (!said) return 0
  return COUNT_WORDS[said] ?? (Number.parseInt(said, 10) || 0)
}

// --- Weapon masteries ---------------------------------------------------------

/**
 * A weapon's mastery, or null — `masteryWeapons.js`'s `weaponMasterySlug`.
 *
 * Re-stated here because that module lives in the web app's `lib/`, not in
 * `@vault/derive`. Its two rules, kept: a mastery belongs to the *weapon*, so a
 * ranged weapon may carry one; and a weapon with none is **not** a legal pick,
 * because it spends a slot on nothing (VAULT-164). The notes keep it in the
 * `vault-item` fence (`mastery: Sap`) — 47 of the 96 weapon notes on 2026-10-08.
 */
export function masteryOf(fence: { mastery?: unknown } | null | undefined): string | null {
  const m = fence?.mastery
  return typeof m === 'string' && m.trim() ? m.trim() : null
}

export const WEAPON_ITEM_TYPES = ['Melee Weapon', 'Ranged Weapon']

/** A weapon a mastery picker may offer: its note, and the weapon its proficiency is judged on. */
export interface MasteryWeapon {
  id: string
  name: string
  mastery: string
  weapon: Weapon | null
}

/** A weapon note as a mastery picker offers it, or null for one naming no mastery. */
export function masteryWeaponOf(
  row: Pick<ItemRow, 'id' | 'name' | 'itemType' | 'weaponCategory'>,
  fence: ItemFence | null | undefined,
): MasteryWeapon | null {
  const mastery = masteryOf(fence)
  if (!mastery) return null
  const weapon = resolveWeaponData({
    content_item: { name: row.name, item_type: row.itemType, weapon_category: row.weaponCategory, data: itemDataFromFence(fence) },
  })
  return { id: row.id, name: row.name, mastery, weapon }
}

const EITHER_PROPERTY = /^(simple|martial|advanced)(?: weapons?)? that (?:have|has) the ([a-z-]+) or ([a-z-]+) property$/i

/**
 * The Rogue's "Martial weapons that have the Finesse or Light property" as two
 * grants. The sheet keeps that line whole and answers "unknown", because one
 * predicate cannot say "or"; two grants can, as either one is enough.
 */
function withEitherProperty(training: ResolvedProficiencies): ResolvedProficiencies {
  const left: string[] = []
  const weapons = [...training.weapons]
  for (const line of training.unresolvedWeapons) {
    const said = EITHER_PROPERTY.exec(line.trim())
    if (!said) {
      left.push(line)
      continue
    }
    for (const property of [said[2], said[3]]) {
      weapons.push({ category: said[1].toLowerCase(), weapon: { property: property.toLowerCase() }, source: null })
    }
  }
  return { ...training, weapons, unresolvedWeapons: left }
}

/**
 * Whether a mastery picker offers this weapon (MYDND-408): every mastery is of
 * a weapon "with which you have proficiency". Hidden only on a sure no. A class
 * note that states no proficiencies, or one still being read, hides nothing.
 */
export function canMaster(training: ResolvedProficiencies | null | undefined, weapon: MasteryWeapon): boolean {
  return weaponProficiency(training ? withEitherProperty(training) : null, weapon.weapon) !== 'no'
}
