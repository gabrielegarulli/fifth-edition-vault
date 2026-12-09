// @ts-check
// D&D Beyond v5 character profile, inventory, defences, speeds, proficiencies,
// feats, hit dice, and currency readers. Re-exported by name from
// `../ddbDerive.js`.

import {
  SPELLCASTING_STAT_ID,
  STAT_IDS,
  STAT_TO_ABILITY_KEY,
  className,
  classRows,
  flattenModifiers,
  listOf,
  modifiersBySource,
} from './modifiers.js'
import {
  getAbilityModifier,
  getAbilityScore,
  getSpeed,
} from './combat.js'

/**
 * @typedef {import('./modifiers.js').DdbItem} DdbItem
 * @typedef {import('./modifiers.js').DdbModifier} DdbModifier
 * @typedef {import('./modifiers.js').DdbPayload} DdbPayload
 * @typedef {import('./modifiers.js').DdbRow} DdbRow
 * @typedef {import('./modifiers.js').PayloadArg} PayloadArg
 */

/**
 * The D&D Beyond payload for a row, wherever it lives.
 *
 * An imported row keeps it at `json.data`. A row VAULT-46 has converted to a
 * Vault Character has a Vault-shaped `json`, and the original is parked under
 * `json.ddbImport.payload` — so the carried inventory a player spent a campaign
 * accumulating is still readable after the conversion rather than disappearing
 * with the shape change.
 *
 * `deriveCharacterSheet` never reaches here for a converted row: it branches on
 * `source` and a converted row takes the Vault adapter. This is for the surfaces
 * that read the payload directly, which today means the Items tab.
 *
 * @param {DdbRow | null | undefined} charRow
 * @returns {DdbPayload}
 */
export function getPayload(charRow) {
  return charRow?.json?.data ?? charRow?.json?.ddbImport?.payload?.data ?? {}
}

// `||`, not `??`: an empty name or species is no name, and falls back.
/**
 * @param {PayloadArg} payload
 * @returns {string}
 */
export function getName(payload) {
  return payload?.name || 'Unknown'
}

/**
 * @param {PayloadArg} payload
 * @returns {string | null}
 */
export function getAvatarUrl(payload) {
  return payload?.decorations?.avatarUrl ?? payload?.avatarUrl ?? null
}

/**
 * @param {PayloadArg} payload
 * @returns {string | null}
 */
export function getBackdropUrl(payload) {
  const decorations = payload?.decorations
  return decorations?.largeBackdropAvatarUrl ?? decorations?.defaultBackdrop?.largeBackdropAvatarUrl ?? null
}

/**
 * @param {PayloadArg} payload
 * @returns {string | null}
 */
export function getRace(payload) {
  const r = payload?.race
  return r?.fullName || r?.definition?.name || null
}

// Each class with its subclass (VAULT-257), which the sheet's class line is the
// only place to show — `Bard (College of Lore) 13`, as `vaultFormatClasses`
// writes a Vault character's and my-dnd-vault's `charsheet` fence publishes it.
/** @param {PayloadArg} payload */
export function getClasses(payload) {
  return classRows(payload)
    .filter((c) => (c.level ?? 0) > 0)
    .map((c) => ({ name: className(c) || 'Class', subclass: c.subclassDefinition?.name || null, level: c.level }))
}

/**
 * @param {PayloadArg} payload
 * @returns {string}
 */
export function formatClasses(payload) {
  return getClasses(payload)
    .map((c) => (c.subclass ? `${c.name} (${c.subclass}) ${c.level}` : `${c.name} ${c.level}`))
    .join(' / ') || '—'
}

/**
 * @param {PayloadArg} payload
 * @param {string} name
 * @returns {boolean}
 */
export function hasClass(payload, name) {
  const want = name.toLowerCase()
  return classRows(payload).some((c) => className(c).toLowerCase() === want && (c.level ?? 0) > 0)
}

/**
 * @param {PayloadArg} payload
 * @returns {number}
 */
export function getSpellcastingMod(payload) {
  for (const cls of classRows(payload)) {
    const statId = SPELLCASTING_STAT_ID[className(cls).toLowerCase()]
    if (statId) return getAbilityModifier(getAbilityScore(payload, statId))
  }
  return getAbilityModifier(getAbilityScore(payload, STAT_IDS.DEX))
}

/**
 * @param {PayloadArg} payload
 * @returns {string | null}
 */
export function getSpellcastingAbility(payload) {
  for (const cls of classRows(payload)) {
    const name = className(cls).toLowerCase()
    const statId = SPELLCASTING_STAT_ID[name]
    if (statId) return STAT_TO_ABILITY_KEY[statId] ?? null
  }
  return null
}

/**
 * @param {PayloadArg} payload
 * @returns {readonly (DdbItem | null)[]}
 */
export function getInventory(payload) {
  return listOf(payload?.inventory)
}

