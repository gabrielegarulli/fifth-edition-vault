/**
 * Pure parsing, lookup, and normalization helpers for 5etools class records.
 *
 * No helper in this module performs I/O.
 */
import type { FenceFeature } from '../../../compendium'
import type { FiveEToolsRecord } from '../types'
import { firstNumber, isUnknownArray, normalizeCasterProgression, stringValue } from './mapperHelpers'
import { cleanSubclassTags, ordinal, renderSubclassEntries } from './subclassHelpers'

export interface ClassFeatureRef {
  name: string
  className: string
  classSource: string
  level: number
  featureSource: string
}

export interface NormalizedClassFeature {
  name: string
  level: number
  bodyDescription: string
  fenceDescription: string
  choices?: FenceFeature['choices']
}

export interface ClassProgressionTable {
  headers: string[]
  rows: string[][]
}

export interface ClassMarkdownData {
  name: string
  source: string
  hitDie: number
  primaryAbility: string | null
  savingThrows: string[]
  spellcastingAbility: string | null
  armorTraining: string[]
  weaponProficiencies: string[]
  toolProficiencies: string[]
  skillSummary: string | null
  startingEquipmentText: string | null
  multiclassSummary: string | null
  progressionTable: ClassProgressionTable
  features: NormalizedClassFeature[]
  data: Record<string, unknown>
}

const EQUIPMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  weaponSimple: 'any simple weapon',
  weaponSimpleMelee: 'any simple melee weapon',
  weaponMartial: 'any martial weapon',
  focusSpellcastingHoly: 'holy symbol',
  focusSpellcastingArcane: 'arcane focus',
  focusSpellcastingDruidic: 'druidic focus',
  instrumentMusical: 'musical instrument',
  toolArtisan: "artisan's tools",
}

/**
 * Parses a pipe-delimited 5etools `classFeature` reference string:
 * `name|className|classSource|level[|featureSource]`.
 */
export function parseClassFeatureRef(ref: string): ClassFeatureRef | null {
  const parts = ref.split('|')
  if (parts.length < 4) return null
  const name = parts[0]?.trim()
  const className = parts[1]?.trim()
  const classSource = parts[2]?.trim() || 'PHB'
  const level = Number(parts[3]?.trim())
  const featureSource = parts[4]?.trim() || classSource
  if (!name || !className || !Number.isFinite(level)) return null
  return { name, className, classSource, level, featureSource }
}

/**
 * Resolves all `classFeature` entries belonging to a class, including any
 * nested `refClassFeature` references, deduplicated and sorted by level then name.
 */
export function resolveClassFeatures(
  cls: FiveEToolsRecord,
  allClassFeatures: readonly FiveEToolsRecord[] = [],
): NormalizedClassFeature[] {
  const rawRefs = Array.isArray(cls.classFeatures) ? cls.classFeatures : []
  const queue: string[] = []
  for (const item of rawRefs) {
    if (typeof item === 'string') {
      queue.push(item)
    } else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).classFeature === 'string') {
      queue.push((item as Record<string, unknown>).classFeature as string)
    }
  }

  const visited = new Set<string>()
  const resolved: NormalizedClassFeature[] = []

  while (queue.length > 0) {
    const refStr = queue.shift()!
    const parsed = parseClassFeatureRef(refStr)
    if (!parsed) continue

    const dedupeKey = `${parsed.name.toLowerCase()}|${parsed.level}|${parsed.featureSource.toLowerCase()}`
    if (visited.has(dedupeKey)) continue
    visited.add(dedupeKey)

    const feature = findClassFeatureRecord(parsed, allClassFeatures)
    if (!feature) continue

    collectNestedClassFeatureRefs(feature.entries, queue)

    const level = firstNumber(feature.level) ?? parsed.level
    const choices = inferFeatureChoices(feature.name)
    resolved.push({
      name: feature.name,
      level,
      bodyDescription: renderSubclassEntries(feature.entries, true),
      fenceDescription: renderSubclassEntries(feature.entries, false),
      ...(choices ? { choices } : {}),
    })
  }

  return resolved.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

