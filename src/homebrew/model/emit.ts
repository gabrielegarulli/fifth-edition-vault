// A builder's form as the note it writes (MYDND-233), one function per kind, in the
// shape of its full template; species, background and subclass since MYDND-308.

import { toolName } from '@vault/derive/tools.js'

import { abilitiesFromFence, countsFromFence } from '../../compendium'
import { exporterSlug, serialiseNote, setFence } from '../../platform'
import { ABILITIES, ABILITY_NAMES, effectToFence, keyPart, SKILLS, type Ability } from './effects'
import {
  isArmorType,
  isWeaponType,
  type BackgroundForm,
  type BuilderForm,
  type ConditionForm,
  type FeatForm,
  type ItemForm,
  type LanguageForm,
  type MagicItemForm,
  type SpeciesForm,
  type SpellForm,
  type SubclassForm,
  type TraitForm,
} from './forms'
import type { BuilderKind } from './kinds'
import { monsterNote } from './monster'

/**
 * A builder's form as the note it writes (MYDND-233), in the shape of
 * `src/compendium/templates/<kind>.full.md`: flat frontmatter, then a `# `
 * heading, a line of facts, the prose, and the kind's fence where it has one.
 *
 * - **Only what was filled in is written.** An empty optional field is left
 *   out rather than written as `""`, which a reader would take as a value.
 * - **No `export_hash`, ever** (ADR 0014): that is the exporter's stamp.
 * - **The bare kind tag and `homebrew`** on every note: the first is what
 *   admits it from the homebrew folder (MYDND-234).
 * - **The title is an alias**, so `[[Hearthbound Resolve]]` finds
 *   `hearthbound-resolve.md`, as it finds an exported note.
 *
 * The writing is `platform/store/note.ts`'s: the `yaml` package, every string
 * double-quoted (ADR 0003).
 */

export interface BuiltNote {
  kind: BuilderKind
  /** The filename's stem, which is the row's `id`: the title's exporter slug. */
  slug: string
  fileName: string
  text: string
  /** What was written, for the read-back to compare against. */
  frontmatter: Record<string, unknown>
  fence: Record<string, unknown> | null
  fenceLang: string | null
}

const trim = (s: string) => s.trim()
const has = (s: string) => s.trim() !== ''
const whole = (s: string): number | null => (/^-?\d+$/.test(s.trim()) ? Number(s.trim()) : null)
const decimal = (s: string): number | null => (/^\d+(\.\d+)?$/.test(s.trim()) ? Number(s.trim()) : null)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Keys whose value is `undefined` are dropped, so an empty field writes nothing. */
function compact(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined))
}

/** The filename's stem for `name`: `Hearthbound Resolve` → `hearthbound-resolve`. Empty for a name with no letters. */
export const slugOf = (name: string): string => exporterSlug(name)

/**
 * `tail` is prose the builder writes from other fields, after the description:
 * a species' traits, a background's list, a subclass's features (MYDND-308).
 * `parse.ts` takes it off again (`tailOf`) to find the description.
 */
function note(
  form: BuilderForm,
  fm: Record<string, unknown>,
  facts: string,
  fence: Record<string, unknown> | null,
  lang: string | null,
  extra: { tail?: string; aliases?: string[] } = {},
): BuiltNote {
  const name = trim(form.name)
  const slug = slugOf(name)
  const frontmatter = compact({
    ...fm,
    tags: [...((fm.tags as string[] | undefined) ?? []), 'homebrew'],
    aliases: [name, ...(extra.aliases ?? [])],
  })
  const parts = [`# ${name}`, facts ? `*${facts}*` : '', form.description.trim(), extra.tail ?? ''].filter(Boolean)
  let body = `\n${parts.join('\n\n')}\n`
  if (fence && lang) body = setFence(body, lang, fence)
  return { kind: form.kind, slug, fileName: `${slug}.md`, text: serialiseNote({ frontmatter, body }), frontmatter, fence, fenceLang: lang }
}

