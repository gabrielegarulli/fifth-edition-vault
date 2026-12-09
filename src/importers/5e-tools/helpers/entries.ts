/**
 * The one 5etools `entries` renderer (MYDND-291).
 *
 * 5etools prose is a tree: strings, named `entries` blocks, lists, tables,
 * insets, quotes, option groups, and a few rules widgets (`abilityDc`). Each
 * mapper used to walk it with its own subset, so a table in a spell or an
 * inset in a feat simply vanished. {@link renderEntries} walks all of it; a
 * mapper passes its inline-tag converter and how it heads a named block.
 *
 * Output is Markdown: blocks separated by a blank line, run-in names
 * (`**Name.** text`), `-` bullets, pipe tables, `>` blockquotes.
 *
 * Pure: no Obsidian, no vault.
 */
import { abilityName, stringValue } from './mapperHelpers'

/** How {@link renderEntries} renders text and names. */
export interface EntriesOptions {
  /** Converts one string's inline tags. */
  tags: (text: string) => string
  /**
   * How a named block is introduced: `bold` is `**Name.** text` (items, feats),
   * `plain` is `Name. text` (spells, monsters — the statblock bolds names itself).
   */
  names?: 'bold' | 'plain'
}

/** A table normalised for Markdown. */
export interface EntriesTable {
  /** Optional caption, shown above the table. */
  caption: string
  /** Readable column headers; may be empty strings. */
  headers: string[]
  /** Ordered rows of cell text. */
  rows: { cells: string[] }[]
}

/**
 * Renders a 5etools `entries` value (string, array or node) to Markdown.
 *
 * @param value Raw entries.
 * @param options Tag converter and naming style.
 * @returns Markdown blocks separated by blank lines.
 */