function findClassFeatureRecord(
  ref: ClassFeatureRef,
  allClassFeatures: readonly FiveEToolsRecord[],
): FiveEToolsRecord | undefined {
  const name = ref.name.toLowerCase()
  const className = ref.className.toLowerCase()
  const classSource = ref.classSource.toLowerCase()
  const featureSource = ref.featureSource.toLowerCase()

  return allClassFeatures.find(f => {
    if (f.name.trim().toLowerCase() !== name) return false
    if (firstNumber(f.level) !== ref.level) return false
    if ((stringValue(f.className) ?? '').toLowerCase() !== className) return false
    if ((stringValue(f.classSource) ?? 'PHB').toLowerCase() !== classSource) return false
    return (stringValue(f.source) ?? 'PHB').toLowerCase() === featureSource
  })
}

function collectNestedClassFeatureRefs(value: unknown, queue: string[]): void {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    if (obj.type === 'refClassFeature' && typeof obj.classFeature === 'string') {
      queue.push(obj.classFeature)
    }
    if (Array.isArray(obj.entries)) collectNestedClassFeatureRefs(obj.entries, queue)
    if (Array.isArray(obj.items)) collectNestedClassFeatureRefs(obj.items, queue)
  }
}

function inferFeatureChoices(name: string): FenceFeature['choices'] | undefined {
  const key = name.trim().toLowerCase()
  if (key === 'ability score improvement') return { type: 'asi' }
  if (key === 'epic boon') return { type: 'boon' }
  if (key === 'fighting style') return { type: 'fighting_style' }
  return undefined
}

/**
 * Extracts `hit_die` faces (e.g. `8`, `10`) from a 5etools class record.
 */
export function classHitDie(cls: FiveEToolsRecord): number {
  const hd = cls.hd
  if (hd && typeof hd === 'object') {
    const faces = firstNumber((hd as Record<string, unknown>).faces)
    if (faces) return faces
  }
  return 8
}

/**
 * Extracts uppercase 3-letter saving throw codes (e.g. `['CON', 'INT']`).
 */
export function classSavingThrows(cls: FiveEToolsRecord): string[] {
  if (!Array.isArray(cls.proficiency)) return []
  return cls.proficiency
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .map(p => p.trim().toUpperCase())
}

/**
 * Formats `primaryAbility` for frontmatter and subtitle prose (e.g. `INT`, `DEX and WIS`, `STR or DEX`).
 */
export function formatPrimaryAbility(primaryAbility: unknown): string | null {
  if (!Array.isArray(primaryAbility)) return null
  const groups = primaryAbility
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map(entry =>
      Object.entries(entry)
        .filter(([, enabled]) => Boolean(enabled))
        .map(([key]) => key.trim().toUpperCase()),
    )
    .filter(keys => keys.length > 0)
    .map(keys => keys.join(' and '))
  return groups.length > 0 ? groups.join(' or ') : null
}

/**
 * Extracts `{ count, options }` from a 5etools `skills` array.
 */
export function extractSkillChoices(skills: unknown): { count: number; options: string[] } | null {
  if (!Array.isArray(skills)) return null
  for (const item of skills) {
    if (!item || typeof item !== 'object') continue
    const choose = (item as Record<string, unknown>).choose
    if (!choose || typeof choose !== 'object') continue
    const from = Array.isArray((choose as Record<string, unknown>).from)
      ? ((choose as Record<string, unknown>).from as unknown[])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map(s => s.trim().toLowerCase())
      : []
    const count = firstNumber((choose as Record<string, unknown>).count) ?? 1
    if (from.length > 0) return { count, options: from }
  }
  return null
}

function normalizeProficiencyList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item === 'string') {
      const cleaned = cleanSubclassTags(item, false)
      if (cleaned) out.push(cleaned)
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>
      const prof = stringValue(obj.proficiency)
      if (prof) {
        const cleaned = cleanSubclassTags(prof, false)
        if (cleaned) out.push(obj.optional ? `${cleaned} (optional)` : cleaned)
      }
    }
  }
  return out
}

