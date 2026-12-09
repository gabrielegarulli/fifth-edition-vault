// @ts-check
// D&D Beyond v5 payload types, constants, and modifier flattening.
//
// Shared foundation for `./combat.js` and `./profile.js`; public symbols are
// re-exported by name from `../ddbDerive.js`.

// The payload's shape, as far as this file reads it. **Every field is optional
// and nullable**, because the schema is unofficial and fields come and go with
// what the character has active on D&D Beyond. Each `typeof` check below is
// what keeps a missing one harmless.

/**
 * A modifier, from any bucket: `subType` names what it affects, `type` how.
 *
 * @typedef {{
 *   type?: string | null,
 *   subType?: string | null,
 *   value?: number | null,
 *   statId?: number | null,
 *   friendlySubtypeName?: string | null,
 *   componentId?: number | null,
 *   requiresAttunement?: boolean | null,
 *   entityTypeId?: number | null,
 * }} DdbModifier
 */
/** @typedef {{ id?: number | null, value?: number | null }} DdbStat */
/**
 * @typedef {{
 *   equipped?: boolean | null,
 *   isAttuned?: boolean | null,
 *   definition?: { id?: number | null, armorTypeId?: number | null, armorClass?: number | null } | null,
 * }} DdbItem
 */
/**
 * @typedef {{
 *   name?: string | null,
 *   level?: number | null,
 *   definition?: { name?: string | null, hitDice?: number | null } | null,
 *   subclassDefinition?: { name?: string | null } | null,
 *   classFeatures?: ({ definition?: { id?: number | null } | null } | null)[] | null,
 * }} DdbClass
 */
/**
 * @typedef {{
 *   name?: string | null,
 *   level?: number | null,
 *   proficiencyBonus?: number | null,
 *   stats?: readonly (DdbStat | null)[] | null,
 *   bonusStats?: readonly (DdbStat | null)[] | null,
 *   overrideStats?: readonly (DdbStat | null)[] | null,
 *   modifiers?: Readonly<Record<string, readonly (DdbModifier | null)[] | null>> | null,
 *   bonusModifiers?: readonly (DdbModifier | null)[] | null,
 *   customModifiers?: readonly (DdbModifier | null)[] | null,
 *   classes?: readonly (DdbClass | null)[] | null,
 *   race?: {
 *     fullName?: string | null,
 *     definition?: { name?: string | null } | null,
 *     movement?: { walk?: number | null } | null,
 *     weightSpeeds?: { normal?: { walk?: number | null, fly?: number | null, swim?: number | null, climb?: number | null, burrow?: number | null } | null } | null,
 *   } | null,
 *   skills?: Readonly<Record<string, unknown>> | null,
 *   speed?: number | null,
 *   movement?: { walk?: number | null } | null,
 *   calculatedStats?: {
 *     walkSpeed?: number | null,
 *     speed?: number | null,
 *     hitPoints?: number | null,
 *     armorClass?: number | null,
 *     totalArmorClass?: number | null,
 *   } | null,
 *   baseHitPoints?: number | null,
 *   bonusHitPoints?: number | null,
 *   overrideHitPoints?: number | null,
 *   removedHitPoints?: number | null,
 *   temporaryHitPoints?: number | null,
 *   armorClass?: number | null,
 *   overrideArmorClass?: number | null,
 *   decorations?: {
 *     avatarUrl?: string | null,
 *     largeBackdropAvatarUrl?: string | null,
 *     defaultBackdrop?: { largeBackdropAvatarUrl?: string | null } | null,
 *   } | null,
 *   avatarUrl?: string | null,
 *   inventory?: readonly (DdbItem | null)[] | null,
 *   feats?: readonly ({ definition?: { name?: string | null } | null } | null)[] | null,
 *   currencies?: { pp?: number | null, gp?: number | null, ep?: number | null, sp?: number | null, cp?: number | null } | null,
 * }} DdbPayload
 */
