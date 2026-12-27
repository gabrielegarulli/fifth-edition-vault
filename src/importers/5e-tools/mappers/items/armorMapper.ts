/**
 * Coordinates 5etools armor and shield mapping.
 *
 * This module distinguishes shield records (`S`) from body armor records
 * (`LA`, `MA`, `HA`) and delegates rendering to the shared armor builder.
 */
import { editionOf } from '../../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../../types'
import { buildArmorMarkdown } from '../../mdBuilders/items/armorMarkdownBuilder'
import {
  armorAc,
  armorName,
  armorStrength,
  armorTypeName,
  armorWeight,
  costCopper,
  isShield,
  sourceForArmor,
  type ArmorMarkdownData,
} from '../../helpers/items/armorHelpers'

/**
 * Routes an armor-category record to its shield or body-armor mapper.
 *
 * @param record Raw named 5etools armor or shield record.
 * @returns Standard mapped-note data for the items pipeline.
 */
export function mapArmorItem(record: FiveEToolsRecord): Promise<MappedNote> {
  if (isShield(record)) return mapShield(record)
  return mapArmor(record)
}

/**
 * Maps one armor or shield record through the Armor and Shield item kind.
 *
 * @param record Raw named 5etools armor or shield record.
 * @returns Standard mapped-note data for the items pipeline.
 */
export function mapArmorOrShield(record: FiveEToolsRecord): Promise<MappedNote> {
  return mapArmorItem(record)
}

/**
 * Transforms one raw shield record into a mapped vault note.
 *
 * @param record Raw named 5etools shield record.
 * @returns Standard mapped-note data for the items pipeline.
 */
export async function mapShield(record: FiveEToolsRecord): Promise<MappedNote> {
  const data: ArmorMarkdownData = {
    name: armorName(record),
    source: sourceForArmor(record),
    edition: editionOf(record),
    itemType: 'Shield',
    costCp: costCopper(record),
    weight: armorWeight(record),
    ac: armorAc(record) ?? 2,
    strength: null,
    stealthDisadvantage: record.stealth === true,
  }
  return {
    kind: 'item',
    name: data.name,
    markdown: await buildArmorMarkdown(data),
  }
}

/**
 * Transforms one raw body-armor record into a mapped vault note.
 *
 * @param record Raw named 5etools body-armor record.
 * @returns Standard mapped-note data for the items pipeline.
 */
export async function mapArmor(record: FiveEToolsRecord): Promise<MappedNote> {
  const data: ArmorMarkdownData = {
    name: armorName(record),
    source: sourceForArmor(record),
    edition: editionOf(record),
    itemType: armorTypeName(record.type),
    costCp: costCopper(record),
    weight: armorWeight(record),
    ac: armorAc(record),
    strength: armorStrength(record),
    stealthDisadvantage: record.stealth === true,
  }
  return {
    kind: 'item',
    name: data.name,
    markdown: await buildArmorMarkdown(data),
  }
}