function spellNote(f: SpellForm): BuiltNote {
  const level = whole(f.level) ?? 0
  const every = whole(f.upcastEvery) ?? 1
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    level,
    school: f.school,
    casting_time: has(f.castingTime) ? trim(f.castingTime) : undefined,
    range: has(f.range) ? trim(f.range) : undefined,
    components: has(f.components) ? trim(f.components) : undefined,
    duration: has(f.duration) ? trim(f.duration) : undefined,
    concentration: f.concentration,
    ritual: f.ritual,
    classes: f.classes.length > 0 ? f.classes : undefined,
    damage_types: has(f.damageDice) && has(f.damageType) ? [f.damageType] : undefined,
    damage_dice: has(f.damageDice) ? trim(f.damageDice) : undefined,
    upcast_dice: level > 0 && has(f.damageDice) && has(f.upcastDice) ? trim(f.upcastDice) : undefined,
    upcast_every: level > 0 && has(f.damageDice) && has(f.upcastDice) && every > 1 ? every : undefined,
    tags: ['spell', `spell/level-${level}`],
  }
  const facts = level === 0 ? `${f.school} Cantrip` : `Level ${level} ${f.school}`
  return note(f, fm, facts, null, null)
}

function conditionNote(f: ConditionForm): BuiltNote {
  return note(f, { title: trim(f.name), source: trim(f.source), type: 'condition', tags: ['condition'] }, '', null, null)
}

/** "Elves, Fey" → `[Elves, Fey]`: the speakers as the reader lists them. */
export const speakerList = (text: string): string[] => text.split(',').map(s => s.trim()).filter(Boolean)

/**
 * A language (MYDND-332), as `export:languages` and the 5etools importer write
 * one: flat frontmatter, no fence. Its table is the facts line, as an exported
 * note's is; with none, "Language".
 */
function languageNote(f: LanguageForm): BuiltNote {
  const speakers = speakerList(f.typicalSpeakers)
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    type: 'language',
    language_type: f.languageType || undefined,
    script: has(f.script) ? trim(f.script) : undefined,
    typical_speakers: speakers.length > 0 ? speakers : undefined,
    origin: has(f.origin) ? trim(f.origin) : undefined,
    tags: ['language'],
  }
  return note(f, fm, f.languageType ? `${cap(f.languageType)} language` : 'Language', null, null)
}

function itemNote(f: ItemForm): BuiltNote {
  const weapon = isWeaponType(f.itemType)
  const armor = isArmorType(f.itemType)
  const gp = decimal(f.costGp)
  const weight = decimal(f.weight) ?? undefined
  const damageType = has(f.damageType) ? cap(f.damageType) : undefined
  const w = weapon
    ? {
        weapon_category: f.weaponCategory,
        damage: has(f.damage) ? trim(f.damage) : undefined,
        damage_type: has(f.damage) ? damageType : undefined,
        versatile_damage: has(f.versatileDamage) ? trim(f.versatileDamage) : undefined,
        range: has(f.range) ? trim(f.range) : undefined,
        properties: f.properties.length > 0 ? f.properties : undefined,
        mastery: has(f.mastery) ? f.mastery : undefined,
      }
    : {}
  const a = armor
    ? {
        ac: whole(f.ac) ?? undefined,
        strength: whole(f.strength) ?? undefined,
        stealth_disadvantage: f.stealthDisadvantage || undefined,
      }
    : {}
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    item_type: f.itemType,
    cost_cp: gp === null ? undefined : Math.round(gp * 100),
    weight,
    ...w,
    ...a,
    tags: ['item', ...(weapon ? [`weapon/${f.weaponCategory}`] : [])],
  }
  // The sheet reads a weapon's and an armour's numbers from the fence
  // (`itemDataFromFence`); the frontmatter copies are for the list.
  const fence = weapon || armor ? compact({ ...w, ...a, weight }) : null
  delete fence?.weapon_category
  const facts = [f.itemType, weapon ? f.weaponCategory : ''].filter(Boolean).join(', ') + ` | Source: ${trim(f.source)}`
  return note(f, fm, facts, fence && Object.keys(fence).length > 0 ? fence : null, 'vault-item')
}

