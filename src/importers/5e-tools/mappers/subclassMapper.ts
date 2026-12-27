/**
 * Coordinates conversion of one raw 5etools subclass record into a mapped note.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildSubclassMarkdown } from '../mdBuilders/subclassMarkdownBuilder'
import {
  buildSubclassData,
  extractPreparedSpellTable,
  resolveSubclassFeatures,
  resolveSubclassTitle,
} from '../helpers/subclassHelpers'
import { slugForNote, sourceForRecord, stringValue } from '../helpers/mapperHelpers'

export interface SubclassMapContext {
  classes?: readonly FiveEToolsRecord[]
  subclassFeatures?: readonly FiveEToolsRecord[]
}

/**
 * Maps a raw 5etools subclass record to the importer's standard mapped-note shape.
 *
 * @param record Raw named subclass record from a 5etools `class-*.json` file.
 * @param context Parent class and `subclassFeature` lookup arrays from the same file.
 * @returns The subclass name, entity kind (`'subclass'`), and rendered Markdown note.
 */
export async function mapSubclass(
  record: FiveEToolsRecord,
  context: SubclassMapContext = {},
): Promise<MappedNote> {
  const source = sourceForRecord(record)
  const className = stringValue(record.className) ?? 'Unknown'
  const classSource = stringValue(record.classSource) ?? 'PHB'
  const shortName = stringValue(record.shortName) ?? record.name
  const subclassTitle = resolveSubclassTitle(record, context.classes)
  const features = resolveSubclassFeatures(record, context.subclassFeatures)
  const preparedSpells = extractPreparedSpellTable(record.additionalSpells)
  const data = buildSubclassData(record)

  return {
    kind: 'subclass',
    name: record.name,
    slug: `${slugForNote(className)}-${slugForNote(record.name)}`,
    markdown: await buildSubclassMarkdown({
      name: record.name,
      shortName,
      className,
      classSource,
      source,
      edition: editionOf(record),
      subclassTitle,
      data,
      features,
      preparedSpells,
    }),
  }
}
