/**
 * Builds a condition or disease note (MYDND-330): flat frontmatter, a heading
 * and the prose. No fence, as the exported notes have none.
 */
import type { ConditionMarkdownData } from '../helpers/conditionHelpers'
import { buildFrontmatter, buildHeading, renderEntityNote } from './baseMarkdownBuilder'

const LABEL = { condition: 'Condition', disease: 'Disease' } as const

/**
 * Assembles the note. The bare tag is the kind, `condition` or `disease`,
 * which is what admits it to its catalog from the homebrew folder; `type`
 * says the same, as the exported notes do.
 *
 * @param data Normalised record data.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildConditionMarkdown(data: ConditionMarkdownData): Promise<string> {
  const subtitle = data.diseaseType ? `${LABEL[data.kind]} · ${data.diseaseType}` : LABEL[data.kind]
  const body = [buildHeading(data.name, subtitle, data.source), '', data.text].join('\n')
  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra: {
        type: data.kind,
        ...(data.page !== null ? { page: data.page } : {}),
        ...(data.diseaseType ? { disease_type: data.diseaseType } : {}),
      },
      tags: [data.kind],
      aliases: [data.name],
    }),
    body,
  )
}
