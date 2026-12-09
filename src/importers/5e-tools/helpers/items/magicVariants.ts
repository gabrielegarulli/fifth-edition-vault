/**
 * 5etools' magic variants (`magicvariants.json`) and `{#itemEntry}` references
 * (fifth-edition-vault#43, MYDND-333). A variant keeps its item fields under
 * `inherits`; it is flattened into one item record once the loader has
 * resolved its `_copy`. An `{#itemEntry Name|SOURCE}` string stands for the
 * entries of an `itemEntry` (or `itemGroup`) record, loaded from any file.
 *
 * Pure: no Obsidian, no vault.
 */
import type { FiveEToolsRecord } from '../../types'

const ITEM_ENTRY_TAG_RE = /^\{#itemEntry\s+([^}|]+?)(?:\|([^}]*))?\}$/

/**
 * Indexes `itemGroup` and `itemEntry` records by `name|source` and by `name`,
 * a DMG or XDMG printing winning the bare name.
 *
 * @param records The loaded `itemEntry` and `itemGroup` records.
 * @returns Entries by lookup key.
 */
export function collectItemEntries(records: readonly FiveEToolsRecord[]): Map<string, unknown[]> {
  const map = new Map<string, unknown[]>()
  for (const rec of records) {
    const name = rec.name.trim()
    if (!name) continue
    const entries = Array.isArray(rec.entries)
      ? rec.entries
      : Array.isArray(rec.entriesTemplate)
        ? rec.entriesTemplate
        : null
    if (!entries || entries.length === 0) continue

    const lowerName = name.toLowerCase()
    const source = typeof rec.source === 'string' ? rec.source.trim().toLowerCase() : ''
    if (source) map.set(`${lowerName}|${source}`, entries)
    if (!map.has(lowerName) || source === 'dmg' || source === 'xdmg') {
      map.set(lowerName, entries)
    }
  }
  return map
}

/**
 * Replaces each `{#itemEntry …}` string in a record's entries with the
 * entries it names.
 *
 * @param record An item record.
 * @param entryMap From `collectItemEntries`.
 * @returns The record, or a copy with its entries expanded.
 */
export function expandRecordItemEntries(record: FiveEToolsRecord, entryMap: ReadonlyMap<string, unknown[]>): FiveEToolsRecord {
  if (!Array.isArray(record.entries) || entryMap.size === 0) return record
  const expanded = expandEntriesArray(record.entries, entryMap, new Set())
  if (expanded === record.entries) return record
  return { ...record, entries: expanded }
}

function expandEntriesArray(
  entries: unknown[],
  entryMap: ReadonlyMap<string, unknown[]>,
  seen: Set<string>,
): unknown[] {
  let changed = false
  const out: unknown[] = []

  for (const item of entries) {
    if (typeof item === 'string') {
      const match = ITEM_ENTRY_TAG_RE.exec(item.trim())
      if (match) {
        const name = match[1].trim().toLowerCase()
        const source = match[2]?.trim().toLowerCase() ?? ''
        const lookupKey = source ? `${name}|${source}` : name
        const resolved = !seen.has(lookupKey) ? (entryMap.get(lookupKey) ?? entryMap.get(name)) : undefined
        if (resolved) {
          changed = true
          const nextSeen = new Set(seen)
          nextSeen.add(lookupKey)
          out.push(...expandEntriesArray(resolved, entryMap, nextSeen))
          continue
        }
      }
      out.push(item)
      continue
    }

    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>
      if (Array.isArray(obj.entries)) {
        const nested = expandEntriesArray(obj.entries, entryMap, seen)
        if (nested !== obj.entries) {
          changed = true
          out.push({ ...obj, entries: nested })
          continue
        }
      }
    }

    out.push(item)
  }

  return changed ? out : entries
}

/**
 * A magic variant's source: its own, else the one under `inherits`, which is
 * where 225 of `magicvariants.json`'s 230 records keep it. The loader gives
 * the record this source before indexing it, so a `_copy` naming it finds it.
 *
 * @param record A `magicvariant` record.
 * @returns The record, with a top-level `source` when `inherits` has one.
 */
export function withVariantSource(record: FiveEToolsRecord): FiveEToolsRecord {
  if (typeof record.source === 'string' && record.source.trim()) return record
  const inherits = record.inherits
  if (!inherits || typeof inherits !== 'object' || Array.isArray(inherits)) return record
  const source = (inherits as Record<string, unknown>).source
  return typeof source === 'string' && source.trim() ? { ...record, source: source.trim() } : record
}

/**
 * Flattens a magic variant's `inherits` into the record, keeping its own
 * name, and its own entries when it has any. The variant's `type` is kept as
 * `variantType`.
 *
 * @param record A resolved `magicvariant` record.
 * @returns An item record.
 */
export function flattenMagicVariant(record: FiveEToolsRecord): FiveEToolsRecord {
  const inherits = record.inherits
  if (!inherits || typeof inherits !== 'object' || Array.isArray(inherits)) return record
  const inherited = inherits as Record<string, unknown>
  const outerEntries = Array.isArray(record.entries) && record.entries.length > 0 ? record.entries : undefined
  const inheritedEntries = Array.isArray(inherited.entries) && inherited.entries.length > 0 ? inherited.entries : undefined

  const flattened: Record<string, unknown> = {
    ...record,
    ...inherited,
    name: record.name,
    entries: outerEntries ?? inheritedEntries,
  }
  delete flattened.inherits
  if (!inherited.type && record.type) flattened.type = record.type
  if (record.type) flattened.variantType = record.type
  return flattened as FiveEToolsRecord
}
