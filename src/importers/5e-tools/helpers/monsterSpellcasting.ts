/**
 * A 5etools `spellcasting` array into statblock entries (MYDND-451).
 *
 * Follows 5etools' own `_renderSpellcasting_getEntries`: which lists a
 * spellcasting block may hold, that a `hidden` one is said by the header
 * already, and what each is called. The labels are dnd-rules-engine's
 * (`monsterNote.ts` `renderSpellcasting`), so an imported statblock reads as
 * an exported one; the lists the engine leaves out are labelled to match.
 *
 * Pure: no Obsidian, no vault.
 */
import { isRecord } from './mapperHelpers'
import { entriesText, preprocessMonsterTags, type MonsterEntry } from './monsterHelpers'

/** The statblock sections a spellcasting block can land in, by its `displayAs`. */
export interface SpellcastingSections {
  traits: MonsterEntry[]
  actions: MonsterEntry[]
  bonusActions: MonsterEntry[]
  reactions: MonsterEntry[]
  legendaryActions: MonsterEntry[]
}

/**
 * The lists keyed by a number of uses, in the order they are printed. A key
 * ending in `e` is that many uses of *each* spell; without it, the uses are
 * shared by the whole list.
 */
const USES_LABELS: ReadonlyArray<[key: string, label: (uses: string) => string]> = [
  ['recharge', uses => (Number(uses) >= 6 ? 'Recharge 6' : `Recharge ${uses}–6`)],
  ['charges', uses => `${uses} ${uses === '1' ? 'Charge' : 'Charges'}`],
  ['rest', uses => `${uses}/Short or Long Rest`],
  ['restLong', uses => `${uses}/Long Rest`],
  ['daily', uses => `${uses}/Day`],
  ['weekly', uses => `${uses}/Week`],
  ['monthly', uses => `${uses}/Month`],
  ['yearly', uses => `${uses}/Year`],
]

/**
 * Adds each spellcasting block to the section its `displayAs` names, an
 * action when it names none.
 *
 * @param spellcasting Raw 5etools `spellcasting`.
 * @param sections The statblock's sections, added to in place.
 */
export function mergeSpellcasting(spellcasting: unknown, sections: SpellcastingSections): void {
  if (!Array.isArray(spellcasting)) return
  for (const entry of spellcasting) {
    if (!isRecord(entry)) continue
    const name = typeof entry.name === 'string' ? preprocessMonsterTags(entry.name) : 'Spellcasting'
    sectionFor(entry.displayAs, sections).push({ name, desc: formatSpellcasting(entry) })
  }
}

function sectionFor(displayAs: unknown, sections: SpellcastingSections): MonsterEntry[] {
  switch (displayAs) {
    case 'trait':
      return sections.traits
    case 'bonus':
      return sections.bonusActions
    case 'reaction':
      return sections.reactions
    case 'legendary':
      return sections.legendaryActions
    default:
      return sections.actions
  }
}

/**
 * The lists the block's text already says ("The lich casts Shield"): the ones
 * 5etools marks `hidden`. Six homebrew blocks hide a list their text does not
 * name, and there the list is kept, or the spell would be nowhere (MYDND-487).
 * A `{@filter …|spells|…}` ("any cleric spell") names all of its list. The engine's `monsterNote.ts` has the same rule.
 */
function hiddenLists(entry: Record<string, unknown>): ReadonlySet<unknown> {
  const said = JSON.stringify([entry.headerEntries ?? [], entry.footerEntries ?? []]).toLowerCase()
  const anySpell = /{@filter [^}|]*\|spells\|/.test(said)
  const named = (spell: string) => anySpell || said.includes((/{@spell ([^}|]+)/.exec(spell)?.[1] ?? spell).toLowerCase().trim())
  const hidden = Array.isArray(entry.hidden) ? (entry.hidden as unknown[]) : []
  return new Set(hidden.filter(key => typeof key !== 'string' || spellsIn(entry[key]).every(named)))
}

/** Every spell a list holds, however it is keyed: by uses, or by level with its slots. */
function spellsIn(value: unknown): string[] {
  if (Array.isArray(value)) return spellEntries(value)
  if (!isRecord(value)) return []
  return Object.values(value).flatMap(list => spellEntries(isRecord(list) ? list.spells : list))
}

/** One spellcasting block: its header, a bullet per list its text does not already say, its footer. */
function formatSpellcasting(entry: Record<string, unknown>): string {
  const hidden = hiddenLists(entry)
  const lines = proseLines(entry.headerEntries)
  const bullet = (label: string, spells: unknown) => {
    const list = spellList(spells)
    if (list) lines.push(`- **${label}:** ${list}`)
  }

  if (!hidden.has('constant')) bullet('Constant', entry.constant)
  if (!hidden.has('will')) bullet('At Will', entry.will)
  for (const [key, label] of USES_LABELS) {
    const lists = entry[key]
    if (hidden.has(key) || !isRecord(lists)) continue
    for (const [uses, spells] of Object.entries(lists)) {
      if (hidden.has(uses)) continue
      bullet(uses.endsWith('e') ? `${label(uses.slice(0, -1))} Each` : label(uses), spells)
    }
  }
  if (!hidden.has('ritual')) bullet('Rituals', entry.ritual)
  if (!hidden.has('legendary') && isRecord(entry.legendary)) {
    for (const spells of Object.values(entry.legendary)) bullet('Legendary', spells)
  }
  if (!hidden.has('spells') && isRecord(entry.spells)) {
    for (const [level, slots] of Object.entries(entry.spells)) {
      if (isRecord(slots)) bullet(slotLabel(level, slots), slots.spells)
    }
  }

  // A blank line first, or Markdown reads the footer as part of the last bullet.
  const footer = proseLines(entry.footerEntries)
  return [lines.join('\n'), footer.join('\n')].filter(Boolean).join('\n\n')
}

/** Header or footer entries, one line each. */
function proseLines(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(line => (typeof line === 'string' ? preprocessMonsterTags(line) : entriesText([line])))
    .filter(Boolean)
}

/**
 * `Cantrips (at will)`, `Level 3 (2 slots)`. A warlock's `lower` is the lowest
 * level its slots also cover: `Level 1–3 (2 level 3 slots)`. A level with no
 * slots listed is cast at will.
 */
function slotLabel(level: string, value: Record<string, unknown>): string {
  if (level === '0') return 'Cantrips (at will)'
  const { slots, lower } = value
  const from = typeof lower === 'number' && String(lower) !== level ? lower : null
  const levels = `Level ${from === null ? level : `${from}–${level}`}`
  if (typeof slots !== 'number') return `${levels} (at will)`
  if (slots <= 0) return levels
  return `${levels} (${slots} ${from === null ? '' : `level ${level} `}${slots === 1 ? 'slot' : 'slots'})`
}

/** A list's spells, tags and all. `{ entry, hidden: true }` is one the header already names. */
function spellEntries(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return (value as unknown[]).flatMap(item => {
    if (typeof item === 'string') return [item]
    return isRecord(item) && item.hidden !== true && typeof item.entry === 'string' ? [item.entry] : []
  })
}

/** The spells as wiki links. */
function spellList(value: unknown): string {
  return spellEntries(value).map(preprocessMonsterTags).filter(Boolean).join(', ')
}