/** @typedef {DdbPayload | null | undefined} PayloadArg */
/**
 * A character row, as far as `getPayload` reads it: an imported row's payload
 * at `json.data`, a converted row's under `json.ddbImport.payload.data`.
 *
 * @typedef {{ json?: { data?: DdbPayload | null, ddbImport?: { payload?: { data?: DdbPayload | null } | null } | null } | null }} DdbRow
 */
/** @typedef {'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA'} StatLabel */

/**
 * `list` when it is an array, else `[]`: every list in the payload may be
 * missing or the wrong thing. `Array.isArray` widens a readonly array to
 * `any[]`, so the element type is said once here.
 *
 * @template T
 * @param {readonly T[] | null | undefined} list
 * @returns {readonly T[]}
 */
export const listOf = list => (Array.isArray(list) ? /** @type {readonly T[]} */ (list) : [])

export const STAT_IDS = {
  STR: 1,
  DEX: 2,
  CON: 3,
  INT: 4,
  WIS: 5,
  CHA: 6,
}

/** @type {readonly StatLabel[]} */
export const STAT_ORDER = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']

export const ABILITY_SLUGS = {
  STR: 'strength', DEX: 'dexterity', CON: 'constitution',
  INT: 'intelligence', WIS: 'wisdom', CHA: 'charisma',
}

export const SCORE_SLUG = {
  [STAT_IDS.STR]: 'strength-score',
  [STAT_IDS.DEX]: 'dexterity-score',
  [STAT_IDS.CON]: 'constitution-score',
  [STAT_IDS.INT]: 'intelligence-score',
  [STAT_IDS.WIS]: 'wisdom-score',
  [STAT_IDS.CHA]: 'charisma-score',
}

/** @type {Readonly<Record<string, number>>} */
export const SPELLCASTING_STAT_ID = {
  wizard: STAT_IDS.INT, artificer: STAT_IDS.INT,
  cleric: STAT_IDS.WIS, druid: STAT_IDS.WIS, ranger: STAT_IDS.WIS,
  bard: STAT_IDS.CHA, sorcerer: STAT_IDS.CHA, warlock: STAT_IDS.CHA, paladin: STAT_IDS.CHA,
}

/** @type {Readonly<Record<number, string>>} */
export const STAT_TO_ABILITY_KEY = {
  [STAT_IDS.STR]: 'str', [STAT_IDS.DEX]: 'dex', [STAT_IDS.CON]: 'con',
  [STAT_IDS.INT]: 'int', [STAT_IDS.WIS]: 'wis', [STAT_IDS.CHA]: 'cha',
}

// Every modifier in force on the character, from whichever bucket.
//
// **D&D Beyond's `item` bucket lists every item's modifiers, whatever the item
// is doing** (VAULT-249; measured on a real payload 2026-10-14 for the Obsidian
// plugin's MYDND-53). Two potions in the bag (`equipped: false`) read as
// permanent cold and force resistances, an unattuned Eyes of the Eagle as
// Perception advantage — and an unattuned Headband of Intellect would set INT 19.
//
// So an item modifier is kept when an inventory row with its `componentId`
// (= `definition.id`) is equipped and, if the modifier `requiresAttunement`,
// attuned. Several rows may share a definition; any one in force is enough. A
// modifier naming no item, or an item not in the inventory, is kept as before:
// nothing says it is not in force, and silently dropping a real bonus is the
// worse failure. Every other bucket is the character's own and passes through.
/**
 * @param {PayloadArg} payload
 * @returns {(DdbModifier | null)[]}
 */
export function flattenModifiers(payload) {
  return modifiersInForce(payload).map(([, m]) => m)
}

// The same list, each modifier paired with the bucket it came from — `race`,
// `class`, `item`… — so a reader can say where a grant came from. `null` for the
// bonus/custom list, which names no source.
/**
 * @param {PayloadArg} payload
 * @returns {[string | null, DdbModifier | null][]}
 */
