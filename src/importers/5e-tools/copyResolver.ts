/**
 * Resolves 5etools `_copy` inheritance (MYDND-291).
 *
 * A record with `_copy: { name, source, _mod, _preserve }` is the base record
 * plus its own fields plus the `_mod` edits. 1,145 monsters in 5etools'
 * bestiary are written this way, 981 of them copying a base from another
 * book's file. Without this a copy imports as its own few fields: a name and
 * no statblock.
 *
 * Follows 5etools' `DataUtil.generic._doMergeCopy`:
 * - the copy's own fields win; a field it sets to `null` is removed;
 * - bookkeeping fields (`page`, `srd`, `srd52`, `reprintedAs`, …) are
 *   inherited only when `_preserve` names them (or `*`);
 * - then each `_mod` is applied. The modes are the eleven 5etools' data uses,
 *   plus the bare `"remove"`; any other is ignored.
 *
 * A base that was not loaded, or a chain that loops, resolves to `null`: the
 * caller skips the record and counts it rather than write half a statblock.
 *
 * Pure: no Obsidian, no vault.
 */
import { proficiencyBonus } from './helpers/monsterHelpers'
import type { IndexedKey, RecordIndex } from './recordIndex'
import type { FiveEToolsRecord } from './types'

/** Inherited from the base only when `_preserve` names them. */
const REQUIRES_PRESERVE = new Set([
  'page',
  'otherSources',
  'referenceSources',
  'srd',
  'srd52',
  'basicRules',
  'basicRules2024',
  'reprintedAs',
  'hasFluff',
  'hasFluffImages',
  'hasToken',
  '_versions',
  'altArt',
  'soundClip',
  'variant',
  'dragonCastingColor',
  'familiar',
])

/** The props a `*` text replacement reaches: a statblock's prose, or `entries`. */
const TEXT_PROPS = [
  'entries',
  'trait',
  'action',
  'bonus',
  'reaction',
  'legendary',
  'mythic',
  'variant',
  'spellcasting',
  'actionHeader',
  'bonusHeader',
  'reactionHeader',
  'legendaryHeader',
  'mythicHeader',
]

/** Inside a prop, where a text replacement descends (`null` is a bare string). */
const DEFAULT_TEXT_PATHS: readonly (string | null)[] = [null, 'entries', 'headerEntries', 'footerEntries', 'items', 'entry']

const SKILL_ABILITY: Readonly<Record<string, string>> = {
  acrobatics: 'dex',
  'animal handling': 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  'sleight of hand': 'dex',
  stealth: 'dex',
  survival: 'wis',
}

/** Spell-list keys that hold `{ <frequency>: string[] }` rather than an array. */
const FREQUENCY_KEYS = ['daily', 'rest', 'restLong', 'weekly', 'monthly', 'yearly', 'recharge', 'legendary', 'charges'] as const

type Json = Record<string, unknown>

/** Resolves records against one import's index, caching each result. */
export class CopyResolver {
  private readonly cache = new Map<FiveEToolsRecord, FiveEToolsRecord | null>()

  constructor(private readonly index: RecordIndex) {}

  /**
   * The record with its `_copy` applied, the record itself when it has none,
   * or `null` when the base is missing or the chain loops.
   *
   * @param record A loaded record.
   * @param key The array the record came from.
   */
  resolve(record: FiveEToolsRecord, key: IndexedKey): FiveEToolsRecord | null {
    return this.resolveWith(record, key, new Set())
  }

  private resolveWith(record: FiveEToolsRecord, key: IndexedKey, stack: Set<FiveEToolsRecord>): FiveEToolsRecord | null {
    const copy = record._copy
    if (!copy || typeof copy !== 'object') return record
    const cached = this.cache.get(record)
    if (cached !== undefined) return cached
    if (stack.has(record)) return null

    const base = this.index.findBase(key, copy as Json)
    stack.add(record)
    const resolvedBase = base ? this.resolveWith(base, key, stack) : null
    stack.delete(record)

    const result = resolvedBase ? mergeCopy(resolvedBase, record) : null
    this.cache.set(record, result)
    return result
  }
}

/**
 * Merges a copy onto its (already resolved) base and applies its `_mod`.
 *
 * @param base The resolved base record; not modified.
 * @param copy The copying record; not modified.
 * @returns A new record.
 */
export function mergeCopy(base: FiveEToolsRecord, copy: FiveEToolsRecord): FiveEToolsRecord {
  const meta = (copy._copy ?? {}) as Json
  const preserve = (meta._preserve && typeof meta._preserve === 'object' ? meta._preserve : {}) as Json
  const result: Json = {}
  for (const [key, value] of Object.entries(copy)) {
    if (key === '_copy' || value === null) continue
    result[key] = clone(value)
  }
  for (const [key, value] of Object.entries(base)) {
    if (key === '_copy' || Object.prototype.hasOwnProperty.call(copy, key)) continue
    if (REQUIRES_PRESERVE.has(key) && !preserve['*'] && !preserve[key]) continue
    result[key] = clone(value)
  }
  if (meta._mod && typeof meta._mod === 'object') applyMods(result, meta._mod as Json)
  return result as FiveEToolsRecord
}

