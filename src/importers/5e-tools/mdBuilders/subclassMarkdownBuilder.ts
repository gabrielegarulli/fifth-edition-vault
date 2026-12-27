/**
 * Builds the final Markdown representation of a normalized subclass.
 *
 * Frontmatter stays flat for Obsidian properties. The structured
 * `vault-subclass` fence is consumed by the subclass catalog and character
 * builder.
 */
import { buildFrontmatter, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import { slugForNote } from '../helpers/mapperHelpers'
import { ordinal, subclassTags, type SubclassMarkdownData } from '../helpers/subclassHelpers'

/**
 * Assembles frontmatter, prose body, and the structured `vault-subclass` fence.
 *
 * @param data Normalized subclass data supplied by the mapper.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildSubclassMarkdown(data: SubclassMarkdownData): Promise<string> {
  const body = buildBody(data)
  const tags = subclassTags(data.className, data.source)
  const aliases = [
    data.name,
    `${data.className}: ${data.name}`,
    `${data.name} (${data.className})`,
  ]

  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra: {
        class: data.className,
        type: 'subclass',
        subclass_title: data.subclassTitle,
      },
      tags,
      aliases,
    }),
    body,
  )
}

function buildBody(data: SubclassMarkdownData): string {
  const classSlug = slugForNote(data.className)
  const lines: string[] = [
    `# ${data.name}`,
    `*Subclass for [[${classSlug}|${data.className}]] (${data.subclassTitle}) | Source: ${data.source}*`,
    '',
  ]

  if (data.preparedSpells.length > 0) {
    lines.push('### 📜 Always-Prepared Spells', '')
    lines.push('| Character Level | Spells |')
    lines.push('| :---: | :--- |')
    for (const row of data.preparedSpells) {
      lines.push(`| **${row.levelLabel}** | ${row.spells.join(', ')} |`)
    }
    lines.push('')
  }

  if (data.features.length > 0) {
    lines.push('### Archetype Feature Milestones', '')
    lines.push('| Level | Features Unlocked |')
    lines.push('| :---: | :--- |')
    for (const [level, names] of groupFeatureNamesByLevel(data)) {
      lines.push(`| **${ordinal(level)}** | ${names.join(', ')} |`)
    }
    lines.push('')
    lines.push('## Subclass Features', '')

    for (const feature of data.features) {
      lines.push(`### Level ${feature.level}: ${feature.name}`, '')
      if (feature.bodyDescription) {
        lines.push(feature.bodyDescription, '')
      }
    }
  }

  const fencePayload: Record<string, unknown> = {
    name: data.name,
    short_name: data.shortName,
    class_name: data.className,
    class_source: data.classSource,
    source: data.source,
    data: data.data,
    features: data.features.map(feature => ({
      name: feature.name,
      level: feature.level,
      description: feature.fenceDescription,
    })),
  }

  lines.push('```vault-subclass')
  lines.push(toYaml(fencePayload).trimEnd())
  lines.push('```')

  return lines.join('\n')
}

function groupFeatureNamesByLevel(data: SubclassMarkdownData): Array<[number, string[]]> {
  const byLevel = new Map<number, string[]>()
  for (const feature of data.features) {
    const list = byLevel.get(feature.level) ?? []
    list.push(feature.name)
    byLevel.set(feature.level, list)
  }
  return [...byLevel.entries()].sort((a, b) => a[0] - b[0])
}