function magicItemNote(f: MagicItemForm): BuiltNote {
  const slug = keyPart(f.name)
  const effects = f.effects.map(e => effectToFence(e, `${slug}_${keyPart(e.name) || 'uses'}`))
  const charges = whole(f.charges) ?? (has(f.charges) ? trim(f.charges) : undefined)
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    item_type: f.itemType,
    wondrous: f.itemType === 'Wondrous Item' || undefined,
    rarity: f.rarity,
    requires_attunement: f.requiresAttunement,
    attunement_restriction: f.requiresAttunement && has(f.attunementRestriction) ? trim(f.attunementRestriction) : undefined,
    cursed: f.cursed || undefined,
    weight: decimal(f.weight) ?? undefined,
    charges,
    recharge: charges !== undefined && has(f.recharge) ? f.recharge : undefined,
    recharge_amount: charges !== undefined && has(f.recharge) && has(f.rechargeAmount) ? trim(f.rechargeAmount) : undefined,
    casts: f.casts.length > 0 ? f.casts : undefined,
    tags: ['magic-item', `rarity/${f.rarity.replace(/\s+/g, '-')}`, ...(f.requiresAttunement ? ['attunement'] : [])],
  }
  const attune = f.requiresAttunement ? ` (requires attunement${has(f.attunementRestriction) ? ` by ${trim(f.attunementRestriction)}` : ''})` : ''
  const facts = `${f.itemType}, ${f.rarity}${attune} | Source: ${trim(f.source)}`
  return note(f, fm, facts, effects.length > 0 ? { effects } : null, 'vault-magic-item')
}

const KIND_WORD: Record<FeatForm['featKind'], string> = {
  origin: 'Origin Feat',
  general: 'General Feat',
  fighting_style: 'Fighting Style Feat',
  epic_boon: 'Epic Boon Feat',
}

function featNote(f: FeatForm): BuiltNote {
  const noteKey = keyPart(f.name)
  const taken = new Set<string>(['overview'])
  const benefits: Array<Record<string, unknown>> = []
  if (has(f.description)) benefits.push({ key: 'overview', text: trim(f.description) })
  for (const b of f.benefits) {
    if (!has(b.name) && !has(b.text) && b.effects.length === 0) continue
    // Minted once, from the name, and unique in the note: a character's saved
    // toggle addresses it (VAULT-85).
    const base = keyPart(b.name) || 'benefit'
    let key = base
    for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`
    taken.add(key)
    benefits.push(
      compact({
        key,
        name: has(b.name) ? trim(b.name) : undefined,
        text: has(b.text) ? trim(b.text) : undefined,
        effects: b.effects.length > 0 ? b.effects.map(e => effectToFence(e, `${noteKey}_${key}`)) : undefined,
      }),
    )
  }
  const fence = { benefits }
  const counts = countsFromFence(fence)
  const abilities = abilitiesFromFence(fence)
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    kind: f.featKind,
    prerequisite: has(f.prerequisite) ? trim(f.prerequisite) : undefined,
    // Derived keys: on a homebrew feat nothing else computes them, so the
    // builder writes them from the fence it writes (`docs/plans/homebrew-notes.md`, gotcha 4).
    abilities: abilities.length > 0 ? abilities : undefined,
    benefit_count: counts.benefits,
    modelled_count: counts.modelled,
    tags: ['feat', `feat/${f.featKind.replace(/_/g, '-')}`],
  }
  const prereq = has(f.prerequisite) ? ` (Prerequisite: ${trim(f.prerequisite)})` : ''
  // The intro is in the fence as the overview; the prose is the same sentence,
  // as an exported feat's is.
  return note(f, fm, `${KIND_WORD[f.featKind]}${prereq} | Source: ${trim(f.source)}`, fence, 'vault-feat')
}

/** A list item is kept when anything in it was filled in: a blank card the GM added and left writes nothing. */
const filled = (t: TraitForm) => has(t.name) || has(t.text) || t.effects.length > 0

/**
 * Keys minted from names, unique in the note: a character's saved toggle and a
 * resource address them (VAULT-85), as a feat's benefits are.
 */
function keyMinter(taken: Iterable<string> = []) {
  const used = new Set<string>(taken)
  return (name: string, fallback: string): string => {
    const base = keyPart(name) || fallback
    let key = base
    for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`
    used.add(key)
    return key
  }
}

