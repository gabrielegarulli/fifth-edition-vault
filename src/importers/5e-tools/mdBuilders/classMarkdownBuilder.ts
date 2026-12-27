/**
 * Builds the final Markdown representation of a normalized class.
 *
 * Frontmatter stays flat for Obsidian properties. The structured
 * `vault-class` fence is consumed by the class catalog and character builder.
 */
import { buildFrontmatter, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import { classTags, type ClassMarkdownData } from '../helpers/classHelpers'
import { normalizeVaultSkillList } from '../helpers/mapperHelpers'

/**
 * Assembles frontmatter, prose body, and the structured `vault-class` fence.
 *
 * @param data Normalized class data supplied by the mapper.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildClassMarkdown(data: ClassMarkdownData): Promise<string> {
  const body = buildBody(data)
  const tags = classTags(data.hitDie, data.source)

  const extra: Record<string, unknown> = {
    type: 'class',
    hit_die: `d${data.hitDie}`,
  }
  if (data.primaryAbility) extra.primary_ability = data.primaryAbility
  if (data.savingThrows.length > 0) extra.saving_throws = data.savingThrows
  if (data.spellcastingAbility) extra.spellcasting_ability = data.spellcastingAbility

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

function buildBody(data: ClassMarkdownData): string {
  const subtitleParts = [`Hit Die: d${data.hitDie}`]
  if (data.primaryAbility) subtitleParts.push(`Primary Ability: ${data.primaryAbility}`)
  if (data.spellcastingAbility) subtitleParts.push(`Spellcasting: ${data.spellcastingAbility}`)
  subtitleParts.push(`Source: ${data.source}`)

  const lines: string[] = [
    `# ${data.name}`,
    `*${subtitleParts.join(' | ')}*`,
    '',
    `**Saving Throws:** ${data.savingThrows.length > 0 ? data.savingThrows.join(', ') : 'None'}  `,
    `**Armor Training:** ${data.armorTraining.length > 0 ? data.armorTraining.join(', ') : 'None'}  `,
    `**Weapon Proficiencies:** ${data.weaponProficiencies.length > 0 ? data.weaponProficiencies.join(', ') : 'None'}  `,
    `**Tool Proficiencies:** ${data.toolProficiencies.length > 0 ? data.toolProficiencies.join(', ') : 'None'}  `,
  ]

  if (data.skillSummary) {
    lines.push(`**Skills:** ${data.skillSummary}  `)
  }
  if (data.startingEquipmentText) {
    lines.push(`**Starting Equipment:** ${data.startingEquipmentText}`)
  }
  if (data.multiclassSummary) {
    lines.push('', `**Multiclassing Proficiencies Gained:** ${data.multiclassSummary}`)
  }

  lines.push('', '## Level Progression (Levels 1–20)', '')
  const { headers, rows } = data.progressionTable
  lines.push(`| ${headers.join(' | ')} |`)
  lines.push(`| ${headers.map((_, i) => (i === 0 || i === 2 ? ':---' : ':---:')).join(' | ')} |`)
  for (const row of rows) {
    lines.push(`| ${row.join(' | ')} |`)
  }
  lines.push('')

  if (data.features.length > 0) {
    lines.push('## Class Features', '')
    for (const feature of data.features) {
      lines.push(`### Level ${feature.level}: ${feature.name}`, '')
      if (feature.bodyDescription) {
        lines.push(feature.bodyDescription, '')
      }
    }
  }

  const fencePayload: Record<string, unknown> = {
    name: data.name,
    source: data.source,
    edition: data.edition,
    hit_die: data.hitDie,
  }
  if (data.spellcastingAbility) {
    fencePayload.spellcasting_ability = data.spellcastingAbility.toLowerCase()
  }
  fencePayload.data = normalizeVaultClassSkills(data.data)
  fencePayload.features = data.features.map(feature => ({
    name: feature.name,
    level: feature.level,
    description: feature.fenceDescription,
    ...(feature.choices ? { choices: feature.choices } : {}),
  }))

  lines.push('```vault-class')
  lines.push(toYaml(fencePayload).trimEnd())
  lines.push('```')

  return lines.join('\n')
}

function normalizeVaultClassSkills(data: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...data }
  if (isRecord(normalized.skillChoices)) {
    normalized.skillChoices = {
      ...normalized.skillChoices,
      options: normalizeVaultSkillList(normalized.skillChoices.options),
    }
  }
  if (isRecord(normalized.multiclassProficiencies) && isRecord(normalized.multiclassProficiencies.skills)) {
    normalized.multiclassProficiencies = {
      ...normalized.multiclassProficiencies,
      skills: {
        ...normalized.multiclassProficiencies.skills,
        options: normalizeVaultSkillList(normalized.multiclassProficiencies.skills.options),
      },
    }
  }
  return normalized
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
