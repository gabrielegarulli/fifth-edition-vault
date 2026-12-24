/**
 * A feat's structured 5etools grants as `vault-feat` effects (MYDND-292), in
 * the vocabulary `@vault/derive` reads, through derive's own normalisers so a
 * grant here is spelled as the bake spells it.
 *
 * **Fixed grants only.** A `choose`, an `any` or an `anyArtisansTool` is a
 * question for the player, and a feat's questions are asked by name
 * (`originFeatSpec`); an effect written for one would hand every character the
 * same pick. The one choice written is Resilient's save, because its answer is
 * the increase's (`saves`, MYDND-397). Left out for the same reason, or for want
 * of a type:
 *
 * - a language `{ any }` (Linguist's three): the builder reads the pick off
 *   the benefit's prose (`featLanguageGrant`, MYDND-332) and asks it there;
 * - `additionalSpells` with alternatives (Magic Initiate's three lists): which
 *   one is the player's choice;
 * - a `{ choose }` spell, a `level=1|school=D;E` filter: a pick;
 * - a weapon, tool or skill the vocabulary does not know.
 *
 * Each effect rides on the benefit whose text names what it grants, else on
 * the first listed one, so it is counted in `modelled_count` and switched with
 * that benefit's toggle.
 */
import { chosenAdditionalSpells, innateSpellEffects, spellReference } from '@vault/derive/additionalSpells.js'
import { normaliseArmorTraining, normaliseWeaponProficiency } from '@vault/derive/effects.js'
import { languageName } from '@vault/derive/languages.js'
import { resolveToolSlug, toolName } from '@vault/derive/tools.js'
import { VAULT_SKILLS } from '@vault/derive/vaultDerive.js'
import { isRecord } from './mapperHelpers'


/** One effect and the words a benefit's text names it by. */
export interface FeatGrant {
  effect: Record<string, unknown>
  /** Lowercase words; the first benefit whose text holds one gets the effect. */
  mentions: string[]
}

const SKILL_BY_LETTERS: ReadonlyMap<string, { slug: string; name: string }> = new Map(
  VAULT_SKILLS.flatMap(skill => [
    [letters(skill.slug), skill],
    [letters(skill.name), skill],
  ]),
)

const SENSES: ReadonlySet<string> = new Set(['blindsight', 'darkvision', 'tremorsense', 'truesight'])

function letters(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, '')
}

/** The keys set to `true` in a 5etools proficiency list's alternatives; a second alternative is a choice. */
function fixedKeys(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== 1 || !isRecord(value[0])) return []
  return Object.entries(value[0]).flatMap(([key, on]) => (on === true ? [key] : []))
}

/** The plain strings of a `resist`-shaped list; a `{ choose }` is the player's. */
function plainStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : []
}

/**
 * Every fixed grant a feat record carries, in a stable order.
 *
 * @param record Raw 5etools feat record.
 * @returns The effects, each with the words that place it on a benefit.
 */
export function featGrants(record: Record<string, unknown>): FeatGrant[] {
  const name = typeof record.name === 'string' ? record.name : 'Feat'
  return [
    ...skills(record.skillProficiencies),
    ...expertise(record.expertise),
    ...saves(record),
    ...tools(record.toolProficiencies),
    ...languages(record.languageProficiencies),
    ...weapons(record.weaponProficiencies),
    ...armor(record.armorProficiencies),
    ...senses(record.senses),
    ...bonusSenses(record.bonusSenses),
    ...defences(record),
    ...spells(record.additionalSpells, name),
  ]
}

function skills(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const skill = SKILL_BY_LETTERS.get(letters(key))
    return skill ? [{ effect: { type: 'skill_proficiency', skill: skill.slug }, mentions: [skill.name.toLowerCase()] }] : []
  })
}

/** A fixed expertise (Boon of Terror's Intimidation); `anyProficientSkill` is a pick. */
function expertise(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const skill = SKILL_BY_LETTERS.get(letters(key))
    return skill ? [{ effect: { type: 'expertise', skill: skill.slug }, mentions: ['expertise', skill.name.toLowerCase()] }] : []
  })
}