/**
 * Applies a `_mod` object: `{ <prop>: mod | mod[] }`, where `<prop>` is a
 * property, `*` (every text prop) or `_` (the record as a whole).
 */
function applyMods(record: Json, mods: Json): void {
  for (const [prop, value] of Object.entries(mods)) {
    if (!isSafePath(prop)) continue
    for (const mod of Array.isArray(value) ? value : [value]) {
      if (mod === 'remove') {
        // By path too: `"inherits.srd52": "remove"` on a magic variant.
        const at = objectAt(record, prop)
        if (at) delete at.node[at.last]
        continue
      }
      if (!mod || typeof mod !== 'object') continue
      applyMod(record, prop, mod as Json)
    }
  }
}

/**
 * Names that lead off a record onto what every object shares. The file is
 * anybody's: `"__proto__.x"` would set `x` on all of them (MYDND-466).
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const isSafePath = (path: string): boolean => !path.split('.').some(part => UNSAFE_KEYS.has(part))

/** The object a dotted path's last name is on, or `null` when the path leads nowhere. */
function objectAt(record: Json, path: string): { node: Json; last: string } | null {
  const parts = path.split('.')
  const last = parts.pop() ?? ''
  let node: Json = record
  for (const part of parts) {
    const next = node[part]
    if (!next || typeof next !== 'object' || Array.isArray(next)) return null
    node = next as Json
  }
  return { node, last }
}

function applyMod(record: Json, prop: string, mod: Json): void {
  // A magic variant edits its `inherits` by path: `"inherits.entries"`
  // (MYDND-333). `setProp` already follows a path; the rest apply to the
  // object the path leads to, and to nothing when it leads nowhere.
  if (prop.includes('.') && mod.mode !== 'setProp') {
    const at = objectAt(record, prop)
    if (at) applyMod(at.node, at.last, mod)
    return
  }
  switch (mod.mode) {
    case 'replaceTxt':
      for (const target of prop === '*' ? TEXT_PROPS : [prop]) {
        if (record[target] !== undefined) record[target] = replaceText(record[target], mod)
      }
      return
    case 'setProp':
      setPath(record, typeof mod.prop === 'string' ? mod.prop : prop, mod.value)
      return
    case 'addSkills':
      addSkills(record, mod.skills)
      return
    case 'addSpells':
    case 'removeSpells':
    case 'replaceSpells':
      editSpells(record, mod)
      return
  }
  if (prop === '*' || prop === '_') return
  const array = [...asArray(record[prop])]
  const items = listOf(mod.items).map(clone)
  switch (mod.mode) {
    case 'appendArr':
      record[prop] = [...array, ...items]
      return
    case 'prependArr':
      record[prop] = [...items, ...array]
      return
    case 'appendIfNotExistsArr':
      record[prop] = [...array, ...items.filter(item => !array.some(existing => sameValue(existing, item)))]
      return
    case 'insertArr': {
      const at = typeof mod.index === 'number' ? mod.index : array.length
      array.splice(at, 0, ...items)
      record[prop] = array
      return
    }
    case 'removeArr': {
      const names = listOf(mod.names)
      const removed = listOf(mod.items)
      record[prop] = array.filter(item => !names.some(name => matchesName(item, name)) && !removed.some(other => sameValue(item, other)))
      return
    }
    case 'replaceArr': {
      const at = findReplaceIndex(array, mod.replace)
      if (at < 0) return
      array.splice(at, 1, ...items)
      record[prop] = array
    }
  }
}

/**
 * `replaceTxt`: a regex replace over the strings of a prop, descending only
 * into `mod.props` (default: bare strings, `entries`, `headerEntries`,
 * `footerEntries`, `items`, `entry`) — so names and spell lists are untouched.
 */
function replaceText(value: unknown, mod: Json): unknown {
  if (typeof mod.replace !== 'string') return value
  const flags = `g${typeof mod.flags === 'string' ? mod.flags.replace(/g/g, '') : ''}`
  let pattern: RegExp
  try {
    pattern = new RegExp(mod.replace, flags)
  } catch {
    return value
  }
  const replacement = typeof mod.with === 'string' ? mod.with : ''
  const paths = Array.isArray(mod.props) ? mod.props as (string | null)[] : DEFAULT_TEXT_PATHS
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') return paths.includes(null) ? node.replace(pattern, replacement) : node
    if (Array.isArray(node)) return node.map(walk)
    if (!node || typeof node !== 'object') return node
    const object = { ...(node as Json) }
    for (const path of paths) {
      if (path !== null && object[path] !== undefined) object[path] = walk(object[path])
    }
    return object
  }
  return walk(value)
}