function normalizeStartingEquipment(startingEquipment: unknown): Record<string, unknown> | undefined {
  if (!startingEquipment || typeof startingEquipment !== 'object') return undefined
  const se = startingEquipment as Record<string, unknown>
  const defaultData = Array.isArray(se.defaultData) ? se.defaultData : []

  if (defaultData.length === 1 && defaultData[0] && typeof defaultData[0] === 'object') {
    const group = defaultData[0] as Record<string, unknown>
    const letterKeys = Object.keys(group).filter(k => /^[a-z]$/i.test(k) && Array.isArray(group[k]))
    if (letterKeys.length > 0) {
      const out: Record<string, unknown> = {}
      for (const key of letterKeys.sort()) {
        out[key.toLowerCase()] = (group[key] as unknown[]).map(normalizeEquipmentEntry).filter(Boolean)
      }
      return out
    }
  }

  if (defaultData.length > 0) {
    return { defaultData }
  }
  return undefined
}

function normalizeEquipmentEntry(entry: unknown): Record<string, unknown> | null {
  if (typeof entry === 'string') {
    const name = entry.split('|')[0]?.trim()
    return name ? { item: name } : null
  }
  if (!entry || typeof entry !== 'object') return null
  const obj = entry as Record<string, unknown>
  if (typeof obj.value === 'number' && obj.item == null) {
    return { value: obj.value / 100 }
  }
  if (typeof obj.item === 'string') {
    const name = obj.item.split('|')[0]?.trim()
    if (!name) return null
    const quantity = firstNumber(obj.quantity)
    return quantity && quantity !== 1 ? { item: name, quantity } : { item: name }
  }
  if (Array.isArray(obj.equipmentTypes)) {
    const labels = obj.equipmentTypes
      .filter((t): t is string => typeof t === 'string')
      .map(t => EQUIPMENT_TYPE_LABELS[t] ?? t)
    if (labels.length > 0) {
      return { item: [...labels].sort().join(' or ') }
    }
  }
  if (typeof obj.equipmentType === 'string') {
    const label = EQUIPMENT_TYPE_LABELS[obj.equipmentType] ?? obj.equipmentType
    const quantity = firstNumber(obj.quantity)
    return quantity && quantity !== 1 ? { item: label, quantity } : { item: label }
  }
  return null
}

function buildMulticlassProficiencies(multiclassing: unknown): Record<string, unknown> {
  if (!multiclassing || typeof multiclassing !== 'object') return { none: true }
  const gained = (multiclassing as Record<string, unknown>).proficienciesGained
  if (!gained || typeof gained !== 'object') return { none: true }
  const g = gained as Record<string, unknown>

  const out: Record<string, unknown> = {}
  const armor = normalizeProficiencyList(g.armor)
  const weapons = normalizeProficiencyList(g.weapons)
  const tools = normalizeProficiencyList(g.tools)
  const skills = extractSkillChoices(g.skills)

  if (armor.length > 0) out.armor = armor
  if (weapons.length > 0) out.weapons = weapons
  if (tools.length > 0) out.tools = tools
  if (skills) out.skills = skills

  return Object.keys(out).length > 0 ? out : { none: true }
}

/**
 * Extracts structured `vault-class` fence `data` fields from a 5etools class record.
 */