const ABILITIES: ReadonlySet<string> = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha'])

/** The `from` of each `{ choose }` in a 5etools list, abilities only, as one sorted key; '' for none. */
function chosenFrom(value: unknown): string {
  const list = Array.isArray(value) ? value : []
  const from = list.flatMap(entry => (isRecord(entry) && isRecord(entry.choose) && Array.isArray(entry.choose.from) ? (entry.choose.from as unknown[]) : []))
  return [...new Set(from.filter((key): key is string => typeof key === 'string' && ABILITIES.has(key)))].sort().join()
}

/**
 * A fixed saving throw, or Resilient's: "the chosen ability", the one its
 * increase raised (MYDND-397). The bake writes the player's pick in place of
 * `feat_choice`, so nothing more is asked.
 *
 * The same scores on both lists is not enough: Confidence (TLotRR) raises one of
 * three and grants a save in one of the same three, "(your choice)", which is a
 * second question. So the text has to say the ability is the chosen one.
 */
function saves(record: Record<string, unknown>): FeatGrant[] {
  const value = record.savingThrowProficiencies
  const from = chosenFrom(value)
  if (from && from === chosenFrom(record.ability) && /\bthe chosen ability\b/i.test(JSON.stringify(record.entries ?? ''))) {
    return [{ effect: { type: 'saving_throw_proficiency', ability: 'feat_choice' }, mentions: ['saving throw'] }]
  }
  return fixedKeys(value).flatMap((key): FeatGrant[] =>
    ABILITIES.has(key) ? [{ effect: { type: 'saving_throw_proficiency', ability: key }, mentions: ['saving throw'] }] : [])
}

function tools(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const tool = resolveToolSlug(key.split('|')[0])
    return tool ? [{ effect: { type: 'tool_proficiency', tool }, mentions: [String(toolName(tool)).toLowerCase()] }] : []
  })
}

/** A fixed language (Fey Teleportation's Sylvan): `language_proficiency`, the effect since MYDND-332. */
function languages(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const language = languageName(key.split('|')[0])
    return language ? [{ effect: { type: 'language_proficiency', language }, mentions: [language.toLowerCase()] }] : []
  })
}

function weapons(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const bare = key.split('|')[0].trim()
    const tier = normaliseWeaponProficiency(bare)
    if (tier) return [{ effect: { type: 'weapon_proficiency', ...tier }, mentions: ['weapon'] }]
    return bare ? [{ effect: { type: 'weapon_proficiency', weapon: { name: bare } }, mentions: [bare.toLowerCase(), 'weapon'] }] : []
  })
}

function armor(value: unknown): FeatGrant[] {
  return fixedKeys(value).flatMap((key): FeatGrant[] => {
    const training = normaliseArmorTraining(key)
    return training ? [{ effect: { type: 'armor_training', ...training }, mentions: ['armor', 'shield'] }] : []
  })
}

function senses(value: unknown): FeatGrant[] {
  const list = Array.isArray(value) ? value : []
  return list.flatMap(entry => (isRecord(entry) ? Object.entries(entry) : [])).flatMap(([sense, range]) =>
    SENSES.has(sense) && typeof range === 'number' && range > 0
      ? [{ effect: { type: 'sense', sense, range }, mentions: [sense] }]
      : [],
  )
}

/**
 * A sense a character may already have (Keenness of the Stone Giant's
 * Darkvision): `range` for one without it, `extends` added to one they have
 * (MYDND-286).
 */
function bonusSenses(value: unknown): FeatGrant[] {
  const list = Array.isArray(value) ? value : []
  return list.flatMap(entry => (isRecord(entry) ? Object.entries(entry) : [])).flatMap(([sense, range]) =>
    SENSES.has(sense) && typeof range === 'number' && range > 0
      ? [{ effect: { type: 'sense', sense, range, extends: range }, mentions: [sense] }]
      : [],
  )
}

