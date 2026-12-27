// A character's spells and features as the entries of an Atlas statblock
// template's lists: a name, a text, and what each spell costs and does.

import {
  addPickerLists,
  casterCaps,
  castingClasses,
  characterSpells,
  classCasting,
  grantCasting,
  type Sheet,
  type SheetSpellcasting,
  spellDamageBonus,
  spellDamageBonuses,
  spellOwner,
  type SpellOwner,
  type StoredSpell,
  spellRiderBonus,
  spellRoll,
  rollParts,
  rollText,
  subclassSpellRiders,
  type VaultCharacterJson,
} from '../../characterModel'
import { type ClassFence, shortDuration, shortRange, shortTime, spellResolution, type SpellRow, type SubclassFence } from '../../compendium'
import { nameKey } from '../../platform'
import type { FeatureItem } from './featureItems'

/** One entry of a list. `desc` and the extras are the community template's own keys. */
export type AtlasEntry = Record<string, string> & { name: string }

/** A spell the character can cast, and what it casts off. */
export interface ReadySpell {
  name: string
  id: string | null
  level: number
  line: SheetSpellcasting | null
  /** Where it comes from, when that is not the class's own list. */
  sources: string[]
}

/** What the class notes say about the character's casting, by class and subclass id. */
export interface CastingFences {
  classes: ReadonlyMap<string, ClassFence | null>
  subclasses: ReadonlyMap<string, SubclassFence | null>
}

export type FindSpell = (name: string, id?: string | null) => SpellRow | null

/** The spells of a Vault character's own list, less a spellbook's unprepared ones. */
function ownSpells(sheet: Sheet, json: VaultCharacterJson, fences: CastingFences, find: FindSpell): ReadySpell[] {
  const { cantrips, known, prepared } = characterSpells(json)
  const classes = castingClasses(json)
  const casters = casterCaps(json, fences.classes, fences.subclasses)
  const owners = classes.map((c): SpellOwner => ({ id: c.id ?? '', list: addPickerLists([c], casters)[0] ?? '' }))
  const ownerOf = (s: StoredSpell): string | null => spellOwner(s, owners, x => find(x.name, x.id)?.classes)
  const inBook = new Set(prepared ?? [])
  const ready = (s: StoredSpell, level: number): ReadySpell => ({
    name: s.name,
    id: s.id,
    level,
    line: classCasting(sheet, ownerOf(s)),
    sources: [],
  })
  return [
    ...cantrips.map(s => ready(s, 0)),
    ...known
      // Only a spellbook tracks what is prepared; any other class's known
      // spells all are (`preparedIdSet`).
      .filter(s => !casters.find(c => c.id === ownerOf(s))?.spellbook || inBook.has(s.id))
      .map(s => ready(s, s.level ?? find(s.name, s.id)?.level ?? 1)),
  ]
}

const RESETS: Record<string, string> = { long_rest: ' per Long Rest', short_rest: ' per Short or Long Rest' }

/**
 * Every spell the character can cast: its own prepared ones, what its features
 * always have prepared, and what they cast without a slot. A spell that comes
 * from two places off one line is one entry naming both; off two lines (a
 * feat's Intelligence beside a Cleric's Wisdom) it is two, with a DC each.
 */
