/**
 * Coordinates transformation of fallback, miscellaneous, and mount-like items.
 */
import { editionOf } from '../../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../../types'
import { buildOtherItemMarkdown } from '../../mdBuilders/items/otherItemMarkdownBuilder'
import {
  otherItemCostCopper,
  otherItemCarryingCapacity,
  otherItemEntriesText,
  otherItemSpeed,
  otherItemTypeName,
  otherItemWeight,
  sourceForOtherItem,
  type OtherItemMarkdownData,
} from '../../helpers/items/otherItemHelpers'

/**
 * Maps one miscellaneous item record through the generic item note format.
 *
 * @param record Raw named 5etools miscellaneous item record.
 * @returns A mapped mundane item note.
 */
export async function mapOtherItem(record: FiveEToolsRecord): Promise<MappedNote> {
  const data: OtherItemMarkdownData = {
    name: typeof record.name === 'string' ? record.name : 'Unnamed Item',
    source: sourceForOtherItem(record),
    edition: editionOf(record),
    itemType: otherItemTypeName(record.type),
    costCp: otherItemCostCopper(record),
    weight: otherItemWeight(record),
    carryingCapacity: otherItemCarryingCapacity(record),
    speed: otherItemSpeed(record),
    bodyText: otherItemEntriesText(record.entries),
  }
  return {
    kind: 'item',
    name: data.name,
    markdown: await buildOtherItemMarkdown(data),
  }
}