/** @type {Record<string, string>} */
const DAMAGE_SUBTYPE_TO_SLUG = {
  'acid-damage': 'acid',
  'bludgeoning-damage': 'bludgeoning',
  'cold-damage': 'cold',
  'fire-damage': 'fire',
  'force-damage': 'force',
  'lightning-damage': 'lightning',
  'necrotic-damage': 'necrotic',
  'piercing-damage': 'piercing',
  'poison-damage': 'poison',
  'psychic-damage': 'psychic',
  'radiant-damage': 'radiant',
  'slashing-damage': 'slashing',
  'thunder-damage': 'thunder',
  'bludgeoning-damage-from-non-magical-attacks': 'bludgeoning',
  'piercing-damage-from-non-magical-attacks': 'piercing',
  'slashing-damage-from-non-magical-attacks': 'slashing',
  'bludgeoning-damage-from-non-magical-attacks-that-arent-silvered': 'bludgeoning',
  'piercing-damage-from-non-magical-attacks-that-arent-silvered': 'piercing',
  'slashing-damage-from-non-magical-attacks-that-arent-silvered': 'slashing',
}

// Some grants — magic items in particular — carry the bare damage type as
// their subType (`cold`, not `cold-damage`). Each is its own slug (VAULT-247).
for (const slug of ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
  'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']) {
  DAMAGE_SUBTYPE_TO_SLUG[slug] = slug
}

const CONDITION_SLUGS = new Set([
  'blinded', 'charmed', 'deafened', 'exhaustion', 'frightened',
  'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified',
  'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
])

/**
 * Returns Defense Grant entries derived from DDB modifiers (resistance/immunity/vulnerability/condition_immunity).
 *
 * @param {PayloadArg} payload
 * @returns {{ type: string, value: string }[]}
 */
export function getDamageDefenses(payload) {
  /** @type {{ type: string, value: string }[]} */
  const grants = []
  const seen = new Set()
  for (const m of flattenModifiers(payload)) {
    if (!m) continue
    const type = String(m.type ?? '').toLowerCase()
    const subType = String(m.subType ?? '').toLowerCase()
    if (type !== 'resistance' && type !== 'immunity' && type !== 'vulnerability') continue
    const dmgSlug = DAMAGE_SUBTYPE_TO_SLUG[subType]
    if (dmgSlug) {
      const key = `${type}:${dmgSlug}`
      if (!seen.has(key)) { seen.add(key); grants.push({ type, value: dmgSlug }) }
      continue
    }
    if (type === 'immunity' && CONDITION_SLUGS.has(subType)) {
      const key = `condition_immunity:${subType}`
      if (!seen.has(key)) { seen.add(key); grants.push({ type: 'condition_immunity', value: subType }) }
    }
  }
  return grants
}

// ---------------------------------------------------------------------------
// VAULT-261. Five readers my-dnd-vault's `src/characterModel/model/ddb/derive.ts` and `defenses.ts`
// had and this file did not, moved here so the plugin calls one copy (its
// MYDND-140). Not wired into `deriveCharacterSheet`: the web app's panels read
// a DDB character their own way, and changing that is a change of its own.
//
// Each reads `modifiersInForce` and skips the bonus/custom list (bucket `null`),
// as the plugin's `modifierBuckets` did: a custom modifier names no source.
// ---------------------------------------------------------------------------

/**
 * Hit dice per class, as `13d8`, labelled with the class. A class with no `hitDice` has none.
 *
 * @param {PayloadArg} payload
 * @returns {{ label: string, formula: string }[]}
 */
export function getHitDice(payload) {
  return classRows(payload)
    .filter(c => (c.level ?? 0) > 0 && c.definition?.hitDice)
    .map(c => ({ label: className(c) || 'Class', formula: `${c.level}d${c.definition?.hitDice}` }))
}

/** @type {Readonly<Record<string, 'walk' | 'fly' | 'swim' | 'climb' | 'burrow'>>} */
const SPEED_MODES = { walking: 'walk', flying: 'fly', swimming: 'swim', climbing: 'climb', burrowing: 'burrow' }

/**
 * Every movement mode in feet: the species' `weightSpeeds.normal`, raised by any
 * `set-innate-speed` modifier — a fly speed from a magic item or a feat. `walk`
 * is `getSpeed`'s unless one is passed, so it matches the sheet's speed exactly.
 *
 * @param {PayloadArg} payload
 * @param {number | null} [walk]
 * @returns {Record<string, number>}
 */
export function getSpeeds(payload, walk = getSpeed(payload)) {
  /** @type {Record<string, number>} */
  const out = {}
  const normal = payload?.race?.weightSpeeds?.normal ?? {}
  for (const mode of /** @type {const} */ (['walk', 'fly', 'swim', 'climb', 'burrow'])) {
    const v = Number(normal?.[mode])
    if (Number.isFinite(v) && v > 0) out[mode] = v
  }
  if (typeof walk === 'number' && walk > 0) out.walk = walk
  for (const [, m] of modifiersBySource(payload)) {
    if (String(m?.type ?? '').toLowerCase() !== 'set-innate-speed') continue
    const mode = SPEED_MODES[String(m?.subType ?? '').toLowerCase().replace(/^innate-speed-/, '')]
    const v = Number(m?.value)
    if (mode && Number.isFinite(v) && v > (out[mode] ?? 0)) out[mode] = v
  }
  return out
}

