/**
 * What a magic item does to the character who wears it, as the ```vault-magic-item
 * fence's `effects` (MYDND-292), in the vocabulary `@vault/derive` reads.
 *
 * A port of the structured half of `dnd-rules-engine`'s
 * `scripts/lib/magicItemEffects.ts` (MYDND-108, MYDND-278), so an imported
 * item carries what the same item exported there carries. The engine is
 * another repository, so this is a copy: change one, change the other.
 *
 * Left out on purpose:
 *
 * - **The flat bonuses** (`bonusAc`, `bonusWeapon`, `bonusSavingThrow`,
 *   `bonusSpellAttack`). They stay frontmatter, which the sheet states as
 *   effects itself (`statedBonuses`, `statedSpellAttack`), skipping the items
 *   whose bonus holds only some of the time. Written here, an effect would win
 *   over that and give an Arrow-Catching Shield +2 AC against everything.
 * - **The engine's per-item `STATED` table** (Goggles of Night's darkvision,
 *   Boots of Elvenkind's advantage, …), which is read from the book's prose,
 *   not from a 5etools field.
 * - **Potions.** One sets Strength for an hour after it is drunk; nobody
 *   wears it, and an effect would apply to anyone who marked it equipped.
 */
import { isRecord } from '../mapperHelpers'
import { itemTypeCode } from '../itemHelpers'

/** One effect, in the loose shape the plugin's own `Effect` has. */
export type MagicItemEffect = Record<string, unknown>

const ABILITIES: ReadonlySet<string> = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha'])

/**
 * Every effect the item's record states, in vocabulary order. Empty for most.
 *
 * @param record Raw 5etools magic-item record.
 * @returns The fence's `effects`.
 */
export function magicItemEffects(record: Record<string, unknown>): MagicItemEffect[] {
  if (itemTypeCode(record.type) === 'P') return []
  return [...setScores(record), ...flatScores(record), ...defences(record), ...spellDc(record), ...speeds(record)]
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

/** `ability: { static: { int: 19 } }`, a headband's floor, as `ability_score_set`. */
function setScores(record: Record<string, unknown>): MagicItemEffect[] {
  if (!isRecord(record.ability) || !isRecord(record.ability.static)) return []
  return Object.entries(record.ability.static).flatMap(([ability, value]) => {
    const score = positiveInteger(value)
    return ABILITIES.has(ability) && score !== null ? [{ type: 'ability_score_set', ability, score }] : []
  })
}

/**
 * `ability: { con: 2 }` while worn, as `ability_score_bonus` to a maximum of 20.
 * Not a manual or a tome: those raise a score once, when read.
 */
function flatScores(record: Record<string, unknown>): MagicItemEffect[] {
  const name = typeof record.name === 'string' ? record.name : ''
  if (/^(manual|tome|book) of/i.test(name) || !isRecord(record.ability)) return []
  return Object.entries(record.ability).flatMap(([ability, value]) => {
    const amount = positiveInteger(value)
    return ABILITIES.has(ability) && amount !== null ? [{ type: 'ability_score_bonus', ability, amount, max: 20 }] : []
  })
}

/** `resist`, `immune`, `conditionImmune`: the plain strings only; a `{ special }` stays prose. */
function defences(record: Record<string, unknown>): MagicItemEffect[] {
  const plain = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : []
  return [
    ...plain(record.resist).map(value => ({ type: 'resistance', value: value.toLowerCase() })),
    ...plain(record.immune).map(value => ({ type: 'immunity', value: value.toLowerCase() })),
    ...plain(record.conditionImmune).map(value => ({ type: 'condition_immunity', value: value.toLowerCase() })),
  ]
}

/** `bonusSpellSaveDc: "+2"`, the Robe of the Archmagi. */
function spellDc(record: Record<string, unknown>): MagicItemEffect[] {
  const raw = record.bonusSpellSaveDc
  const amount = Number(typeof raw === 'number' || typeof raw === 'string' ? String(raw).trim() : '')
  return Number.isInteger(amount) && amount !== 0 ? [{ type: 'spell_save_dc_bonus', amount }] : []
}

/**
 * `modifySpeed`: a set speed (`static: { fly: 60 }`) and one equal to walking
 * (`equal: { climb: "walk" }`). `multiply` is left out: the Boots of Speed
 * double it only while switched on.
 */
function speeds(record: Record<string, unknown>): MagicItemEffect[] {
  if (!isRecord(record.modifySpeed)) return []
  const out: MagicItemEffect[] = []
  const fixed = record.modifySpeed.static
  const equal = record.modifySpeed.equal
  if (isRecord(fixed)) {
    for (const [mode, value] of Object.entries(fixed)) {
      const amount = positiveInteger(value)
      if (amount !== null) out.push({ type: 'speed', mode, amount })
    }
  }
  if (isRecord(equal)) {
    for (const [mode, to] of Object.entries(equal)) {
      if (to === 'walk' && mode !== 'walk') out.push({ type: 'speed', mode, equalsWalk: true })
    }
  }
  return out
}
