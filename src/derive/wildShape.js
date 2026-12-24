// @ts-check
import { monsterAc, monsterSpeeds } from './monsterStats.js'

// Wild Shape, PHB 2024.
//
// The 2014 rule swapped the Druid's hit points for the beast's, which is why
// "HP swap" sits in the backlog entry. 2024 replaced that: the Druid keeps
// their own hit points and gains temporary ones equal to their Druid level. So
// what this module answers is which forms are legal and what transforming
// grants — not how to trade one hit point pool for another.

/** @typedef {import('./monsterStats.js').MonsterData} MonsterData */
/**
 * A `content_monster` row as these read it.
 *
 * @typedef {{
 *   id?: string,
 *   name?: string,
 *   cr?: number | string | null,
 *   size?: string | null,
 *   creature_type?: string | null,
 *   data?: (MonsterData & { action?: unknown[] | null, trait?: unknown[] | null }) | null,
 * }} MonsterForm
 */
/**
 * What `vault_state.wildShape` holds.
 *
 * @typedef {{ id?: string, name?: string, cr: number | string | null, size: string | null, ac: number | null, walkSpeed: number | null }} WildShapeRecord
 */

// Maximum Challenge Rating by Druid level. The cap starts at 1/4 and widens at
// levels 4 and 8.
//
// A Circle of the Moon Druid's Circle Forms (level 3) replace it: the cap is
// the Druid level divided by 3, rounded down (MYDND-284). From level 3 on that
// is never below the base cap (1 against 1/4, 1 against 1/2 at 4, 2 against 1
// at 8), so it replaces the base cap rather than being compared with it.
/**
 * @param {number | null | undefined} druidLevel
 * @param {{ moon?: boolean }} [options]
 * @returns {number | null}
 */
export function wildShapeCrCap(druidLevel, options = {}) {
  if (!druidLevel || druidLevel < 2) return null
  if (options.moon && druidLevel >= 3) return Math.floor(druidLevel / 3)
  if (druidLevel >= 8) return 1
  if (druidLevel >= 4) return 0.5
  return 0.25
}

/**
 * @param {number | null | undefined} cap
 * @returns {string}
 */
export function formatCrCap(cap) {
  if (cap == null) return '—'
  if (cap === 0.25) return '1/4'
  if (cap === 0.5) return '1/2'
  return String(cap)
}

// Temporary hit points the transformation grants: the Druid's level in this
// class, not the character's total level. Circle Forms triple it.
/**
 * @param {number} druidLevel
 * @param {{ moon?: boolean }} [options]
 * @returns {number}
 */
export function wildShapeTempHp(druidLevel, options = {}) {
  if (druidLevel < 2) return 0
  return options.moon && druidLevel >= 3 ? 3 * druidLevel : druidLevel
}

// Circle Forms' Armor Class: 13 plus the Druid's Wisdom modifier, when that is
// higher than the form's own. A form whose AC is unknown takes the Circle's
// number, the floor the feature promises.
/**
 * @param {number | null | undefined} formAc
 * @param {number} wisMod
 * @returns {number}
 */
export function circleFormsAc(formAc, wisMod) {
  const circle = 13 + wisMod
  return formAc == null ? circle : Math.max(formAc, circle)
}

/**
 * Whether the Druid's Wild Shape follows Circle Forms: a Circle of the Moon
 * Druid of level 3 or more. Matches "Circle of the Moon" and a bare "Moon".
 *
 * @param {readonly (string | null | undefined)[] | null | undefined} subclasses
 * @param {number} druidLevel
 * @returns {boolean}
 */
export function hasCircleForms(subclasses, druidLevel) {
  if (druidLevel < 3) return false
  return (subclasses ?? []).some(s => /^(circle of )?(the )?moon$/i.test((s ?? '').trim()))
}

/**
 * @param {{ classes?: readonly ({ name?: string | null, level?: number | null } | null)[] | null } | null | undefined} json
 * @returns {number}
 */
export function druidLevelOf(json) {
  return (json?.classes ?? []).find(c => c?.name === 'Druid')?.level ?? 0
}

// The Beast Shapes table's Known Forms column: how many Beast forms the Druid
// has learned, and Wild Shape takes no other (MYDND-408). Circle Forms raise the
// CR those forms may have, never how many there are.
/**
 * @param {number | null | undefined} druidLevel
 * @returns {number}
 */
export function knownFormsCount(druidLevel) {
  const level = druidLevel ?? 0
  if (level < 2) return 0
  if (level < 4) return 4
  return level < 8 ? 6 : 8
}