export function buildClassData(cls: FiveEToolsRecord): Record<string, unknown> {
  const data: Record<string, unknown> = {}

  const saves = classSavingThrows(cls).map(s => s.toLowerCase())
  if (saves.length > 0) data.saveProficiencies = saves

  const startProfs = cls.startingProficiencies as Record<string, unknown> | undefined
  if (startProfs && typeof startProfs === 'object') {
    const skillChoices = extractSkillChoices(startProfs.skills)
    if (skillChoices) data.skillChoices = skillChoices

    const startingProficiencies: Record<string, string[]> = {}
    const armor = normalizeProficiencyList(startProfs.armor)
    const weapons = normalizeProficiencyList(startProfs.weapons)
    const tools = normalizeProficiencyList(startProfs.tools)
    if (armor.length > 0) startingProficiencies.armor = armor
    if (weapons.length > 0) startingProficiencies.weapons = weapons
    if (tools.length > 0) startingProficiencies.tools = tools
    if (Object.keys(startingProficiencies).length > 0) {
      data.startingProficiencies = startingProficiencies
    }
  }

  if (cls.primaryAbility !== undefined) data.primaryAbility = cls.primaryAbility
  data.multiclassProficiencies = buildMulticlassProficiencies(cls.multiclassing)

  const startingEquipment = normalizeStartingEquipment(cls.startingEquipment)
  if (startingEquipment) data.startingEquipment = startingEquipment

  const passthroughKeys = [
    'classFeatures',
    'classTableGroups',
    'subclassTitle',
    'casterProgression',
    'spellcastingAbility',
    'preparedSpells',
    'preparedSpellsProgression',
    'spellsKnownProgression',
    'cantripProgression',
    'preparedSpellsChange',
    'additionalSpells',
    'optionalfeatureProgression',
    'featProgression',
    'multiclassing',
  ] as const

  for (const key of passthroughKeys) {
    if (cls[key] !== undefined) {
      data[key] = cls[key]
    }
  }

  if (data.casterProgression !== undefined) {
    data.casterProgression = normalizeCasterProgression(
      data.casterProgression,
      stringValue(cls.name) ?? undefined,
      inferSpellcastingLevel(cls),
    )
  }

  if (Array.isArray(data.classTableGroups)) {
    data.classTableGroups = cleanClassTableGroups(data.classTableGroups)
  }

  return data
}

function inferSpellcastingLevel(cls: FiveEToolsRecord): number | null {
  if (Array.isArray(cls.classFeatures)) {
    for (const raw of cls.classFeatures) {
      const ref = typeof raw === 'string'
        ? raw
        : raw && typeof raw === 'object'
          ? stringValue((raw as Record<string, unknown>).classFeature)
          : null
      if (!ref) continue
      const parts = ref.split('|')
      if (parts[0]?.trim().toLowerCase() === 'spellcasting') {
        const lvl = firstNumber(parts[3])
        if (lvl !== null) return lvl
      }
    }
  }
  if (Array.isArray(cls.classTableGroups)) {
    for (const group of cls.classTableGroups) {
      if (!group || typeof group !== 'object') continue
      const rows = (group as Record<string, unknown>).rowsSpellProgression
      if (Array.isArray(rows) && Array.isArray(rows[0])) {
        const hasLevel1Slot = rows[0].some(v => typeof v === 'number' && v > 0)
        if (hasLevel1Slot) return 1
      }
    }
  }
  return null
}

function cleanClassTableGroups(groups: unknown[]): unknown[] {
  return groups.map(group => {
    if (!group || typeof group !== 'object') return group
    const g = group as Record<string, unknown>
    if (!Array.isArray(g.colLabels)) return g
    return {
      ...g,
      colLabels: g.colLabels.map(label => cleanSubclassTags(String(label ?? ''), false)),
    }
  })
}

/**
 * Formats one cell from `classTableGroups.rows` or `rowsSpellProgression` for Markdown display.
 */
export function formatTableCell(cell: unknown): string {
  if (cell === undefined || cell === null || cell === '—') return '—'
  if (typeof cell === 'number') return cell === 0 ? '—' : String(cell)
  if (typeof cell === 'string') return cell === '0' ? '—' : cleanSubclassTags(cell, false)
  if (typeof cell === 'object') {
    const obj = cell as Record<string, unknown>
    if (obj.type === 'dice' && Array.isArray(obj.toRoll)) {
      const dice = obj.toRoll
        .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
        .map(d => `${firstNumber(d.number) ?? 1}d${firstNumber(d.faces) ?? ''}`)
        .filter(s => !s.endsWith('d'))
      return dice.length > 0 ? dice.join(' + ') : '—'
    }
    if (obj.type === 'bonusSpeed' && typeof obj.value === 'number') {
      return obj.value === 0 ? '—' : `+${obj.value} ft.`
    }
    if (obj.type === 'bonus' && typeof obj.value === 'number') {
      return obj.value >= 0 ? `+${obj.value}` : String(obj.value)
    }
    if (obj.value !== undefined) {
      return obj.value === 0 ? '—' : String(obj.value)
    }
  }
  return '—'
}

/**
 * Builds the 20-level Markdown progression table combining PB, features, and `classTableGroups`.
 */
