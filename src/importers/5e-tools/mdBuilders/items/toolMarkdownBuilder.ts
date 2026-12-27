/**
 * Builds final Markdown for normalized 5etools tools and instruments.
 */
import { buildItemFrontmatter, buildItemBody, assembleItemNote } from '../itemMarkdownBuilder'
import { toolTags, type ToolMarkdownData } from '../../helpers/items/toolHelpers'

/**
 * Assembles a complete tool or instrument Markdown note.
 *
 * @param data Normalized tool values.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildToolMarkdown(data: ToolMarkdownData): Promise<string> {
  const body = buildItemBody({
    name: data.name,
    subtitle: data.itemType,
    source: data.source,
    proseLines: [
      ...(data.ability ? [`- Ability: ${data.ability}`] : []),
      ...data.utilizes.map((value: string) => `- Utilize: ${value}`),
      ...data.crafts.map((value: string) => `- Craft: ${value}`),
    ],
    vaultItemData: { weight: data.weight ?? undefined },
  })

  return assembleItemNote(
    buildItemFrontmatter({
      name: data.name,
      source: data.source,
      edition: data.edition,
      itemType: data.itemType,
      costCp: data.costCp,
      weight: data.weight,
      tags: toolTags(data.itemType, data.source),
    }),
    body,
  )
}
