/**
 * Coordinates conversion of one raw 5etools feat record into a mapped note.
 *
 * This module deliberately contains no formatting or parsing details. It
 * delegates record interpretation to `featHelpers` and Markdown assembly to
 * `featMarkdownBuilder`, keeping the public mapper easy to reuse for imports
 * and tests.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildFeatMarkdown } from '../mdBuilders/featMarkdownBuilder'
import {
  abilityIncreaseFromRecord,
  benefitsFromEntries,
  featKind,
  prerequisiteClassOf,
  prerequisiteText,
  withGrants,
  sourceForRecord,
} from '../helpers/featHelpers'
import { featGrants } from '../helpers/featGrants'

/**
 * Maps a raw 5etools feat record to the importer's standard mapped-note shape.
 *
 * @param record Raw named feat data from a 5etools JSON file.
 * @returns The feat name, entity kind, and fully rendered Markdown note.
 */
export async function mapFeat(record: FiveEToolsRecord): Promise<MappedNote> {
  const source = sourceForRecord(record)
  const kind = featKind(record.category)
  const prerequisite = prerequisiteText(record.prerequisite)
  const abilityIncrease = abilityIncreaseFromRecord(record.ability)
  const benefits = withGrants(benefitsFromEntries(record.entries, abilityIncrease), featGrants(record))

  return {
    kind: 'feat',
    name: record.name,
    markdown: await buildFeatMarkdown({
      name: record.name,
      source,
      edition: editionOf(record),
      kind,
      prerequisite,
      benefits,
      abilityIncrease,
      prerequisiteClass: prerequisiteClassOf(record),
    }),
  }
}