function defences(record: Record<string, unknown>): FeatGrant[] {
  const of = (type: string, value: unknown, word: string): FeatGrant[] =>
    plainStrings(value).map(entry => ({ effect: { type, value: entry.toLowerCase() }, mentions: [entry.toLowerCase(), word] }))
  return [
    ...of('resistance', record.resist, 'resistance'),
    ...of('immunity', record.immune, 'immunity'),
    ...of('condition_immunity', record.conditionImmune, 'immune'),
  ]
}

/**
 * The single block's fixed spells: `known` and `prepared` lists at `_` (a feat
 * has no class level, so `_` is had at once) as `spell_grant`s, and its
 * `innate` spells through derive's `innateSpellEffects`, which adds the free
 * cast's pool. Several blocks are alternatives, the player's to pick.
 */
function spells(value: unknown, owner: string): FeatGrant[] {
  const block = chosenAdditionalSpells(value)
  if (!block) return []
  const grants: FeatGrant[] = []
  const granted = new Set<string>()
  const grant = (effect: Record<string, unknown>, spell: string): void => {
    if (effect.type === 'spell_grant') {
      if (granted.has(spell.toLowerCase())) return
      granted.add(spell.toLowerCase())
    }
    grants.push({ effect, mentions: [spell.toLowerCase()] })
  }
  for (const mode of ['known', 'prepared'] as const) {
    const levels: unknown = block[mode]
    const atOnce = isRecord(levels) ? levels._ : undefined
    for (const entry of Array.isArray(atOnce) ? atOnce : []) {
      if (typeof entry !== 'string') continue
      const ref = spellReference(entry)
      if (ref.name) grant({ type: 'spell_grant', mode: ref.cantrip ? 'cantrip' : 'prepared', spell: ref.name, spellId: null }, ref.name)
    }
  }
  for (const effect of innateSpellEffects([block], 20, { owner })) {
    const spell = effect.type === 'spell_grant' ? effect.spell : effect.name.replace(/ \(.*\)$/, '').split(' or ')[0]
    grant({ ...effect }, spell)
  }
  return grants
}

/**
 * The numbers a feat states only in its prose (fifth-edition-vault#43), read
 * off one benefit's text: Alert's initiative, Observant's passive scores,
 * Tough's and Boon of Fortitude's hit points, a flat Speed increase and a
 * climb or swim Speed equal to it.
 *
 * The text is matched with its links and bold taken out, so Tough's
 * `[[…|Hit Point]] maximum` reads as written. A Speed increase counts only as
 * a sentence of its own: Charger's "your Speed increases by 10 feet for that
 * action" is a Dash, not a Speed.
 *
 * @param text A benefit's rendered text.
 * @returns The effects, in a stable order.
 */
export function proseEffects(text: string): Record<string, unknown>[] {
  const plain = text
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\*+/g, '')
  const effects: Record<string, unknown>[] = []
  const initiative = /\+(\d+) bonus to initiative\b/i.exec(plain)
  if (initiative) effects.push({ type: 'initiative_bonus', amount: Number(initiative[1]) })
  const passive = /\+(\d+) bonus to your passive ([^.]+)/i.exec(plain)
  if (passive) {
    for (const skill of new Set((passive[2].match(/\b(perception|investigation|insight)\b/gi) ?? []).map(word => word.toLowerCase()))) {
      effects.push({ type: 'passive_bonus', skill, amount: Number(passive[1]) })
    }
  }
  if (/hit point maximum increases by an amount equal to twice your (?:character )?level\b/i.test(plain)) {
    effects.push({ type: 'hp_bonus_per_level', amount: 2 })
  } else {
    const hp = /hit point maximum increases by (\d+)\b/i.exec(plain)
    if (hp) effects.push({ type: 'hp_bonus', amount: Number(hp[1]) })
  }
  const speed = /(?:^|[.!]\s+|\n\s*(?:-\s+)?)your (?:walking )?speed increases by (\d+) feet\./i.exec(plain)
  if (speed) effects.push({ type: 'speed', amount: Number(speed[1]), add: true })
  const mode = /gain an? (climb|swim|fly|burrow) speed equal to your speed\b/i.exec(plain)
  if (mode) effects.push({ type: 'speed', mode: mode[1].toLowerCase(), equalsWalk: true })
  return effects
}