/** `**Mossy Hide.** You have Resistance…`, as an exported species writes a trait in its prose. */
const traitProse = (t: TraitForm) => [has(t.name) ? `**${trim(t.name)}.**` : '', trim(t.text)].filter(Boolean).join(' ')

/** The prose a form writes after its description, from its other fields; `''` for a kind that writes none. */
export function tailOf(form: BuilderForm): string {
  switch (form.kind) {
    case 'species':
      return form.traits.filter(filled).map(traitProse).join('\n\n')
    case 'background':
      return backgroundList(form)
    case 'subclass':
      return form.features
        .filter(filled)
        .map(f => [`## Level ${whole(f.level) ?? f.level.trim()}: ${trim(f.name)}`, trim(f.text)].filter(Boolean).join('\n\n'))
        .join('\n\n')
    default:
      return ''
  }
}

/** `Small or Medium`, as the template writes a choice of size. */
export const sizeText = (sizes: readonly string[]): string => sizes.join(' or ')

function speciesNote(f: SpeciesForm): BuiltNote {
  const noteKey = keyPart(f.name)
  const mint = keyMinter(['overview'])
  const traits: Array<Record<string, unknown>> = []
  if (has(f.description)) traits.push({ key: 'overview', text: trim(f.description) })
  for (const t of f.traits.filter(filled)) {
    const key = mint(t.name, 'trait')
    traits.push(
      compact({
        key,
        name: has(t.name) ? trim(t.name) : undefined,
        text: has(t.text) ? trim(t.text) : undefined,
        effects: t.effects.length > 0 ? t.effects.map(e => effectToFence(e, `${noteKey}_${key}`)) : undefined,
      }),
    )
  }
  const languages = f.languages.map(trim).filter(Boolean)
  const choices = whole(f.languageChoices) ?? 0
  const proficiencies = [
    ...(languages.length > 0 ? [{ kind: 'language', fixed: languages }] : []),
    ...(choices > 0 ? [{ kind: 'language', key: 'language', count: choices }] : []),
  ]
  const fence = compact({
    traits: traits.length > 0 ? traits : undefined,
    proficiencies: proficiencies.length > 0 ? proficiencies : undefined,
  })
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    creature_type: has(f.creatureType) ? trim(f.creatureType) : undefined,
    size: f.sizes.length > 0 ? sizeText(f.sizes) : undefined,
    speed: whole(f.speed) ?? undefined,
    darkvision: whole(f.darkvision) ?? undefined,
    tags: ['species', ...f.sizes.map(s => `size/${s.toLowerCase()}`)],
  }
  return note(f, fm, `Species | Source: ${trim(f.source)}`, Object.keys(fence).length > 0 ? fence : null, 'vault-species', { tail: tailOf(f) })
}

/** `sleight_of_hand` → `sleight of hand`, as the exporter writes a background's skills. */
export const skillWord = (slug: string): string => slug.replace(/_/g, ' ')

const skillName = (slug: string): string => SKILLS.find(s => s.slug === slug)?.name ?? slug

/**
 * The background's facts as the template's overview lists them, and as an
 * exported background's prose does: what it raises, its feat, its skills and
 * tools. `''` when it names none of them.
 */
