/**
 * Builds the final Markdown representation of a normalized feat.
 *
 * Frontmatter stays flat for Obsidian properties, while detailed benefits are
 * emitted in the `vault-feat` YAML fence consumed by the feat catalog.
 */
import { abilitiesFromFence, countsFromFence } from '../../../compendium'
import { buildFrontmatter, buildHeading, renderEntityNote, toYaml } from './baseMarkdownBuilder'
import type { FeatBenefit, FeatMarkdownData } from '../helpers/featHelpers'
import { featTags } from '../helpers/featHelpers'

/**
 * Assembles frontmatter, prose body, and the structured benefits fence.
 *
 * @param data Normalized feat data supplied by the mapper coordinator.
 * @returns Complete Markdown text ending with a newline.
 */
export async function buildFeatMarkdown(data: FeatMarkdownData): Promise<string> {
  const body = buildBody(data)
  // Derived from the fence by the reader's own functions (MYDND-292), so the
  // list's "2 benefits · 1 on your sheet" counts what the drawer counts.
  const fence = { benefits: data.benefits }
  const abilities = abilitiesFromFence(fence)
  const counts = countsFromFence(fence)
  return renderEntityNote(
    buildFrontmatter({
      title: data.name,
      source: data.source,
      edition: data.edition,
      extra: {
        kind: data.kind,
        ...(data.prerequisite ? { prerequisite: data.prerequisite } : {}),
        ...(data.prerequisiteClass ? { prerequisite_class: data.prerequisiteClass } : {}),
        ...(abilities.length ? { abilities } : {}),
        benefit_count: counts.benefits,
        modelled_count: counts.modelled,
      },
      tags: featTags(data.kind, data.source),
      aliases: [data.name],
    }),
    body,
  )
}

/**
 * Builds the body heading, prose benefits, and structured YAML fence.
 *
 * @param data Normalized feat data.
 * @returns Markdown body without the outer frontmatter.
 */
function buildBody(data: FeatMarkdownData): string {
  return [
    buildHeading(data.name, `${data.kind}${data.prerequisite ? ` · ${data.prerequisite}` : ''}`, data.source),
    '',
    data.benefits.map(renderBenefitBody).join('\n\n'),
    '',
    '```vault-feat',
    toYaml({ benefits: data.benefits.map(fenceBenefit) }).trimEnd(),
    '```',
  ].join('\n')
}

/**
 * Renders one benefit for the readable Markdown body.
 *
 * @param benefit Structured benefit data.
 * @returns Heading-prefixed or plain benefit text.
 */
function renderBenefitBody(benefit: FeatBenefit): string {
  return `${benefit.name ? `**${benefit.name}.** ` : ''}${benefit.text}`
}

/**
 * One benefit as the fence holds it, written by the `yaml` package
 * (MYDND-292). The hand-rolled writer this replaces printed an effect's object
 * fields as `[object Object]`, so no nested effect could be written.
 *
 * @param benefit Structured benefit data.
 * @returns The benefit's fence fields, in order.
 */
function fenceBenefit(benefit: FeatBenefit): Record<string, unknown> {
  return {
    key: benefit.key,
    ...(benefit.name ? { name: benefit.name } : {}),
    text: benefit.text,
    ...(benefit.effects?.length ? { effects: benefit.effects } : {}),
  }
}