// Whether a Druid of this level may take a form that has a Fly Speed.
//
// PHB 2024 dropped 2014's swimming gate and kept the flying one. Known Forms asks
// for Beasts that "lack a Fly Speed", and the Beast Shapes table's Fly Speed
// column reads No at Druid 2 and 4, and Yes at 8. Until MYDND-400 this file said
// both gates were gone, so a Druid 2 was offered an Eagle. Circle Forms change
// the CR, the AC and the temporary hit points, never this, so a Circle of the
// Moon Druid waits for level 8 too.
/**
 * @param {number | null | undefined} druidLevel
 * @returns {boolean}
 */
export function wildShapeCanFly(druidLevel) {
  return (druidLevel ?? 0) >= 8
}

// A `speed` as 5e.tools writes it: a mode is a number or `{ number, condition }`,
// and `choose.from` names the modes a creature picks between.
/**
 * @param {MonsterData | null | undefined} data
 * @returns {boolean}
 */
function hasFlySpeed(data) {
  const speed = /** @type {Record<string, unknown>} */ (data?.speed ?? {})
  const choose = /** @type {{ from?: unknown } | null | undefined} */ (speed.choose)
  if (Array.isArray(choose?.from) && choose.from.includes('fly')) return true
  return monsterSpeeds({ speed: { fly: speed.fly } }).speeds.some(s => s !== 'fly 0 ft.')
}

// A monster row is a legal form when it is a Beast within the CR cap and, before
// Druid 8, has no Fly Speed (`wildShapeCanFly`). A swimming form has no gate.
/**
 * @param {MonsterForm | null | undefined} monster
 * @param {number | null | undefined} crCap
 * @param {boolean} canFly
 * @returns {boolean}
 */
export function isWildShapeForm(monster, crCap, canFly) {
  if (crCap == null) return false
  if ((monster?.creature_type ?? '').toLowerCase() !== 'beast') return false
  const cr = monster?.cr
  if (cr == null) return false
  if (!canFly && hasFlySpeed(monster?.data)) return false
  return Number(cr) <= crCap
}

/**
 * @template {MonsterForm & { name: string }} T
 * @param {readonly T[] | null | undefined} monsters
 * @param {number | null | undefined} crCap
 * @param {boolean} canFly
 * @returns {T[]}
 */
export function wildShapeForms(monsters, crCap, canFly) {
  return (monsters ?? [])
    .filter(m => isWildShapeForm(m, crCap, canFly))
    .sort((a, b) => (Number(a.cr) - Number(b.cr)) || a.name.localeCompare(b.name))
}

// What the sheet shows while transformed. The Druid keeps their own hit points,
// Intelligence, Wisdom and Charisma; the form supplies AC, Speed, Size and its
// own actions, which is what this pulls out of the monster payload.
/**
 * @param {MonsterForm | null | undefined} form
 */
export function activeFormStats(form) {
  if (!form) return null
  const data = form.data ?? {}
  // AC and Speed come out of `monsterStats` rather than being parsed here,
  // because the encounter tracker reads the same payload and the 5e.tools AC
  // shape is irregular enough that two readings of it would drift.
  //
  // `walkSpeed` is pulled out separately from the display list because the
  // sheet's Speed is a single number. A form with no walk speed at all (a
  // shark) leaves it null and the Druid's own Speed stands — see
  // `wildShapeOverrides`.
  const { speeds, walkSpeed } = monsterSpeeds(data)
  return {
    ac: monsterAc(data),
    speeds,
    walkSpeed,
    size: form.size ?? null,
    actions: data.action ?? [],
    traits: data.trait ?? [],
  }
}

// What gets written to `vault_state.wildShape`.
//
// The sheet derivation has no monster catalog — it is handed a character row and
// nothing else — so the numbers the sheet has to show while transformed travel
// with the record rather than being looked up again. `id` and `name` still
// identify the creature for the panel, which does have the catalog and uses it
// for traits and actions.
/**
 * @param {MonsterForm} form
 * @returns {WildShapeRecord}
 */
export function wildShapeFormRecord(form) {
  const stats = activeFormStats(form)
  return {
    id: form.id,
    name: form.name,
    cr: form.cr ?? null,
    size: form.size ?? null,
    ac: stats?.ac ?? null,
    walkSpeed: stats?.walkSpeed ?? null,
  }
}

// The AC and Speed a transformed Druid uses, or null when they use their own.
//
// Everything is optional on the way out: a form recorded before this carried AC
// and Speed has neither, and the honest answer there is to leave the Druid's own
// numbers alone rather than show a zero.
/**
 * @param {{ wildShape?: Partial<WildShapeRecord> | null } | null | undefined} vaultState
 * @returns {{ ac: number | null, walkSpeed: number | null } | null}
 */
export function wildShapeOverrides(vaultState) {
  const form = vaultState?.wildShape
  if (!form) return null
  if (form.ac == null && form.walkSpeed == null) return null
  return { ac: form.ac ?? null, walkSpeed: form.walkSpeed ?? null }
}