export function modifiersInForce(payload) {
  /** @type {[string | null, DdbModifier | null][]} */
  const out = []
  const mods = payload?.modifiers
  if (mods && typeof mods === 'object' && !Array.isArray(mods)) {
    /** @type {Map<number, { equipped: boolean, attuned: boolean }[]>} */
    const states = new Map()
    for (const item of listOf(payload?.inventory)) {
      const id = item?.definition?.id
      if (typeof id !== 'number') continue
      const rows = states.get(id) ?? []
      rows.push({ equipped: item?.equipped === true, attuned: item?.isAttuned === true })
      states.set(id, rows)
    }
    /** @param {DdbModifier} m */
    const inForce = m => {
      const rows = typeof m?.componentId === 'number' ? states.get(m.componentId) : undefined
      if (!rows) return true
      return rows.some(r => r.equipped && (!m.requiresAttunement || r.attuned))
    }
    for (const [bucket, v] of Object.entries(mods)) {
      const list = listOf(v)
      for (const m of bucket === 'item' ? list.filter(m => m && inForce(m)) : list) out.push([bucket, m])
    }
  }
  const extra = payload?.bonusModifiers ?? payload?.customModifiers
  for (const m of listOf(extra)) out.push([null, m])
  return out
}

/** @param {PayloadArg} payload */
export const modifiersBySource = payload => modifiersInForce(payload).filter(([bucket]) => bucket !== null)

// A payload's class rows that are rows at all. The schema is unofficial and a
// `null` entry in `classes` threw on `c.level` and took the whole sheet with it
// (found by my-dnd-vault's parity harness, MYDND-72).
/**
 * @param {PayloadArg} payload
 * @returns {DdbClass[]}
 */
export function classRows(payload) {
  return /** @type {DdbClass[]} */ (listOf(payload?.classes).filter(c => c && typeof c === 'object'))
}

// A class row's name. `||` rather than `??`, so an empty string falls through to
// the next spelling the way a missing one does.
/** @param {DdbClass} cls */
export function className(cls) {
  return cls?.definition?.name || cls?.name || ''
}

// A D&D Beyond character's spell attack and save DC bonuses, as the effects
// `spellcasting.js` folds — VAULT-249.
//
// `deriveSpellcasting` has taken `spell_attack_bonus` / `spell_save_dc_bonus`
// since VAULT-195, but only the Vault branch ever produced one, so a Wand of the
// War Mage on an imported character changed nothing. D&D Beyond spells them as
// `bonus` modifiers: `spell-attacks` and `spell-save-dc` reach every class, and
// `<class>-spell-attacks` / `<class>-spell-save-dc` (a Rhythm-Maker's Drum,
// Bard spells only) carry the class in the subtype, which becomes `classes`.
// Read through `flattenModifiers`, so a wand in the bag grants nothing.
const SPELL_BONUS = /^(?:([a-z-]+)-)?spell-(attacks|save-dc)$/

/**
 * @param {PayloadArg} payload
 * @returns {{ type: string, amount: number, classes?: string[], source: string | null | undefined }[]}
 */
export function ddbSpellBonusEffects(payload) {
  /** @type {{ type: string, amount: number, classes?: string[], source: string | null | undefined }[]} */
  const out = []
  for (const m of flattenModifiers(payload)) {
    if (String(m?.type ?? '').toLowerCase() !== 'bonus' || typeof m?.value !== 'number') continue
    const match = SPELL_BONUS.exec(String(m.subType ?? '').toLowerCase())
    if (!match) continue
    out.push({
      type: match[2] === 'attacks' ? 'spell_attack_bonus' : 'spell_save_dc_bonus',
      amount: m.value,
      ...(match[1] ? { classes: [match[1]] } : {}),
      source: m.friendlySubtypeName ?? m.subType,
    })
  }
  return out
}

// The class `getSpellcastingAbility` answers for, by name — what a class-scoped
// spell bonus is matched against.
/**
 * @param {PayloadArg} payload
 * @returns {string | null}
 */
export function getSpellcastingClassName(payload) {
  for (const cls of classRows(payload)) {
    const name = className(cls)
    if (SPELLCASTING_STAT_ID[name.toLowerCase()]) return name
  }
  return null
}
