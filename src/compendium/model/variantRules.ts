import { createCatalog, str, strList, type Catalog, type CatalogRow } from '../../platform'
import type { ParseYaml, VaultSource } from '../../platform'

/**
 * The rules glossary and the variant rules (MYDND-421): one note each in
 * `variant-rules/`, as dnd-rules-engine's `export:rules` writes them.
 *
 * ```yaml
 * title: Cover
 * type: variant-rule
 * rule_type: C       # C core | O optional | V, VO, VV variant
 * source: XPHB
 * edition: 5.5e
 * tags: [variant-rule, 5-5e, xphb]
 * aliases: [Cover, Cover (2024)]
 * ```
 *
 * Only the search reads it: the vault has no page for these, so a result
 * opens the note. A note of several named parts (Weapon Mastery Properties,
 * Firearms) also has them in its fence, where `ruleSection` finds one by name.
 */
export interface VariantRuleRow extends CatalogRow {
  edition: string | null
  ruleType: string | null
  tags: string[]
  aliases: string[]
}

/** One part of a ` ```vault-rule ` fence, which is a list of them. The opening one has no name. */
export interface RuleSection {
  key?: string
  name?: string
  text?: string
}

export type VariantRuleCatalog = Catalog<VariantRuleRow, RuleSection[]>

export function createVariantRules(source: VaultSource, parseYaml: ParseYaml): VariantRuleCatalog {
  return createCatalog<VariantRuleRow, RuleSection[]>(source, parseYaml, {
    folder: 'variant-rules',
    tag: 'variant-rule',
    fence: 'vault-rule',
    row: note => {
      const fm = note.frontmatter
      const name = str(fm.title)
      if (!name) return null
      return {
        id: note.slug,
        path: note.path,
        name,
        source: str(fm.source),
        edition: str(fm.edition),
        ruleType: str(fm.rule_type),
        tags: strList(fm.tags),
        aliases: strList(fm.aliases),
      }
    },
  })
}

/** `C` is the core rules, `O` an optional one; every other spelling (`V`, `VO`, `Variant Rule`) is a variant. */
export function ruleTypeLabel(ruleType: string | null): string {
  if (ruleType === 'C') return 'Core rule'
  if (ruleType === 'O') return 'Optional rule'
  return 'Variant rule'
}

/**
 * A fence's part by its name, whatever the case: its text, or null for none.
 * `unknown` because the fence is a person's YAML: it may be no list at all.
 */
export function ruleSection(fence: unknown, name: string): string | null {
  if (!Array.isArray(fence)) return null
  const wanted = name.trim().toLowerCase()
  const parts: readonly unknown[] = fence
  for (const part of parts) {
    if (!part || typeof part !== 'object' || !('name' in part) || !('text' in part)) continue
    if (str(part.name)?.trim().toLowerCase() === wanted) return str(part.text)
  }
  return null
}