export function readySpells(sheet: Sheet, json: VaultCharacterJson | null, fences: CastingFences, find: FindSpell): ReadySpell[] {
  const preparedIds = new Set(characterSpells(json).prepared ?? [])
  const all: ReadySpell[] = json
    ? ownSpells(sheet, json, fences, find)
    : (sheet.spells ?? []).flatMap(l =>
        (l.spells ?? []).map(name => ({ name, id: null, level: l.level, line: sheet.spellcasting ?? null, sources: [] })),
      )
  for (const g of sheet.granted_spells ?? []) {
    const row = find(g.name, g.id)
    // A Savant's free pick is written in the book, and prepared like the rest of it.
    if (g.mode === 'spellbook' && !preparedIds.has(row?.id ?? g.id ?? '')) continue
    const how = g.mode === 'cantrip' || g.mode === 'spellbook' ? '' : g.detail ? ` (${g.detail})` : ' (always prepared)'
    all.push({
      name: g.name,
      id: g.id,
      level: g.mode === 'cantrip' ? 0 : Math.max(1, row?.level ?? 1),
      line: grantCasting(sheet, g.ability) ?? classCasting(sheet, g.class_id),
      sources: g.source ? [`${g.source}${how}`] : [],
    })
  }
  for (const f of sheet.free_cast_spells ?? []) {
    const uses = f.uses === null ? 'at will' : `${f.uses} free${RESETS[f.resets ?? ''] ?? ''}`
    all.push({ name: f.name, id: f.id, level: f.level, line: classCasting(sheet, f.class_id), sources: [`${f.label} (${uses})`] })
  }

  const merged = new Map<string, ReadySpell>()
  for (const spell of all) {
    const key = `${nameKey(spell.name)}|${spell.level}|${spell.line?.ability ?? ''}`
    const seen = merged.get(key)
    if (seen) seen.sources.push(...spell.sources.filter(s => !seen.sources.includes(s)))
    else merged.set(key, { ...spell, sources: [...spell.sources] })
  }
  return [...merged.values()].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

/** `{ a: 'x', b: '' }` → `{ a: 'x' }`: an empty part is left off the card. */
function entryOf(name: string, parts: Record<string, string | null | undefined>): AtlasEntry {
  const entry: AtlasEntry = { name }
  for (const [key, value] of Object.entries(parts)) if (value) entry[key] = value
  return entry
}

/** The note's paragraph on casting it higher, without its bold lead: official, 2014 and cantrip wordings. */
const HIGHER = /^[ \t>]*\*\*(?:Using a Higher-Level Spell Slot|At Higher Levels|Cantrip Upgrade)\.?\*\*[.:]?[ \t]*(.+)$/im

/**
 * One spell as the template's entry. **Its numbers, not its text**: a caster
 * has fifty of them, the frontmatter is rewritten at every hit point lost, and
 * the note is a click away.
 *
 * @param prose the note's text, which is where its attack roll, its saves and
 *   what a higher slot does are said; null when it could not be found
 */
export function spellEntry(spell: ReadySpell, row: SpellRow | null, prose: string | null, sheet: Sheet, json: VaultCharacterJson | null): AtlasEntry {
  if (!row) return entryOf(spell.name, { desc: spell.sources.join('; ') })
  const { line } = spell
  const { attack, saves } = spellResolution(prose ?? '')
  // The bonuses the sheet lays over on read and keeps in no note: Agonizing
  // Blast's modifier, a subclass's riders.
  const riders = spellRiderBonus(json ? subclassSpellRiders(json, sheet.abilities ?? []) : undefined, row)
  const bonus = spellDamageBonus(json ? spellDamageBonuses(json, sheet.abilities ?? []) : undefined, spell.name, row.id)
  const roll = spellRoll(
    { ...row, level: spell.level },
    {
      rank: spell.level,
      characterLevel: sheet.level ?? 1,
      spellMod: line?.mod ?? 0,
      damageBonus: bonus + riders.damage,
      extraBonus: riders.extra,
      healBonus: riders.heal(spell.level, spell.level > 0),
    },
  )
  const types = roll?.kind === 'heal' ? ['healing'] : roll ? rollParts(roll).map(p => p.type) : row.damageTypes
  return entryOf(spell.name, {
    desc: [row.components, row.ritual ? 'Ritual' : null, ...spell.sources].filter(Boolean).join(' · '),
    range: shortRange(row.range),
    cost: shortTime(row.castingTime),
    attack: attack && line ? `1d20${line.attack >= 0 ? '+' : ''}${line.attack}` : null,
    damage: roll ? rollText(roll) : null,
    type: [...new Set(types.filter(Boolean))].join(', '),
    duration: row.concentration ? `Concentration, ${shortDuration(row.duration) ?? ''}` : shortDuration(row.duration),
    effect: saves.length > 0 ? `${saves.join('/')} save${line ? ` DC ${line.dc}` : ''}` : null,
    upcast: HIGHER.exec(prose ?? '')?.[1].trim(),
  })
}

/** One feature, trait or feat as an entry: what was picked, what each pick does, then the note's text. */
export function featureEntry(item: Pick<FeatureItem, 'name' | 'picks' | 'details' | 'markdown'>): AtlasEntry {
  // A pick whose own text follows is named there.
  const described = new Set(item.details.map(d => d.name))
  const bare = item.picks.filter(p => !described.has(p))
  return entryOf(item.name, {
    desc: [
      bare.length > 0 ? `**Chosen:** ${bare.join(', ')}` : '',
      ...item.details.map(d => `**${d.name}.** ${d.description.trim()}`),
      item.markdown.trim(),
    ]
      .filter(Boolean)
      .join('\n\n')
      .replace(/\r\n?/g, '\n'),
  })
}