export function buildProgressionTable(
  cls: FiveEToolsRecord,
  features: readonly NormalizedClassFeature[],
): ClassProgressionTable {
  const groups = Array.isArray(cls.classTableGroups)
    ? (cls.classTableGroups as Array<Record<string, unknown>>)
    : []

  const headers = ['Level', 'PB', 'Features']
  const columnSpecs: Array<{ groupIndex: number; colIndex: number; isSpell: boolean }> = []

  groups.forEach((group, groupIndex) => {
    const colLabels = Array.isArray(group.colLabels) ? group.colLabels : []
    const isSpell = Array.isArray(group.rowsSpellProgression)
    colLabels.forEach((label, colIndex) => {
      headers.push(cleanSubclassTags(String(label), false))
      columnSpecs.push({ groupIndex, colIndex, isSpell })
    })
  })

  const featuresByLevel = new Map<number, string[]>()
  for (const f of features) {
    const list = featuresByLevel.get(f.level) ?? []
    list.push(f.name)
    featuresByLevel.set(f.level, list)
  }

  const rows: string[][] = []
  for (let level = 1; level <= 20; level += 1) {
    const pb = `+${Math.ceil(level / 4) + 1}`
    const levelFeatures = featuresByLevel.get(level)?.join(', ') || '—'
    const row = [ordinal(level), pb, levelFeatures]
    for (const spec of columnSpecs) {
      const group = groups[spec.groupIndex]
      const matrix = spec.isSpell ? group.rowsSpellProgression : group.rows
      const levelRow = isUnknownArray(matrix) ? matrix[level - 1] : undefined
      const cell = isUnknownArray(levelRow) ? levelRow[spec.colIndex] : undefined
      row.push(formatTableCell(cell))
    }
    rows.push(row)
  }

  return { headers, rows }
}

/**
 * Builds a human-readable starting equipment summary line.
 */
export function formatStartingEquipmentText(startingEquipment: unknown): string | null {
  if (!startingEquipment || typeof startingEquipment !== 'object') return null
  const se = startingEquipment as Record<string, unknown>
  if (Array.isArray(se.entries) && se.entries.length > 0) {
    return se.entries
      .filter((e): e is string => typeof e === 'string')
      .map(e => cleanSubclassTags(e, false))
      .join(' ')
  }
  if (Array.isArray(se.default) && se.default.length > 0) {
    const parts = se.default
      .filter((e): e is string => typeof e === 'string')
      .map(e => cleanSubclassTags(e, false))
    const goldAlt = stringValue(se.goldAlternative)
    if (goldAlt) parts.push(`or ${cleanSubclassTags(goldAlt, false)} GP`)
    return parts.join('; ')
  }
  return null
}

/**
 * Builds a human-readable multiclassing proficiencies summary line.
 */
export function formatMulticlassSummary(mcProfs: Record<string, unknown>): string | null {
  if (mcProfs.none === true) return null
  const parts: string[] = []
  if (Array.isArray(mcProfs.armor) && mcProfs.armor.length > 0) {
    parts.push(`Armor (${(mcProfs.armor as string[]).join(', ')})`)
  }
  if (Array.isArray(mcProfs.weapons) && mcProfs.weapons.length > 0) {
    parts.push(`Weapons (${(mcProfs.weapons as string[]).join(', ')})`)
  }
  if (Array.isArray(mcProfs.tools) && mcProfs.tools.length > 0) {
    parts.push(`Tools (${(mcProfs.tools as string[]).join(', ')})`)
  }
  if (mcProfs.skills && typeof mcProfs.skills === 'object') {
    const sk = mcProfs.skills as { count?: number; options?: string[] }
    if (sk.count && Array.isArray(sk.options) && sk.options.length > 0) {
      parts.push(`Skills (Choose ${sk.count} from ${sk.options.join(', ')})`)
    }
  }
  return parts.length > 0 ? parts.join('; ') : null
}

/**
 * Builds frontmatter tags for a class note.
 */
export function classTags(hitDie: number, source: string): string[] {
  const tags = ['class']
  if (source.toLowerCase().startsWith('srd')) {
    tags.push('srd-5-2-1')
  }
  tags.push(`hit-die/d${hitDie}`)
  return tags
}

/**
 * Formats a clean lowercase slug for class note filenames.
 */
