/**
 * Builds final Markdown for normalized 5etools shield and armor records.
 */
import { buildItemFrontmatter, buildItemBody, assembleItemNote } from '../itemMarkdownBuilder'
import { armorTags, type ArmorMarkdownData } from '../../helpers/items/armorHelpers'

/**
 * Assembles a complete armor or shield Markdown note.
 *
 * @param data Normalized armor or shield values.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildArmorMarkdown(data: ArmorMarkdownData): Promise<string> {
  const body = buildItemBody({
    name: data.name,
    subtitle: data.itemType,
    source: data.source,
    vaultItemData: {
      weight: data.weight ?? undefined,
      ac: data.ac ?? undefined,
      strength: data.strength ?? undefined,
      stealth_disadvantage: data.stealthDisadvantage || undefined,
    },
  })

  return assembleItemNote(
    buildItemFrontmatter({
      name: data.name,
      source: data.source,
      edition: data.edition,
      itemType: data.itemType,
      costCp: data.costCp,
      weight: data.weight,
      extra: {
        ...(data.ac !== null ? { ac: data.ac } : {}),
        ...(data.strength !== null ? { strength: data.strength } : {}),
        ...(data.stealthDisadvantage ? { stealth_disadvantage: true } : {}),
      },
      tags: armorTags(data.itemType, data.source),
    }),
    body,
  )
}
