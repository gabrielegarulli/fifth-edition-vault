/**
 * Builds the final Markdown representation of a normalized species.
 *
 * Frontmatter stays flat for Obsidian properties. The structured
 * `vault-species` fence is consumed by the species catalog and character
 * builder; it carries the parsed traits for each species.
 */
import { buildFrontmatter, buildHeading, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import { speciesTags, type SpeciesMarkdownData } from '../helpers/speciesHelpers'

/**
 * Input for the species Markdown builder.
 * Extends `SpeciesMarkdownData` with the raw `sizeCodes` needed for tag generation.
 */
export interface SpeciesBuilderInput extends SpeciesMarkdownData {
  /** Raw 5e-tools size codes (e.g. `['M']`), used to derive `size/medium` tags. */
  sizeCodes: string[]
}

/**
 * Assembles frontmatter, prose body, and the structured `vault-species` fence.
 *
 * @param data Normalized species data supplied by the mapper.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildSpeciesMarkdown(data: SpeciesBuilderInput): Promise<string> {
  const body = buildBody(data)
  const tags = speciesTags(data.sizeCodes, data.source)
  const extra: Record<string, unknown> = {
    size: data.size,
    speed: data.speed,
  }
  if (data.creatureType) extra.creature_type = data.creatureType
  if (data.darkvision !== null) extra.darkvision = data.darkvision
  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra,
      tags,
      aliases: [data.name],
    }),
    body,
  )
}

function buildBody(data: SpeciesBuilderInput): string {
  const lines: string[] = [buildHeading(data.name, buildSubtitle(data), data.source), '']

  // Prose overview: each trait rendered as "**Name.** text" paragraph
  for (const trait of data.traits) {
    const paragraphs = trait.text.split('\n\n')
    // First paragraph gets the bold name prefix
    lines.push(`**${trait.name}.** ${paragraphs[0]}`)
    for (const para of paragraphs.slice(1)) {
      lines.push('')
      lines.push(para)
    }
    lines.push('')
  }

  // The fence, written by the `yaml` package (state-layer rule 3).
  lines.push('```vault-species')
  lines.push(toYaml({
    traits: data.traits.map(trait => ({
      key: trait.key,
      name: trait.name,
      text: trait.text,
      ...(trait.level !== undefined ? { level: trait.level } : {}),
    })),
    ...(data.speciesSpellcasting ? { speciesSpellcasting: data.speciesSpellcasting } : {}),
    ...(data.subraces?.length ? { subraces: data.subraces } : {}),
  }).trimEnd())
  lines.push('```')

  return lines.join('\n')
}

function buildSubtitle(data: SpeciesBuilderInput): string {
  return `${data.size}, ${data.speed}`
}