// D&D Beyond's own word on what a proficiency is, measured on the 25 public
// Disposable Heroes payloads (2026-11-03). Skills and saves are the sheet's
// already and are left out; `null` is a save or an unmade `choose-…`.
/** @type {Readonly<Record<number, 'armor' | 'weapons' | 'tools' | 'skill'>>} */
const PROFICIENCY_ENTITY = {
  174869515: 'armor',
  660121713: 'weapons', // a category: simple-weapons, martial-weapons, firearms
  1782728300: 'weapons', // one weapon: longsword, crossbow-hand, pump-shotgun
  2103445194: 'tools',
  1958004211: 'skill',
}

const PROFICIENCY_SKILLS = new Set([
  'acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history',
  'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
  'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival',
])

// The fallback for a modifier with no `entityTypeId`: the 2014 and 2024 weapon
// tables in D&D Beyond's slug spelling. Before VAULT-261 this was the only rule,
// and it filed a Gunslinger's firearms as tools.
const WEAPON_SLUGS = new Set([
  'club', 'dagger', 'greatclub', 'handaxe', 'javelin', 'light-hammer', 'mace', 'quarterstaff',
  'sickle', 'spear', 'dart', 'crossbow-light', 'light-crossbow', 'shortbow', 'sling',
  'battleaxe', 'flail', 'glaive', 'greataxe', 'greatsword', 'halberd', 'lance', 'longsword',
  'maul', 'morningstar', 'pike', 'rapier', 'scimitar', 'shortsword', 'trident', 'war-pick',
  'warhammer', 'whip', 'blowgun', 'crossbow-hand', 'hand-crossbow', 'crossbow-heavy',
  'heavy-crossbow', 'longbow', 'musket', 'pistol', 'net',
])

/**
 * @param {DdbModifier | null} m
 * @param {string} sub
 * @returns {'armor' | 'weapons' | 'tools' | 'skill'}
 */
function proficiencyKind(m, sub) {
  const byEntity = m?.entityTypeId != null ? PROFICIENCY_ENTITY[m.entityTypeId] : undefined
  if (byEntity) return byEntity
  if (PROFICIENCY_SKILLS.has(sub) || sub.endsWith('-saving-throws')) return 'skill'
  if (sub.endsWith('-armor') || sub === 'shields') return 'armor'
  if (sub.endsWith('-weapons') || WEAPON_SLUGS.has(sub)) return 'weapons'
  return 'tools'
}

/** @param {string} slug */
const titled = slug => slug.split('-').map(w => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ')

/**
 * Armour, weapons, tools and languages, labelled as D&D Beyond labels them
 * (`friendlySubtypeName`) and sorted. Skills and saving throws are left out:
 * `getSkills` and `getSaves` have them.
 *
 * @param {PayloadArg} payload
 */
export function getProficiencies(payload) {
  /** @type {{ armor: string[], weapons: string[], tools: string[], languages: string[] }} */
  const out = { armor: [], weapons: [], tools: [], languages: [] }
  /**
   * @param {string[]} list
   * @param {string} label
   */
  const add = (list, label) => {
    if (label && !list.includes(label)) list.push(label)
  }
  for (const [, m] of modifiersBySource(payload)) {
    const type = String(m?.type ?? '').toLowerCase()
    const sub = String(m?.subType ?? '').toLowerCase()
    if (!sub || sub.startsWith('choose-')) continue
    const label = String(m?.friendlySubtypeName ?? '').trim() || titled(sub)
    if (type === 'language') {
      add(out.languages, label)
      continue
    }
    if (type !== 'proficiency') continue
    const kind = proficiencyKind(m, sub)
    if (kind !== 'skill') add(out[kind], label)
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.localeCompare(b))
  return out
}

/**
 * The names of the feats taken, deduplicated case-insensitively and sorted:
 * D&D Beyond repeats an entry across its own buckets, and a list whose order
 * moved shows as a diff wherever it is written down. **Names only** — what a
 * feat does is its catalog row's, and an ASI must not be read off this.
 *
 * @param {PayloadArg} payload
 * @returns {string[]}
 */
export function getFeats(payload) {
  const seen = new Set()
  /** @type {string[]} */
  const out = []
  for (const entry of listOf(payload?.feats)) {
    const name = entry?.definition?.name
    if (typeof name !== 'string' || name.trim() === '') continue
    const trimmed = name.trim()
    if (seen.has(trimmed.toLowerCase())) continue
    seen.add(trimmed.toLowerCase())
    out.push(trimmed)
  }
  return out.sort((a, b) => a.localeCompare(b))
}

/**
 * The D&D Beyond purse, every denomination floored at 0.
 *
 * @param {PayloadArg} payload
 * @returns {{ pp: number, gp: number, ep: number, sp: number, cp: number }}
 */
export function getCurrency(payload) {
  const c = payload?.currencies
  /** @param {unknown} v */
  const n = v => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0)
  return { pp: n(c?.pp), gp: n(c?.gp), ep: n(c?.ep), sp: n(c?.sp), cp: n(c?.cp) }
}
