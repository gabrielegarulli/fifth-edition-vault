/**
 * Coordinates transformation of one raw 5etools gear or food/drink record.
 *
 * Parsing is delegated to `gearHelpers` and rendering to
 * `gearMarkdownBuilder`, keeping this mapper reusable and testable.
 */
import { editionOf } from '../../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../../types'
import { buildGearMarkdown } from '../../mdBuilders/items/gearMarkdownBuilder'
import {
  gearCostCopper,
  gearEntriesText,
  gearTypeName,
  gearWeight,
  isConsumableGear,
  packContentsOf,
  scfTypeOf,
  sourceForGear,
  type GearMarkdownData,
} from '../../helpers/items/gearHelpers'

/**
 * Maps a raw 5etools gear record to a standard mapped note.
 *
 * @param record Raw named 5etools gear or food/drink record.
 * @returns Item kind, name, and complete Markdown note.
 */
export async function mapGear(record: FiveEToolsRecord): Promise<MappedNote> {
  const data: GearMarkdownData = {
    name: typeof record.name === 'string' ? record.name : 'Unnamed Gear',
    source: sourceForGear(record),
    edition: editionOf(record),
    itemType: gearTypeName(record.type),
    costCp: gearCostCopper(record),
    weight: gearWeight(record),
    consumable: isConsumableGear(record),
    bodyText: gearEntriesText(record.entries),
    scfType: scfTypeOf(record),
    packContents: packContentsOf(record),
  }
  return {
    kind: 'item',
    name: data.name,
    markdown: await buildGearMarkdown(data),
  }
}

/**
 * Compatibility alias for the Adventuring Gear category route.
 *
 * @param record Raw named 5etools gear record.
 * @returns Standard mapped gear note.
 */
export function mapAdventuringGear(record: FiveEToolsRecord): Promise<MappedNote> {
  return mapGear(record)
}
