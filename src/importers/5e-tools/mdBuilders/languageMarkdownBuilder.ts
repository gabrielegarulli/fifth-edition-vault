/**
 * Builds a language note (MYDND-332): flat frontmatter, a heading, the facts
 * as a list and the prose. No fence, as the exported notes have none.
 */
import type { LanguageMarkdownData } from '../helpers/languageHelpers'
import { buildFrontmatter, buildHeading, renderEntityNote } from './baseMarkdownBuilder'

const LABEL = { standard: 'Standard language', rare: 'Rare language', secret: 'Secret language', exotic: 'Exotic language' } as const

/**
 * Assembles the note. The bare tag `language` admits it to the Languages
 * catalog from the homebrew folder, and so to every language picker.
 *
 * @param data Normalised record data.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildLanguageMarkdown(data: LanguageMarkdownData): Promise<string> {
  const facts = [
    data.origin ? `- **Origin:** ${data.origin}` : null,
    data.script ? `- **Script:** ${data.script}` : null,
    data.typicalSpeakers.length ? `- **Typical speakers:** ${data.typicalSpeakers.join(', ')}` : null,
    data.dialects.length ? `- **Dialects:** ${data.dialects.join(', ')}` : null,
  ].filter((line): line is string => line !== null)
  const body = [
    buildHeading(data.name, data.languageType ? LABEL[data.languageType] : 'Language', data.source),
    ...(facts.length ? ['', facts.join('\n')] : []),
    ...(data.text.trim() ? ['', data.text] : []),
  ].join('\n')
  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra: {
        type: 'language',
        ...(data.languageType ? { language_type: data.languageType } : {}),
        ...(data.script ? { script: data.script } : {}),
        ...(data.typicalSpeakers.length ? { typical_speakers: data.typicalSpeakers } : {}),
        ...(data.origin ? { origin: data.origin } : {}),
        ...(data.page !== null ? { page: data.page } : {}),
      },
      tags: ['language'],
      aliases: [data.name],
    }),
    body,
  )
}
