/**
 * Coordinates conversion of one raw 5e-tools race record into a mapped note.
 *
 * Key constraint: older-edition records include an `ability` field for
 * ability score bonuses. That field is intentionally **not read** here — the
 * 2024 rules moved ability scores to backgrounds.
 */
import { editionOf } from '../helpers/edition'
import type { FiveEToolsRecord, MappedNote } from '../types'
import { buildSpeciesMarkdown } from '../mdBuilders/speciesMarkdownBuilder'
import {
  creatureTypeFromRecord,
  darkvisionFromRecord,
  sizeLabel,
  speciesSpellcastingFromRecord,
  speedLabel,
  traitsFromEntries,
  type SpeciesSubrace,
} from '../helpers/speciesHelpers'
import { sourceForRecord } from '../helpers/mapperHelpers'

/**
 * Maps a raw 5e-tools race record to the importer's standard mapped-note shape.
 *
 * @param record Raw named race data from a 5e-tools JSON file.
 * @param options The loaded `subrace` records, of every species; this one's
 *   become the lineages its fence offers.
 * @returns The species name, entity kind, and fully rendered Markdown note.
 */
export async function mapSpecies(record: FiveEToolsRecord, options: { subraces?: readonly FiveEToolsRecord[] } = {}): Promise<MappedNote> {
  const source = sourceForRecord(record)
  const sizeCodes = Array.isArray(record.size)
    ? record.size.filter((s): s is string => typeof s === 'string')
    : ['M']

  // `ability` is not read, older-edition field is ignored.

  const traits = traitsFromEntries(record.entries)

  return {
    kind: 'species',
    name: record.name,
    markdown: await buildSpeciesMarkdown({
      name: record.name,
      source,
      edition: editionOf(record),
      sizeCodes,
      size: sizeLabel(sizeCodes),
      speed: speedLabel(record.speed),
      creatureType: creatureTypeFromRecord(record.creatureTypes),
      darkvision: darkvisionFromRecord(record.darkvision),
      traits,
      speciesSpellcasting: speciesSpellcastingFromRecord(record, traits),
      subraces: subracesOf(record, options.subraces ?? []),
    }),
  }
}

/**
 * A species' subraces as the lineages its fence offers (MYDND-333): the
 * loaded `subrace` records whose `raceName` and `raceSource` are this species,
 * by name. 5etools keeps a subrace apart from its species, so without this a
 * Wood Elf was never offered at all. A subrace with no name is the species'
 * own unnamed variant, not a choice, and is left out.
 */
function subracesOf(record: FiveEToolsRecord, subraces: readonly FiveEToolsRecord[]): SpeciesSubrace[] {
  const name = record.name.toLowerCase()
  const source = typeof record.source === 'string' ? record.source.toLowerCase() : ''
  return subraces
    .filter(subrace =>
      typeof subrace.name === 'string' && subrace.name.trim() !== ''
      && String(subrace.raceName ?? '').toLowerCase() === name
      && String(subrace.raceSource ?? '').toLowerCase() === source)
    .map(subrace => ({ name: subrace.name, traits: traitsFromEntries(subrace.entries) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
