/**
 * Builds the final Markdown representation of a normalized background.
 *
 * Frontmatter stays flat for Obsidian properties. The structured
 * `vault-background` fence is consumed by the background catalog and the
 * character builder; it carries the raw 5e-tools ability, skill-proficiency,
 * tool-proficiency, and starting-equipment data verbatim so the builder and
 * equipment step can interpret them without re-parsing.
 *
 * Fields that are absent (older-edition backgrounds without an origin feat
 * or ability scores) are simply omitted — the builder treats them as empty.
 */
import { buildFrontmatter, buildHeading, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import { backgroundTags, type BackgroundMarkdownData } from '../helpers/backgroundHelpers'
import { ABILITY_NAMES, isUnknownArray, normalizeVaultSkillList, normalizeVaultSkillName } from '../helpers/mapperHelpers'

/**
 * Assembles frontmatter, prose body, and the structured `vault-background` fence.
 *
 * @param data Normalized background data supplied by the mapper.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildBackgroundMarkdown(data: BackgroundMarkdownData): Promise<string> {
  const body = buildBody(data)
  const tags = backgroundTags(data.abilities, data.originFeat, data.source)
  const extra: Record<string, unknown> = {}
  if (data.originFeat) extra.origin_feat = data.originFeat
  if (data.abilities.length) extra.abilities = data.abilities
  if (data.skillProficiencies.length) extra.skill_proficiencies = data.skillProficiencies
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

// ---------------------------------------------------------------------------
// Subtitle
// ---------------------------------------------------------------------------

function buildSubtitle(data: BackgroundMarkdownData): string {
  const abilityLabel =
    data.abilities.length > 0
      ? data.abilities.map(a => ABILITY_NAMES[a] ?? a).join('/')
      : null
  const featLabel = data.originFeat ?? null

  if (abilityLabel && featLabel) return `${abilityLabel} · ${featLabel}`
  if (abilityLabel) return abilityLabel
  if (featLabel) return featLabel
  return 'Background'
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

function buildBody(data: BackgroundMarkdownData): string {
  const lines: string[] = [
    buildHeading(data.name, buildSubtitle(data), data.source),
    '',
  ]

  // Prose overview (the first trait's text, rendered as plain bullet list)
  const overview = data.traits[0]
  if (overview?.text) {
    lines.push(overview.text)
    lines.push('')
  }

  // The fence, written by the `yaml` package (state-layer rule 3): the
  // traits, then 5etools' own grant arrays verbatim, skills normalised.
  lines.push('```vault-background')
  lines.push(toYaml({
    traits: data.traits.map(trait => ({
      key: trait.key,
      ...(trait.name ? { name: trait.name } : {}),
      text: trait.text,
    })),
    ...(data.rawAbility != null ? { ability_options: data.rawAbility } : {}),
    ...(data.rawSkillProficiencies != null
      ? { skill_proficiencies: normalizeVaultSkillProficiencies(data.rawSkillProficiencies) }
      : {}),
    ...(data.rawToolProficiencies != null ? { tool_proficiencies: data.rawToolProficiencies } : {}),
    ...(data.rawStartingEquipment != null ? { starting_equipment: data.rawStartingEquipment } : {}),
  }).trimEnd())
  lines.push('```')

  // Additional named sections (feature, characteristics, etc.) after the fence
  for (const trait of data.traits.slice(1)) {
    lines.push('')
    lines.push(`### ${trait.name ?? trait.key}`)
    lines.push('')
    lines.push(trait.text)
  }

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizeVaultSkillProficiencies(value: unknown): unknown {
  if (!isUnknownArray(value)) return value
  return value.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
    const normalized: Record<string, unknown> = {}
    for (const [key, skillValue] of Object.entries(entry as Record<string, unknown>)) {
      if (key === 'choose' && skillValue && typeof skillValue === 'object' && !Array.isArray(skillValue)) {
        const choose = skillValue as Record<string, unknown>
        normalized[key] = Array.isArray(choose.from)
          ? { ...choose, from: normalizeVaultSkillList(choose.from) }
          : choose
      } else {
        normalized[normalizeVaultSkillName(key)] = skillValue
      }
    }
    return normalized
  })
}
