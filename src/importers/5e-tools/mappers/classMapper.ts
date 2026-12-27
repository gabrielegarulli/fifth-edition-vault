/**
 * Coordinates conversion of one raw 5etools class record into a mapped note.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildClassMarkdown } from '../mdBuilders/classMarkdownBuilder'
import {
  buildClassData,
  buildProgressionTable,
  classHitDie,
  classSavingThrows,
  formatMulticlassSummary,
  formatPrimaryAbility,
  formatStartingEquipmentText,
  resolveClassFeatures,
} from '../helpers/classHelpers'
import { sourceForRecord, stringValue } from '../helpers/mapperHelpers'

export interface ClassMapContext {
  classFeatures?: readonly FiveEToolsRecord[]
}

/**
 * Maps a raw 5etools class record to the importer's standard mapped-note shape.
 *
 * @param record Raw named class record from a 5etools `class-*.json` file.
 * @param context `classFeature` lookup array from the same file.
 * @returns The class name, entity kind (`'class'`), and rendered Markdown note.
 */
export async function mapClass(
  record: FiveEToolsRecord,
  context: ClassMapContext = {},
): Promise<MappedNote> {
  const source = sourceForRecord(record)
  const hitDie = classHitDie(record)
  const savingThrows = classSavingThrows(record)
  const primaryAbility = formatPrimaryAbility(record.primaryAbility)
  const rawSpellAbility = stringValue(record.spellcastingAbility)
  const spellcastingAbility = rawSpellAbility ? rawSpellAbility.toUpperCase() : null

  const features = resolveClassFeatures(record, context.classFeatures)
  const data = buildClassData(record)
  const startProfs = (data.startingProficiencies as Record<string, string[]> | undefined) ?? {}
  const skillChoices = data.skillChoices as { count: number; options: string[] } | undefined
  const skillSummary = skillChoices
    ? `Choose ${skillChoices.count} from ${skillChoices.options.join(', ')}`
    : null

  const mcProfs = (data.multiclassProficiencies as Record<string, unknown> | undefined) ?? { none: true }

  return {
    kind: 'class',
    name: record.name,
    markdown: await buildClassMarkdown({
      name: record.name,
      source,
      edition: editionOf(record),
      hitDie,
      primaryAbility,
      savingThrows,
      spellcastingAbility,
      armorTraining: startProfs.armor ?? [],
      weaponProficiencies: startProfs.weapons ?? [],
      toolProficiencies: startProfs.tools ?? [],
      skillSummary,
      startingEquipmentText: formatStartingEquipmentText(record.startingEquipment),
      multiclassSummary: formatMulticlassSummary(mcProfs),
      progressionTable: buildProgressionTable(record, features),
      features,
      data,
    }),
  }
}
