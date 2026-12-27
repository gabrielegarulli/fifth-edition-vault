/**
 * Shared primitives and abstractions for all item subtype Markdown builders.
 */
import type { Edition } from '../helpers/edition'
import { buildFrontmatter, buildHeading, renderEntityNote, toYaml } from './baseMarkdownBuilder'

export { buildHeading, toYaml }

export interface ItemFrontmatterOptions {
  name: string
  source: string
  edition: Edition
  itemType: string
  prefixExtra?: Record<string, unknown>
  costCp?: number | null
  weight?: number | null
  extra?: Record<string, unknown>
  tags: string[]
  aliases?: string[]
}

/**
 * Builds frontmatter object for an item note, automatically populating standard
 * item properties (`item_type`, `prefixExtra`, `cost_cp`, `weight`, `extra`, `tags`, `aliases`).
 */
export function buildItemFrontmatter(options: ItemFrontmatterOptions): Record<string, unknown> {
  const commonExtra: Record<string, unknown> = {
    item_type: options.itemType,
    ...options.prefixExtra,
    ...(typeof options.costCp === 'number' ? { cost_cp: options.costCp } : {}),
    ...(typeof options.weight === 'number' ? { weight: options.weight } : {}),
    ...options.extra,
  }

  return buildFrontmatter({
    title: options.name,
    source: options.source,
    edition: options.edition,
    extra: commonExtra,
    tags: options.tags,
    aliases: options.aliases ?? [options.name],
  })
}

/**
 * Wraps a structured object in a YAML fence, ```vault-item unless named,
 * written by the `yaml` package. It is the only way a fence is written here
 * (MYDND-293): the hand-built `vaultItemLines` it replaced are gone.
 * Returns an empty array when there are no defined fields.
 */
export function buildVaultItemYamlFence(data: Record<string, unknown>, fence: 'vault-item' | 'vault-magic-item' = 'vault-item'): string[] {
  const entries = Object.entries(data).filter(([, value]) => value !== undefined)
  if (entries.length === 0) return []
  return ['```' + fence, toYaml(Object.fromEntries(entries)).trimEnd(), '```']
}

export interface ItemBodyOptions {
  name: string
  subtitle: string
  source: string
  bodyText?: string
  proseLines?: string[]
  customSections?: string[]
  /** The ```vault-item fence's fields; an `undefined` one is left out. */
  vaultItemData?: Record<string, unknown>
}

/**
 * Assembles a standard item body:
 * 1. # Title
 * 2. *Subtitle | Source: ...*
 * 3. Optional prose lines or bodyText
 * 4. Optional customSections
 * 5. Optional ```vault-item fence
 */
export function buildItemBody(options: ItemBodyOptions): string {
  const lines = [buildHeading(options.name, options.subtitle, options.source)]
  if (options.proseLines && options.proseLines.length > 0) {
    lines.push('', ...options.proseLines)
  }
  if (options.bodyText) {
    lines.push('', options.bodyText)
  }
  if (options.customSections && options.customSections.length > 0) {
    lines.push('', ...options.customSections)
  }
  const vaultBlock = buildVaultItemYamlFence(options.vaultItemData ?? {})
  if (vaultBlock.length > 0) {
    lines.push('', ...vaultBlock)
  }
  return lines.join('\n')
}

/**
 * Assembles frontmatter object and body string into a complete Markdown note ending in newline.
 */
export function assembleItemNote(frontmatter: Record<string, unknown>, body: string): Promise<string> {
  return renderEntityNote(frontmatter, body)
}