export function renderEntries(value: unknown, options: EntriesOptions): string {
  return renderBlock(value, options).replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * Renders a 5etools table node to a Markdown pipe table, with its caption.
 *
 * @param table Raw table node (`colLabels`, `rows`, optional `caption`).
 * @param tags Inline-tag converter for cells.
 * @returns Markdown, or an empty string for a table with no rows or headers.
 */
export function renderTable(table: Record<string, unknown>, tags: (text: string) => string): string {
  return tableMarkdown(normaliseTable(table, tags))
}

/**
 * Normalises a raw 5etools table: headers, rows of plain cell text, caption.
 *
 * @param table Raw table node.
 * @param tags Inline-tag converter for cells.
 * @returns The normalised table.
 */
export function normaliseTable(table: Record<string, unknown>, tags: (text: string) => string): EntriesTable {
  const headers = Array.isArray(table.colLabels)
    ? table.colLabels.map(label => typeof label === 'string' ? tags(label) : '')
    : []
  const rows = Array.isArray(table.rows)
    ? table.rows.flatMap(row => {
      const cells = Array.isArray(row)
        ? row
        : row && typeof row === 'object' && Array.isArray((row as Record<string, unknown>).row)
          ? (row as { row: unknown[] }).row
          : null
      return cells ? [{ cells: cells.map(cell => cellText(cell, tags)) }] : []
    })
    : []
  const caption = typeof table.caption === 'string' ? tags(table.caption) : ''
  return { caption, headers, rows }
}

/**
 * Builds a Markdown pipe table. A table without headers gets blank ones, so
 * the rows still render as a table. `|` inside a cell (a wiki link's alias) is
 * escaped, as Obsidian requires inside a table.
 *
 * @param table Normalised table.
 * @returns Markdown, or an empty string when there is nothing to show.
 */
export function tableMarkdown(table: EntriesTable): string {
  const width = Math.max(table.headers.length, ...table.rows.map(row => row.cells.length))
  if (width === 0 || (!table.headers.length && !table.rows.length)) return ''
  const pad = (cells: string[]) => Array.from({ length: width }, (_, index) => escapeCell(cells[index] ?? ''))
  const lines = [
    `| ${pad(table.headers).join(' | ')} |`,
    `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
    ...table.rows.map(row => `| ${pad(row.cells).join(' | ')} |`),
  ]
  return [table.caption ? `**${table.caption}**` : '', lines.join('\n')].filter(Boolean).join('\n\n')
}

/**
 * Renders any entries value as a sequence of blocks.
 */
function renderBlock(value: unknown, options: EntriesOptions): string {
  if (typeof value === 'string') return options.tags(value)
  if (Array.isArray(value)) return value.map(entry => renderBlock(entry, options)).filter(Boolean).join('\n\n')
  if (!value || typeof value !== 'object') return ''
  return renderNode(value as Record<string, unknown>, options)
}

/**
 * Renders one typed node.
 */
function renderNode(node: Record<string, unknown>, options: EntriesOptions): string {
  const type = typeof node.type === 'string' ? node.type : ''
  switch (type) {
    case 'list':
      return renderList(node, options)
    case 'table':
      return renderTable(node, options.tags)
    case 'tableGroup':
      return Array.isArray(node.tables)
        ? node.tables.map(table => table && typeof table === 'object' ? renderTable(table as Record<string, unknown>, options.tags) : '').filter(Boolean).join('\n\n')
        : ''
    case 'inset':
    case 'insetReadaloud':
    case 'variant':
    case 'variantInner':
    case 'variantSub':
      return blockquote(named(node, options, type.startsWith('variant') ? 'Variant: ' : ''))
    case 'quote':
      return blockquote(renderQuote(node, options))
    case 'abilityDc':
      return abilityFormula(node, options, 'save DC', '8 + your Proficiency Bonus + ')
    case 'abilityAttackMod':
      return abilityFormula(node, options, 'attack modifier', 'your Proficiency Bonus + ')
    case 'refClassFeature':
    case 'refSubclassFeature': {
      // A feature that lists the features it grants (fifth-edition-vault#43).
      const reference = stringValue(node.classFeature) ?? stringValue(node.subclassFeature) ?? ''
      const name = reference.split('|')[0]?.trim() ?? ''
      return name ? `*See ${type === 'refClassFeature' ? 'Class' : 'Subclass'} Feature: **${name}***` : ''
    }
    case 'refOptionalfeature': {
      const reference = stringValue(node.optionalfeature) ?? ''
      return reference.split('|')[0]?.trim() ?? ''
    }
    case 'inline':
    case 'inlineBlock':
      return Array.isArray(node.entries) ? node.entries.map(entry => renderBlock(entry, options)).join('') : ''
    case 'link':
      return typeof node.text === 'string' ? options.tags(node.text) : ''
    case 'bonus':
      return typeof node.value === 'number' ? signedNumber(node.value) : ''
    case 'bonusSpeed':
      return typeof node.value === 'number' ? `${signedNumber(node.value)} ft.` : ''
    case 'dice':
      return diceText(node)
    case 'hr':
      return '---'
    case 'image':
    case 'gallery':
    case 'statblock':
    case 'statblockInline':
    case 'spellcasting':
    case 'homebrew':
      return ''
  }
  // `entries`, `section`, `options`, `item`, `itemSub`, `itemSpell`,
  // `flowchart`, `flowBlock` and untyped nodes: a name and a body.
  if (Array.isArray(node.rows) && Array.isArray(node.colLabels)) return renderTable(node, options.tags)
  return named(node, options)
}

/**
 * Renders a node's name and body as a run-in heading, or the body alone.
 * A body that starts with a block (a list, a table, a quote, a bold heading)
 * goes on its own line after the name.
 */
function named(node: Record<string, unknown>, options: EntriesOptions, prefix = ''): string {
  const body = nodeBody(node, options)
  const rawName = stringValue(node.name)
  if (!rawName) return body
  const name = `${prefix}${options.tags(rawName).replace(/[.:]\s*$/, '').trim()}`
  // A name 5etools writes with a colon keeps it: a background's
  // "Ability Scores:" list, as the exporter's notes show it.
  const stop = /:\s*$/.test(rawName) ? ':' : '.'
  const heading = options.names === 'plain' ? `${name}${stop}` : `**${name}${stop}**`
  if (!body) return heading
  return /^(- |\| |> |\*\*)/.test(body) ? `${heading}\n\n${body}` : `${heading} ${body}`
}

/**
 * The prose of a node: its `entry` string, its `entries`, or its string `items`.
 */
function nodeBody(node: Record<string, unknown>, options: EntriesOptions): string {
  const parts: string[] = []
  if (typeof node.entry === 'string') parts.push(options.tags(node.entry))
  else if (node.entry && typeof node.entry === 'object') parts.push(renderBlock(node.entry, options))
  if (node.entries !== undefined) parts.push(renderBlock(node.entries, options))
  else if (typeof node.items === 'string') parts.push(options.tags(node.items))
  return parts.filter(Boolean).join('\n\n')
}

/**
 * Renders a list node as `-` bullets; a multi-line item's continuation lines
 * are indented so they stay inside the bullet.
 */
function renderList(node: Record<string, unknown>, options: EntriesOptions): string {
  if (!Array.isArray(node.items)) return typeof node.items === 'string' ? options.tags(node.items) : ''
  return node.items
    .map(item => renderBlock(item, options).trim())
    .filter(Boolean)
    .map(text => `- ${text.split('\n').join('\n  ')}`)
    .join('\n')
}

/**
 * A quote's body, then its attribution.
 */
function renderQuote(node: Record<string, unknown>, options: EntriesOptions): string {
  const body = renderBlock(node.entries, options)
  const by = typeof node.by === 'string' ? options.tags(node.by) : ''
  const from = typeof node.from === 'string' ? options.tags(node.from) : ''
  const attribution = [by, from].filter(Boolean).join(', ')
  return attribution ? `${body}\n\n— ${attribution}` : body
}

/**
 * `abilityDc` / `abilityAttackMod`: "**Spell save DC** = 8 + your Proficiency
 * Bonus + your Intelligence modifier".
 */
function abilityFormula(node: Record<string, unknown>, options: EntriesOptions, label: string, base: string): string {
  const name = stringValue(node.name) ?? ''
  const abilities = Array.isArray(node.attributes)
    ? node.attributes.filter((value): value is string => typeof value === 'string').map(abilityName)
    : []
  if (!abilities.length) return ''
  const heading = `${name} ${label}`.trim()
  const formula = `${base}your ${abilities.join(' or ')} modifier`
  return options.names === 'plain' ? `${heading} = ${formula}` : `**${heading}** = ${formula}`
}

/**
 * Prefixes each line with `> `, keeping blank lines inside the quote.
 */
function blockquote(text: string): string {
  if (!text) return ''
  return text.split('\n').map(line => line ? `> ${line}` : '>').join('\n')
}

/**
 * The text of one table cell: a string, a number, a roll range, or a nested entry.
 */
function cellText(cell: unknown, tags: (text: string) => string): string {
  if (typeof cell === 'string') return tags(cell)
  if (typeof cell === 'number') return String(cell)
  if (!cell || typeof cell !== 'object') return ''
  const object = cell as Record<string, unknown>
  const roll = object.roll && typeof object.roll === 'object' ? object.roll as Record<string, unknown> : null
  if (roll) {
    if (typeof roll.exact === 'number') return String(roll.exact)
    if (typeof roll.min === 'number' && typeof roll.max === 'number') return `${roll.min}–${roll.max}`
  }
  if (object.entry !== undefined) return renderBlock(object.entry, { tags }).replace(/\n+/g, ' ')
  return renderBlock(object, { tags }).replace(/\n+/g, ' ')
}

/**
 * A `dice` node's `toRoll` as `1d6 + 2d4`.
 */
function diceText(node: Record<string, unknown>): string {
  if (!Array.isArray(node.toRoll)) return ''
  return node.toRoll
    .map(die => {
      if (!die || typeof die !== 'object') return ''
      const { number, faces, modifier } = die as Record<string, unknown>
      if (typeof number !== 'number' || typeof faces !== 'number') return ''
      const mod = typeof modifier === 'number' && modifier !== 0 ? ` ${modifier > 0 ? '+' : '-'} ${Math.abs(modifier)}` : ''
      return `${number}d${faces}${mod}`
    })
    .filter(Boolean)
    .join(' + ')
}

function escapeCell(text: string): string {
  return text.replace(/\n+/g, ' ').replace(/(?<!\\)\|/g, '\\|')
}

function signedNumber(value: number): string {
  return value >= 0 ? `+${value}` : String(value)
}
