// @ts-check
// One combatant shape, shared by the Vault's encounter tracker and the Owlbear
// extension's initiative tracker.
//
// VAULT-4 asked whether a combatant is fundamentally a token, a character, or a
// third thing. It is the third thing, and the other two both fail on a case the
// apps already support:
//
//   * Not a token. A token belongs to one Owlbear scene and does not survive a
//     scene change, and plenty of combatants never have one — the Vault's
//     `AddCombatantBar` lets the GM type in a bare name.
//   * Not a character. Monsters are not characters, and neither are the ad-hoc
//     rows.
//
// So a combatant is its own row that *points at* whatever it happens to have:
// maybe a `characterId`, maybe a `monsterId`, maybe a `tokenId`, maybe none of
// them. Neither app loses a field it had before.
//
// Pure, like `initiative.js` next door: the rules live here, the storage and the
// subscription live in the apps.

/** @typedef {'pc' | 'monster' | 'other'} CombatantKind */

/** @type {readonly CombatantKind[]} */
import { toTimers } from './encounterTimers.js'

export const COMBATANT_KINDS = ['pc', 'monster', 'other']

/**
 * @param {unknown} value
 * @returns {value is CombatantKind}
 */
const isCombatantKind = value => COMBATANT_KINDS.some(kind => kind === value)

/**
 * A monster's legendary actions and resistances: how many it has, how many in
 * its lair, and how many are spent. `actionsBefore` is what was spent before its
 * turn gave the actions back, for a turn that goes back.
 *
 * @typedef {{
 *   actions: number, lairActions: number, resistances: number, lairResistances: number,
 *   lair: boolean, actionsUsed: number, actionsBefore: number, resistancesUsed: number,
 * }} LegendaryPools
 */

/**
 * What `makeCombatant` accepts: anything either app builds, every field loose.
 *
 * @typedef {{
 *   id?: unknown, name?: unknown, kind?: unknown,
 *   characterId?: unknown, monsterId?: unknown, tokenId?: unknown,
 *   scaledCr?: unknown,
 *   initiative?: unknown, dexMod?: unknown, hp?: unknown, maxHp?: unknown, tempHp?: unknown, ac?: unknown,
 *   conditions?: unknown, concentration?: unknown, surprised?: unknown, timers?: unknown, legendary?: unknown,
 *   tokenUrl?: unknown, imageUrl?: unknown, avatarUrl?: unknown,
 * }} CombatantInput
 */

/**
 * The one shape, every field present.
 *
 * @typedef {{
 *   id: string, name: string, kind: CombatantKind,
 *   characterId: string | null, monsterId: string | null, tokenId: string | null,
 *   scaledCr: number | null,
 *   initiative: number | null, dexMod: number, hp: number, maxHp: number, tempHp: number, ac: number | null,
 *   conditions: string[], concentration: string | null, surprised: boolean,
 *   timers: import('./encounterTimers.js').EncounterTimer[], legendary: LegendaryPools | null,
 *   imageUrl: string | null,
 * }} Combatant
 */

// The encounter's own shape. The Vault called the pointer `turnIndex` and the
// extension called it `activeIndex`; `turnIndex` wins because
// `initiative.js` — the pure rules both apps already share — speaks it.
/** @type {{ combatants: Combatant[], turnIndex: number, round: number, started: boolean }} */
export const EMPTY_ENCOUNTER = { combatants: [], turnIndex: 0, round: 1, started: false }

/**
 * @param {unknown} value
 * @param {number} [fallback]
 * @returns {number}
 */
function toNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function toOptionalNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function toId(value) {
  return value === null || value === undefined || value === '' ? null : String(value)
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function toOptionalText(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function toConditions(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  /** @type {string[]} */
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

/**
 * @param {unknown} value
 * @returns {LegendaryPools | null}
 */
function toLegendary(value) {
  if (!value || typeof value !== 'object') return null
  const raw = /** @type {Record<string, unknown>} */ (value)
  /** @param {string} key */
  const count = key => Math.max(0, Math.floor(toNumber(raw[key], 0)))
  const actions = count('actions')
  const resistances = count('resistances')
  if (actions === 0 && resistances === 0) return null
  return {
    actions,
    lairActions: count('lairActions') || actions,
    resistances,
    lairResistances: count('lairResistances') || resistances,
    lair: raw.lair === true,
    actionsUsed: count('actionsUsed'),
    actionsBefore: count('actionsBefore'),
    resistancesUsed: count('resistancesUsed'),
  }
}

// Normalise anything either app builds — a party member, a bestiary row, a
// dragged token, a typed name — into the one shape.
//
// Every field is present on the result even when it is null, because this
// object is written to `campaign_encounter.combatants` as jsonb and read back by
// two apps: a key that is sometimes absent is a key both of them have to guard.
/**
 * @param {CombatantInput} [input]
 * @returns {Combatant}
 */
export function makeCombatant(input = {}) {
  const kind = isCombatantKind(input.kind) ? input.kind : 'other'
  const maxHp = Math.max(0, toNumber(input.maxHp, 0))
  return {
    id: toId(input.id) ?? `c:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    name: String(input.name ?? '').trim() || 'Unnamed',
    kind,

    // What this combatant points at. All three are optional and independent —
    // a party member's token gets linked later, a monster may never have one.
    characterId: toId(input.characterId),
    monsterId: toId(input.monsterId),
    tokenId: toId(input.tokenId),
    scaledCr: toOptionalNumber(input.scaledCr),

    initiative: toOptionalNumber(input.initiative),
    dexMod: toNumber(input.dexMod, 0),
    hp: Math.max(0, toNumber(input.hp, 0)),
    maxHp,
    tempHp: Math.max(0, toNumber(input.tempHp, 0)),
    ac: toOptionalNumber(input.ac),
    conditions: toConditions(input.conditions),
    concentration: toOptionalText(input.concentration),
    // Surprised when the fight broke out: Disadvantage on Initiative, and
    // nothing else in 2024, so it is a flag on the row and not a condition.
    surprised: input.surprised === true,
    timers: toTimers(input.timers),
    legendary: toLegendary(input.legendary),

    // The Vault carried `avatarUrl` (a portrait) and the extension carried
    // `tokenUrl` (the art on the map). One picture is all an initiative row
    // shows, so they collapse — and the token wins when both are known, because
    // what is on the table is what the order should look like.
    imageUrl: toId(input.tokenUrl) ?? toId(input.imageUrl) ?? toId(input.avatarUrl),
  }
}

// "Is this the same creature?" — the question both apps ask before adding.
//
// A token or a character is a *thing in the world*, so two rows pointing at one
// are a duplicate. A monster deliberately is not: four goblins off one bestiary
// row are four combatants, and deduplicating by `monsterId` would collapse the
// encounter to one of each.
/**
 * @param {Pick<Combatant, 'id' | 'tokenId' | 'characterId'> | null | undefined} combatant
 * @returns {string}
 */
export function combatantKey(combatant) {
  if (!combatant) return ''
  if (combatant.tokenId) return `token:${combatant.tokenId}`
  if (combatant.characterId) return `pc:${combatant.characterId}`
  return `id:${combatant.id}`
}

// Adding a list without creating duplicates, keeping the ones already there.
// The extension's context menu and the Vault's party chips both need this.
/**
 * @param {readonly Combatant[] | null | undefined} combatants
 * @param {Iterable<CombatantInput> | null | undefined} incoming
 * @returns {readonly Combatant[]}
 */
export function addCombatants(combatants, incoming) {
  const seen = new Set((combatants ?? []).map(combatantKey))
  const added = []
  for (const raw of incoming ?? []) {
    const combatant = makeCombatant(raw)
    const key = combatantKey(combatant)
    if (seen.has(key)) continue
    seen.add(key)
    added.push(combatant)
  }
  return added.length === 0 ? (combatants ?? []) : [...(combatants ?? []), ...added]
}

// How hurt something looks from across the table, without giving away the
// number. `unknown` is honest rather than a guess: an ad-hoc row and a token
// dragged in from the map both start with no maximum.
/**
 * @param {{ hp?: unknown, maxHp?: unknown } | null | undefined} combatant
 * @returns {'unknown' | 'down' | 'bloodied' | 'hurt' | 'unharmed'}
 */
export function healthState(combatant) {
  const max = toNumber(combatant?.maxHp, 0)
  if (max <= 0) return 'unknown'
  const hp = toNumber(combatant?.hp, 0)
  if (hp <= 0) return 'down'
  if (hp * 2 <= max) return 'bloodied'
  if (hp < max) return 'hurt'
  return 'unharmed'
}

// The projection the players get.
//
// Exact hit points, AC and the initiative modifier are the GM's to give away, so
// a monster's are replaced by the coarse `health` above. A player character's
// are not secret — everyone at a real table calls their own hit points out — so
// those come through intact, and the players' own rows stay useful.
//
// This is a *display* choice, not a security boundary. There is no Supabase
// Auth here, so RLS cannot tell a GM from a player and the whole row is
// readable by anyone with the key. Nothing that must stay hidden belongs in an
// encounter, the same way it does not belong in a `campaign_note`.
/** @param {CombatantInput} combatant */
export function publicCombatant(combatant) {
  const c = makeCombatant(combatant)
  const shared = {
    id: c.id,
    name: c.name,
    kind: c.kind,
    initiative: c.initiative,
    imageUrl: c.imageUrl,
    health: healthState(c),
  }
  if (c.kind !== 'pc') return shared
  return { ...shared, hp: c.hp, maxHp: c.maxHp, tempHp: c.tempHp, ac: c.ac }
}
