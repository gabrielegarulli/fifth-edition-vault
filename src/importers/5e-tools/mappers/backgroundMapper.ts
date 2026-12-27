/**
 * Coordinates conversion of one raw 5e-tools background record into a mapped note.
 *
 * This module deliberately contains no formatting or parsing details. It
 * delegates record interpretation to `backgroundHelpers` and Markdown assembly to
 * `backgroundMarkdownBuilder`, keeping the public mapper easy to reuse for imports
 * and tests.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildBackgroundMarkdown } from '../mdBuilders/backgroundMarkdownBuilder'
import {
  abilitiesFromRecord,
  fixedSkillsFromRecord,
  normalizeStartingEquipment,
  originFeatFromRecord,
  traitsFromEntries,
} from '../helpers/backgroundHelpers'
import { sourceForRecord } from '../helpers/mapperHelpers'

/**
 * Maps a raw 5e-tools background record to the importer's standard mapped-note shape.
 *
 * @param record Raw named background data from a 5e-tools JSON file.
 * @returns The background name, entity kind, and fully rendered Markdown note.
 */
export async function mapBackground(record: FiveEToolsRecord): Promise<MappedNote> {
  const source = sourceForRecord(record)
  const abilities = abilitiesFromRecord(record.ability)
  const originFeat = originFeatFromRecord(record.feats)
  const skillProficiencies = fixedSkillsFromRecord(record.skillProficiencies)
  const traits = traitsFromEntries(record.entries)

  return {
    kind: 'background',
    name: record.name,
    markdown: await buildBackgroundMarkdown({
      name: record.name,
      source,
      edition: editionOf(record),
      abilities,
      originFeat,
      skillProficiencies,
      rawAbility: record.ability ?? null,
      rawSkillProficiencies: record.skillProficiencies ?? null,
      rawToolProficiencies: record.toolProficiencies ?? null,
      rawStartingEquipment: normalizeStartingEquipment(record.startingEquipment),
      traits,
    }),
  }
}