/** `setProp`: sets a dotted path; `null` removes it. */
function setPath(record: Json, path: string, value: unknown): void {
  // `mod.prop` names its own path, which `applyMods` has not seen.
  if (!isSafePath(path)) return
  const parts = path.split('.')
  let node: Json = record
  for (const part of parts.slice(0, -1)) {
    if (!node[part] || typeof node[part] !== 'object') node[part] = {}
    node = node[part] as Json
  }
  const last = parts[parts.length - 1]
  if (value === null) delete node[last]
  else node[last] = clone(value)
}

/**
 * `addSkills`: `{ <skill>: 1 | 2 }` — proficiency or expertise — written as
 * the bonus the statblock shows, keeping a higher bonus already there.
 */
function addSkills(record: Json, skills: unknown): void {
  if (!skills || typeof skills !== 'object') return
  const current = record.skill && typeof record.skill === 'object' ? { ...(record.skill as Json) } : {}
  const pb = proficiencyBonus(record.cr)
  for (const [skill, level] of Object.entries(skills as Json)) {
    const ability = SKILL_ABILITY[skill.toLowerCase()]
    const score = ability ? record[ability] : undefined
    if (typeof score !== 'number' || typeof level !== 'number') continue
    const bonus = Math.floor((score - 10) / 2) + pb * level
    const existing = Number.parseInt(String(current[skill] ?? ''), 10)
    if (Number.isFinite(existing) && existing >= bonus) continue
    current[skill] = bonus >= 0 ? `+${bonus}` : String(bonus)
  }
  record.skill = current
}

/**
 * `addSpells` / `removeSpells` / `replaceSpells` on the first spellcasting
 * block: leveled `spells`, `will`, `ritual`, and the per-frequency lists.
 */
function editSpells(record: Json, mod: Json): void {
  const blocks = [...asArray(record.spellcasting)]
  if (!blocks.length) return
  const block = clone(blocks[0]) as Json
  blocks[0] = block
  record.spellcasting = blocks

  const edit = (list: unknown, change: unknown): unknown[] => {
    const current = asArray(list)
    const changes = asArray(change)
    if (mod.mode === 'addSpells') return [...current, ...changes]
    if (mod.mode === 'removeSpells') return current.filter(spell => !changes.includes(spell))
    const swaps = changes.filter((entry): entry is Json => Boolean(entry && typeof entry === 'object'))
    return current.flatMap(spell => {
      const swap = swaps.find(entry => entry && entry.replace === spell)
      if (!swap) return [spell]
      return listOf(swap.with)
    })
  }

  if (mod.spells && typeof mod.spells === 'object') {
    const levels = { ...(block.spells && typeof block.spells === 'object' ? block.spells as Json : {}) }
    for (const [level, change] of Object.entries(mod.spells as Json)) {
      const slot = { ...(levels[level] && typeof levels[level] === 'object' ? levels[level] as Json : { spells: [] }) }
      if (mod.mode === 'addSpells' && change && typeof change === 'object' && !Array.isArray(change)) {
        const add = change as Json
        if (typeof add.slots === 'number') slot.slots = add.slots
        if (typeof add.lower === 'number') slot.lower = add.lower
        slot.spells = edit(slot.spells, add.spells)
      } else {
        slot.spells = edit(slot.spells, change)
      }
      levels[level] = slot
    }
    block.spells = levels
  }
  for (const key of ['will', 'ritual'] as const) {
    if (mod[key] !== undefined) block[key] = edit(block[key], mod[key])
  }
  for (const key of FREQUENCY_KEYS) {
    const change = mod[key]
    if (!change || typeof change !== 'object') continue
    const lists = { ...(block[key] && typeof block[key] === 'object' ? block[key] as Json : {}) }
    for (const [frequency, spells] of Object.entries(change as Json)) lists[frequency] = edit(lists[frequency], spells)
    block[key] = lists
  }
}

/** `replaceArr`'s target: a name, a bare string, `{ index }` or `{ regex }`. */
function findReplaceIndex(array: unknown[], replace: unknown): number {
  if (typeof replace === 'string') return array.findIndex(item => matchesName(item, replace))
  if (!replace || typeof replace !== 'object') return -1
  const target = replace as Json
  if (typeof target.index === 'number') return target.index < array.length ? target.index : -1
  if (typeof target.regex === 'string') {
    try {
      const pattern = new RegExp(target.regex, typeof target.flags === 'string' ? target.flags : '')
      return array.findIndex(item => pattern.test(typeof item === 'string' ? item : String((item as Json)?.name ?? '')))
    } catch {
      return -1
    }
  }
  return -1
}

/** A value as an array, or an empty one: typed, unlike `Array.isArray`'s `any[]`. */
function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) return []
  const list: unknown[] = value
  return list
}

/** A `_mod` field that is one value or a list, as a list; absent is empty. */
function listOf(value: unknown): unknown[] {
  if (value === undefined) return []
  return Array.isArray(value) ? asArray(value) : [value]
}

function matchesName(item: unknown, name: unknown): boolean {
  if (typeof name !== 'string') return false
  if (typeof item === 'string') return item === name
  return Boolean(item && typeof item === 'object' && (item as Json).name === name)
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T
}