export function backgroundList(f: BackgroundForm): string {
  const lines = [
    f.abilities.length > 0 ? `- **Ability Scores:** ${f.abilities.map(a => ABILITY_NAMES[a as Ability] ?? a).join(', ')}` : '',
    has(f.originFeat) ? `- **Feat:** ${trim(f.originFeat)}` : '',
    f.skills.length > 0 ? `- **Skill Proficiencies:** ${f.skills.map(skillName).join(', ')}` : '',
    // The tool list's own spelling, so the note reads back to the same form (`parse.ts`).
    f.tools.length > 0 ? `- **Tool Proficienc${f.tools.length > 1 ? 'ies' : 'y'}:** ${f.tools.map(t => String(toolName(trim(t)))).join(', ')}` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

function backgroundNote(f: BackgroundForm): BuiltNote {
  const abilities = ABILITIES.filter(a => f.abilities.includes(a))
  const list = backgroundList(f)
  const tools = f.tools.map(t => trim(t).toLowerCase()).filter(Boolean)
  const fence = compact({
    traits: list ? [{ key: 'overview', text: list }] : undefined,
    // The 2024 rule, as the template writes it: +2 and +1, or +1 to all three.
    ability_options:
      abilities.length === 3
        ? [{ choose: { weighted: { from: abilities, weights: [2, 1] } } }, { choose: { weighted: { from: abilities, weights: [1, 1, 1] } } }]
        : undefined,
    skill_proficiencies: f.skills.length > 0 ? [Object.fromEntries(f.skills.map(s => [skillWord(s), true]))] : undefined,
    tool_proficiencies: tools.length > 0 ? [Object.fromEntries(tools.map(t => [t, true]))] : undefined,
  })
  const fm = {
    title: trim(f.name),
    source: trim(f.source),
    origin_feat: has(f.originFeat) ? trim(f.originFeat) : undefined,
    abilities: abilities.length > 0 ? abilities : undefined,
    skill_proficiencies: f.skills.length > 0 ? f.skills.map(skillWord) : undefined,
    tags: ['background', ...(has(f.originFeat) ? [`feat/${exporterSlug(trim(f.originFeat))}`] : [])],
  }
  return note(f, fm, `Background | Source: ${trim(f.source)}`, Object.keys(fence).length > 0 ? fence : null, 'vault-background', { tail: list })
}

function subclassNote(f: SubclassForm): BuiltNote {
  const noteKey = keyPart(f.name)
  const mint = keyMinter()
  const className = trim(f.className)
  const features = f.features.filter(filled).map(feature => {
    const key = mint(feature.name, 'feature')
    return compact({
      name: trim(feature.name),
      level: whole(feature.level) ?? 0,
      description: has(feature.text) ? trim(feature.text) : undefined,
      data: feature.effects.length > 0 ? { effects: feature.effects.map(e => effectToFence(e, `${noteKey}_${key}`)) } : undefined,
    })
  })
  const fence = {
    name: trim(f.name),
    class_name: className,
    class_source: trim(f.classSource),
    source: trim(f.source),
    data: {},
    features,
  }
  const fm = {
    title: trim(f.name),
    class: className,
    source: trim(f.source),
    subclass_title: has(f.subclassTitle) ? trim(f.subclassTitle) : undefined,
    tags: ['subclass', ...(className ? [`subclass/${exporterSlug(className)}`] : [])],
  }
  const title = has(f.subclassTitle) ? trim(f.subclassTitle) : `${className} Subclass`
  return note(f, fm, `${title} | Source: ${trim(f.source)}`, fence, 'vault-subclass', {
    tail: tailOf(f),
    // `Fighter: Hearthguard`, as the template and the exported notes alias it.
    aliases: className ? [`${className}: ${trim(f.name)}`] : [],
  })
}

/** The note `form` writes. Pure: call it on every keystroke for the preview. */
export function buildNote(form: BuilderForm): BuiltNote {
  switch (form.kind) {
    case 'spell':
      return spellNote(form)
    case 'condition':
      return conditionNote(form)
    case 'language':
      return languageNote(form)
    case 'item':
      return itemNote(form)
    case 'magic-item':
      return magicItemNote(form)
    case 'feat':
      return featNote(form)
    case 'species':
      return speciesNote(form)
    case 'background':
      return backgroundNote(form)
    case 'subclass':
      return subclassNote(form)
    case 'monster':
      return monsterNote(form)
  }
}
