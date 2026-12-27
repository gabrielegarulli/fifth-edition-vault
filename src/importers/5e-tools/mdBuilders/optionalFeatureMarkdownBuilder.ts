/**
 * Builds an optional-feature note (MYDND-330): flat frontmatter for what the
 * catalog lists and filters on, the prose, and a `vault-optional-feature`
 * fence for the structured prerequisites and `consumes`.
 */
import type { OptionalFeatureMarkdownData } from '../helpers/optionalFeatureHelpers'
import { buildFrontmatter, buildHeading, renderEntityNote, toYaml } from './baseMarkdownBuilder'

/**
 * Assembles the note. The bare tag is `optional-feature`, which admits it to
 * the catalog from the homebrew folder.
 *
 * @param data Normalised record data.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildOptionalFeatureMarkdown(data: OptionalFeatureMarkdownData): Promise<string> {
  const kind = data.kind
  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra: {
        type: 'optional-feature',
        kind,
        feature_type: data.featureTypes,
        ...(data.page !== null ? { page: data.page } : {}),
        ...(data.prerequisiteText ? { prerequisite: data.prerequisiteText } : {}),
        ...(data.prerequisiteLevel !== null ? { prerequisite_level: data.prerequisiteLevel } : {}),
        ...(data.consumes ? { consumes: data.consumes.name } : {}),
      },
      tags: ['optional-feature'],
      aliases: [data.name],
    }),
    buildBody(data, kind),
  )
}

function buildBody(data: OptionalFeatureMarkdownData, kind: string): string {
  const lines = [buildHeading(data.name, kind, data.source), '']
  if (data.prerequisiteText) lines.push(`**Prerequisite:** ${data.prerequisiteText}`, '')
  lines.push(data.text)
  const fence: Record<string, unknown> = { feature_type: data.featureTypes }
  if (data.prerequisites.length) fence.prerequisites = data.prerequisites
  if (data.consumes) fence.consumes = data.consumes
  lines.push('', '```vault-optional-feature', toYaml(fence).trimEnd(), '```')
  return lines.join('\n')
}
