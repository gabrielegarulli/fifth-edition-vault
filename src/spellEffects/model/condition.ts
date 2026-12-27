// Condition parsing, immunity checks, Topple DC, and Atlas condition resolution (MYDND-323).

import { extractVitalsFromNote } from '../../characterModel'
import { STANDARD_CONDITIONS } from '../../compendium'
import { BOOK_SAVE_SPELLS, extractFence, fromYaml } from '../../platform'
import type { SaveAbility } from './area'
import { shapeIn } from './areaShape'
import { EACH_OF_ITS_TURNS, isSecondSaves } from './areaTiming'
import { compact } from './beam'
import { addsToAttack, extraAgainst, type ExtraAgainst } from './smite'
import { parseSpellStrike, type SpellStrike } from './spellStrike'
import { parseSpellTargets, type SpellTargets } from './targets'

/**
 * Pure condition logic for Atlas combat automation (MYDND-323):
 * - Reading condition immunities from bestiary ` ```statblock ` notes and PC
 *   ` ```vault-vitals ` / ` ```charsheet ` notes.
 * - Parsing imposed 5e conditions from spell note prose (ignoring curing,
 *   removal, negation, immunity, and multi-save escalation clauses).
 * - Computing the 5.5e Topple weapon mastery save DC (`8 + PB + attack mod`).
 * - Resolving a canonical 5e condition name against an Atlas map's per-system
 *   condition definitions (falling back to Atlas' built-in `dnd5e-<slug>`).
 */

/** Minimal shape of an Atlas `ConditionDefinition` read from the open map. */
export interface AtlasConditionDef {
  id: string
  name: string
}

/** `cast`: it lands as the spell is cast, with no attack roll and no save (Power Word Stun). */
export type ConditionTrigger = 'hit' | 'save' | 'cast'

export interface SpellConditionSpec {
  trigger: ConditionTrigger
  /** Saving throw ability when a save guards the condition, else null. */
  save: SaveAbility | null
  /** Whether a creature that succeeds on its save takes half damage. */
  halfOnSave: boolean
  /** Canonical lowercase condition names imposed (e.g. `['restrained']`, `['prone', 'incapacitated']`); empty for a save that imposes none. */
  conditions: string[]
  /** When the spell offers a choice (`Blinded or Deafened`), all choices in order. */
  choices?: string[]
  /** The die its damage rolls on a target already missing hit points (Toll the Dead's d12), when the note gives one. */
  woundedDie?: number
  /**
   * When its damage lands, where a failed save does not decide it (MYDND-415).
   * `always`: whatever the save, because it is a smite's, or because the note
   * deals the same on a success (MYDND-445).
   * `success`: only on a target that saves (MYDND-445).
   * `later`: not on the cast at all (Geas, Ensnaring Strike, Phantasmal Force).
   */
  damage?: 'always' | 'success' | 'later'
  /** What a success takes and imposes, where the note gives it dice of its own: the spell's dice and `conditions` are then the failure's (MYDND-478). */
  onSuccess?: { dice: string; conditions: string[] }
  /** The spell attacks the cast makes, read from the note; `attackCount`'s table is asked first (MYDND-447, MYDND-479). */
  attack?: SpellStrike
  /** Its conditions land on a critical hit only (MYDND-479). */
  onCritical?: true
  /** Its damage is more of an attack that already hit, so that attack's critical doubles it (MYDND-417). */
  strike?: true
  /** More dice where the target is one of these creatures (Divine Smite). */
  against?: ExtraAgainst
  /** How far a failed save pushes the target away from the caster, and whether it moves one of any size. */
  push?: { feet: number; ignoresSize: boolean }
  /** The save is asked only of a target left at this many hit points or fewer (Banishing Smite). */
  saveUpTo?: number
  /** Who else it may be cast at, each with a save of its own (Chain Lightning, an upcast Hold Person, MYDND-419). */
  targets?: SpellTargets
}

/** Condition rider carried by a weapon mastery (Topple) or an attack spell (Ray of Sickness). */
export interface OnHitCondition {
  conditions: readonly string[]
  /** When present, the target makes this save on a hit before the condition lands. */
  save?: { ability: SaveAbility; dc: number | null } | null
  /** It lands on a critical hit only (MYDND-479). */
  onCritical?: boolean
  /** Display name for the rider in summary notices (e.g. `'Topple'`). */
  source?: string
}

export type ConditionOutcome =
  | { condition: string; status: 'applied'; atlasId: string | null; vitalsSynced: boolean }
  | { condition: string; status: 'immune' }
  | { condition: string; status: 'unsupported' }

const SAVE_MAP: Record<string, SaveAbility> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA',
}

const CONDITION_SET: ReadonlySet<string> = new Set(STANDARD_CONDITIONS)
const CONDITION_ALT = STANDARD_CONDITIONS.join('|')

/** Display spelling for a canonical lowercase condition (`'prone'` → `'Prone'`). */
export const conditionDisplay = (name: string): string => {
  const clean = name.trim().toLowerCase()
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : ''
}

const stripFrontmatter = (note: string): string => note.replace(/^---[\s\S]*?---\r?\n?/, '')

/** The first saving throw the prose names, or null. */
function saveIn(prose: string): SaveAbility | null {
  const named = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw\b/i.exec(prose)
  return named ? (SAVE_MAP[named[1].toLowerCase()] ?? null) : null
}

/** "Half as much damage", or Vitriolic Sphere's "half the initial damage" (MYDND-440). */
export const halvesOnSave = (prose: string): boolean => /\bhalf (?:as much|the initial) damage\b/i.test(prose)

const NEGATIVE_CLAUSE = new RegExp(
  [
    '\\bend(?:s|ing)?\\s+(?:one|the|any|all|a)\\s+(?:\\w+\\s+)?conditions?',
    `\\bend(?:s|ing)?\\s+(?:the\\s+)?(?:\\[\\[)?(?:${CONDITION_ALT})(?:\\]\\])?`,
    '\\bremov(?:e|es|ing)\\b',
    '\\bcur(?:e|es|ing)\\b',
    '\\bsuppress(?:es|ing)?\\b',
    '\\bimmun(?:e|ity)\\s+to\\b',
    "\\bcan(?:not|'t)\\s+benefit\\s+from\\b",
    '\\bno\\s+longer\\b',
    "\\b(?:doesn't|don't|does not|do not)\\s+have\\b",
    "\\bcan(?:not|'t)\\s+be\\b",
    '\\bfails?\\s+the\\s+second\\s+save\\b',
    '\\b(?:three|3)\\s+failed\\s+saves?\\b',
    '\\bthird\\s+failed\\s+save\\b',
    '\\bfails?\\s+(?:three|3)\\b',
    '\\bif\\s+(?:it|the\\s+target|the\\s+creature)\\s+fails\\s+again\\b',
    // Flesh to Stone: "If it fails its saves three times, ... Petrified".
    '\\bfails?\\s+(?:its\\s+|their\\s+)?saves?\\s+(?:three|3)\\s+times\\b',
    // Flesh to Stone: "If you maintain your Concentration ... for the entire possible duration".
    '\\bentire\\s+(?:possible\\s+)?duration\\b',
    // A precondition, not an imposition: Mind Spike's "if it has the Invisible
    // condition, it gains no benefit", Dispel Evil and Good's "a creature that
    // is possessed by or has the Charmed or Frightened condition".
    '\\bgains?\\s+no\\s+benefit\\b',
    `\\bif\\s+(?:it|you|the\\s+target|the\\s+creature|a\\s+creature)\\s+(?:has|is|are)\\s+(?:the\\s+)?(?:\\[\\[)?(?:${CONDITION_ALT})`,
    '\\bthat\\s+(?:is\\s+\\w+\\s+by\\s+or\\s+)?has\\s+the\\b',
    // Isolation: "all other creatures have the Invisible condition toward the target".
    '\\bconditions?\\s+toward\\b',
    // What ends the spell, or what comes once the target has moved (MYDND-445):
    // "becomes deafened, the spell's effects end", "When the creature enters a
    // space within 5 feet of you, it falls prone".
    `\\bbecomes?\\s+(?:\\[\\[)?(?:${CONDITION_ALT})(?:\\]\\])?,\\s+the\\s+spell\\b`,
    '\\bwhen\\s+the\\s+(?:target|creature)\\s+enters\\b',
    // Only some of the creatures there, and nothing on the map says which: the
    // Freezing Sphere's "creatures that were swimming on the surface".
    '\\bcreatures?\\s+that\\s+(?:was|were)\\s+\\w+ing\\b',
    // A second save, which the cast does not ask (MYDND-440): Whirlwind's "In
    // addition, a Large or smaller creature that fails the save must succeed on
    // a Strength saving throw or become Restrained".
    '\\bin\\s+addition,\\s+an?\\s+[^.]*?\\bmust\\s+succeed\\s+on\\s+an?\\s+\\w+\\s+saving\\s+throw\\s+or\\b',
    // The caster's own cost, not the target's: Contact Other Plane's "you take
    // 6d6 Psychic damage and have the Incapacitated condition".
    "\\byou\\s+(?:take\\b[^.]*?\\band\\s+)?(?:have|has|are|become|fall)\\s+(?:the\\s+)?(?:\\[\\[)?(?:" + CONDITION_ALT + ')',
  ].join('|'),
  'i',
)

/**
 * A line that starts one option of several: a bold label (`**Asleep.**`,
 * `***Fear.***`), a table row, or a sub-heading (`- #### Elk`). Eyebite, Symbol,
 * Reality Break, Prismatic Spray and Divine Word list conditions this way, and
 * the target gets one of them, never all.
 */
const OPTION_LINE = /^\s*(?:\*\*\*?[^*\n]+?\.\*\*\*?|\||(?:-\s+)?#{2,6}\s)/

const IMPOSITION = new RegExp(
  `(?:\\b(?:have|has|gains?|is|are|becomes?|falls?|knocked|rendered)\\s+(?:also\\s+)?(?:the\\s+)?)(?:\\[\\[)?(${CONDITION_ALT})(?:\\]\\])?(?:\\s+(and|or)\\s+(?:the\\s+)?(?:\\[\\[)?(${CONDITION_ALT})(?:\\]\\])?)?(?:\\s+conditions?)?`,
  'gi',
)

/** The ways a note says its damage is not the cast's. Each match ends past its dice. */
const DAMAGE_LATER: readonly RegExp[] = [
  // Geas: "While Charmed, the creature takes 5d10 Psychic damage if it acts ...".
  new RegExp(`\\bwhile\\s+(?:\\[\\[)?(?:${CONDITION_ALT})(?:\\]\\])?,\\s+the\\s+(?:target|creature)\\s+takes\\s+\\d+d\\d+`, 'i'),
  // "takes 4d6 Bludgeoning damage at the end of each of its turns" (MYDND-445).
  EACH_OF_ITS_TURNS,
  // "If the Charmed creature ends its turn within 5 feet of you, it takes 4d8".
  new RegExp(`\\bif\\s+the\\s+(?:(?:\\[\\[)?(?:${CONDITION_ALT})(?:\\]\\])?\\s+)?(?:target|creature)\\s+ends\\s+its\\s+turn\\b[^.]*?\\btakes\\s+\\d+d\\d+`, 'i'),
  // The save it repeats: "... at the end of each of its turns for the duration.
  // On a successful save, it takes 4d10".
  /\bat\s+the\s+end\s+of\s+each\s+of\s+its\s+turns\b[^.]*\.\s+On\s+a\s+successful\s+save,\s+(?:it|the\s+(?:target|creature))\s+takes\s+\d+d\d+/i,
]

/** "On a successful save, the creature takes the damage only": the damage of the failure. */
const SAME_DAMAGE = /\bon\s+a\s+successful\s+save,\s+(?:it|the\s+(?:target|creature))\s+takes\s+the\s+damage\s+only\b/i

/** The dice the prose deals on one side of the save, or null. */
const diceOn = (prose: string, side: 'successful' | 'failed'): string | null =>
  new RegExp(`\\bon\\s+a\\s+${side}\\s+save,\\s+(?:it|the\\s+(?:target|creature))\\s+(?:instead\\s+)?takes\\s+(\\d+d\\d+)`, 'i').exec(prose)?.[1] ?? null

/** Banishing Smite: "If the attack reduces the target to 50 Hit Points or fewer". */
const SAVE_UP_TO = /\breduces\s+the\s+target\s+to\s+(\d+)\s+hit\s+points\s+or\s+fewer\b/i

/** A smite's damage, or nothing where the prose adds none to an attack. */
function strikeDamage(prose: string): Pick<SpellConditionSpec, 'damage' | 'strike' | 'against'> {
  if (!addsToAttack(prose)) return {}
  const against = extraAgainst(prose)
  return { damage: 'always', strike: true, ...(against ? { against } : {}) }
}

/**
 * When the damage lands, where a failed save does not decide it. Dice before a
 * later clause are the cast's own, so those stay on the save.
 *
 * A success that deals other dice than the failure is `parseSaveSides`'s to read.
 */
function damageTiming(prose: string): Pick<SpellConditionSpec, 'damage' | 'strike' | 'against' | 'saveUpTo'> {
  const strike = strikeDamage(prose)
  if (strike.damage) {
    const upTo = SAVE_UP_TO.exec(prose)
    return { ...strike, ...(upTo ? { saveUpTo: Number(upTo[1]) } : {}) }
  }
  const cast = /\b\d+d\d+\b/.exec(prose)
  if (!cast) return {}
  const isLater = DAMAGE_LATER.some(said => {
    const later = said.exec(prose)
    return later !== null && later.index <= cast.index
  })
  // A dragon's breath (MYDND-447). A second save with no shape of its own may be the same cast's, and is left alone.
  const shape = shapeIn(prose)
  if (isLater || (shape && isSecondSaves(prose, shape.index))) return { damage: 'later' }
  if (SAME_DAMAGE.test(prose)) return { damage: 'always' }
  const saved = diceOn(prose, 'successful')
  const failed = diceOn(prose, 'failed')
  if (saved === null) return {}
  return failed === null ? { damage: 'success' } : saved === failed ? { damage: 'always' } : {}
}

/**
 * "Pushed 10 feet away from you" on a failed save (MYDND-417). Only from the
 * caster: *away from that space* is another point, and a push of *up to* so
 * many feet, or in a direction of your choice, is the caster's to make.
 */
function savePush(prose: string): Pick<SpellConditionSpec, 'push'> {
  const feet = /\bpushed\s+(\d+)\s+feet\s+away\s+from\s+you\b/i.exec(prose)
  return feet ? { push: { feet: Number(feet[1]), ignoresSize: !/\bLarge or smaller\b/i.test(prose) } } : {}
}

/**
 * A labelled bullet is a statblock line or one benefit of several, and is
 * skipped, but this one is what the cast does (MYDND-440): "- **Elemental
 * Pulse:** When you cast this spell ... has the Prone condition". Reading them
 * all made Command always Prone.
 */
const CAST_BULLET = /^\s*-\s+\*\*[^*]+\*\*:?\s+When\s+you\s+cast\s+this\s+spell\b/i

/** The prose in blocks: the preamble, then one block per option line. Higher-slot and Circle-spell text is dropped. */
function proseBlocks(note: string): { option: boolean; lines: string[] }[] {
  const body = stripFrontmatter(note).replace(/\*\*(?:Using a Higher-Level Spell Slot|At Higher Levels|Casting as a Circle Spell)\.\*\*[\s\S]*/i, '')
  const blocks: { option: boolean; lines: string[] }[] = [{ option: false, lines: [] }]
  for (const line of body.split(/\r?\n/)) {
    if (OPTION_LINE.test(line)) blocks.push({ option: true, lines: [] })
    if (/^\s*(?:#|-\s+#|\*[^*]|-\s+\*\*)/.test(line) && !CAST_BULLET.test(line)) continue
    blocks[blocks.length - 1].lines.push(line)
  }
  return blocks
}

/**
 * Parses imposed standard 5e conditions and their trigger from a spell note body.
 * Returns null if the spell imposes no standard condition via a save or attack hit.
 */
export function parseSpellConditions(note: string): SpellConditionSpec | null {
  const blocks = proseBlocks(note)
  const prose = blocks.map(block => block.lines.join(' ')).join(' ')

  const save = saveIn(prose)
  const isAttack = /\b(?:on a hit|spell attack)\b/i.test(prose)
  if (!save && !isAttack) return null

  const conditions: string[] = []
  let choices: string[] | undefined
  let optionsWithConditions = 0
  // Whether a condition lands in a sentence before any save is named: the save
  // that follows is the one that ends it (Blinding Smite, Power Word Stun).
  let saveNamed = false
  let landsUnsaved = false
  // Whether every condition waits for a critical hit: "On a Critical Hit, the target has the Restrained condition".
  let onlyCritical = true

  for (const block of blocks) {
    let found = false
    for (const sentence of block.lines.join(' ').split(/(?<=[.!?])\s+/)) {
      if (/\bsav(?:e|ing throw)\b/i.test(sentence)) saveNamed = true
      if (NEGATIVE_CLAUSE.test(sentence)) continue
      IMPOSITION.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = IMPOSITION.exec(sentence)) !== null) {
        const first = match[1].toLowerCase()
        found = true
        if (!saveNamed) landsUnsaved = true
        if (!/\bon\s+a\s+critical\s+hit\b/i.test(sentence.slice(0, match.index))) onlyCritical = false
        if (!conditions.includes(first)) conditions.push(first)
        if (match[3]) {
          const conj = match[2].toLowerCase()
          const second = match[3].toLowerCase()
          if (conj === 'and') {
            if (!conditions.includes(second)) conditions.push(second)
          } else if (conj === 'or' && !choices) {
            choices = first === second ? [first] : [first, second]
          }
        }
      }
    }
    if (block.option && found) optionsWithConditions += 1
  }

  if (conditions.length === 0) return null

  // Conditions spread over two or more options are a choice the caster (or a
  // die) makes, so each is offered alone (Eyebite: Unconscious, Frightened or Poisoned).
  if (optionsWithConditions >= 2) choices = [...conditions]

  const offered = { conditions, ...(choices && choices.length > 1 ? { choices } : {}) }
  if (!isAttack && landsUnsaved) return { trigger: 'cast', save: null, halfOnSave: false, ...offered, ...strikeDamage(prose) }
  return {
    trigger: isAttack ? 'hit' : 'save',
    save,
    halfOnSave: halvesOnSave(prose),
    ...offered,
    ...(isAttack ? (onlyCritical ? { onCritical: true as const } : {}) : { ...damageTiming(prose), ...savePush(prose) }),
  }
}

/**
 * A smite that imposes no condition and asks no save as it is cast (MYDND-417):
 * its damage simply lands. What it does later (Searing Smite's burning and the
 * save that ends it) is the GM's. Read from the preamble alone, because extra
 * damage under an option's label is one choice of several.
 */
function parseSmite(note: string): SpellConditionSpec | null {
  const strike = strikeDamage(proseBlocks(note)[0].lines.join(' '))
  return strike.damage ? { trigger: 'cast', save: null, halfOnSave: false, conditions: [], ...strike } : null
}

/**
 * Spells whose note names a save and a condition, and which ask no one target
 * for that save as they are cast (MYDND-415): the sleeper's comes in its dream,
 * a spirit's or a wall's when a creature comes near, a tremor's or a storm's is
 * every creature's for hundreds of feet. They roll their dice and touch no
 * token, as Call Lightning does.
 */
const NO_CAST_SAVE: ReadonlySet<string> = new Set([
  'conjureelemental',
  'dream',
  'earthquake',
  'prismaticwall',
  'stormofvengeance',
])

/**
 * A bolt that leaps from its first target to others (MYDND-419), where it
 * imposes no condition: each of them saves as the spell is cast, so the note's
 * first save is theirs and no name is needed.
 */
function parseLeaping(note: string): SpellConditionSpec | null {
  if (parseSpellTargets(note)?.near?.of !== 'first') return null
  const prose = stripFrontmatter(note)
  const save = saveIn(prose)
  return save ? { trigger: 'save', save, halfOnSave: halvesOnSave(prose), conditions: [] } : null
}

/**
 * An illusion in one creature's mind (Phantasmal Force, MYDND-440): "no larger
 * than a 10-foot Cube and that is perceivable only to the target". The size is
 * the illusion's, so `parseSpellArea` reads no area in it.
 */
export const isPhantasm = (prose: string): boolean => /\bno\s+larger\s+than\s+a\s+\d+-foot\s+cube\b[^.]*\bperceivable\s+only\s+to\s+the\s+target\b/i.test(prose)

/** Its one target saves as it is cast, and what the illusion deals comes on the caster's turns. */
function parsePhantasm(note: string): SpellConditionSpec | null {
  const prose = stripFrontmatter(note)
  const save = isPhantasm(prose) ? saveIn(prose) : null
  return save ? { trigger: 'save', save, halfOnSave: false, conditions: [], damage: 'later' } : null
}

/** Spell attacks, and no area: what a hit deals is the roll's, and the rest is the GM's (MYDND-447). */
function parseStruck(note: string): SpellConditionSpec | null {
  const attack = parseSpellStrike(stripFrontmatter(note))
  return attack ? { trigger: 'hit', save: null, halfOnSave: false, conditions: [], attack } : null
}

/** The conditions one sentence imposes; of a choice (`Blinded or Deafened`), the first. */
function imposedIn(sentence: string): string[] {
  if (NEGATIVE_CLAUSE.test(sentence)) return []
  const found = [...sentence.matchAll(IMPOSITION)].flatMap(m => (m[3] && m[2].toLowerCase() === 'and' ? [m[1], m[3]] : [m[1]]))
  return [...new Set(found.map(name => name.toLowerCase()))]
}

/**
 * A save whose two sides each deal dice of their own (MYDND-478): the ten Grim
 * Hollow curses, 2d10 on a success and 4d10 on a failure. Each side's conditions
 * are those its own sentence names, so a later stage's are nobody's.
 */
function parseSaveSides(note: string): SpellConditionSpec | null {
  const prose = proseBlocks(note).map(block => block.lines.join(' ')).join(' ')
  const save = saveIn(prose)
  const dice = diceOn(prose, 'successful')
  const failed = diceOn(prose, 'failed')
  if (!save || dice === null || failed === null || dice === failed || damageTiming(prose).damage) return null
  const sentenceOn = (side: 'successful' | 'failed'): string => new RegExp(`\\bon\\s+a\\s+${side}\\s+save,[^.]*`, 'i').exec(prose)?.[0] ?? ''
  return {
    trigger: 'save',
    save,
    halfOnSave: false,
    conditions: imposedIn(sentenceOn('failed')),
    onSuccess: { dice, conditions: imposedIn(sentenceOn('successful')) },
  }
}

/** "For the duration, you can use a Magic action to do one of the following." */
const LATER_ACTIONS = /\bfor\s+the\s+duration,\s+you\s+can\s+(?:use|take)\s+an?\s+(?:magic|bonus)\s+action\s+to\s+do\s+one\s+of\s+the\s+following\b/i

/**
 * A spell whose failed save only opens a menu of later actions (Soul Effigy,
 * MYDND-478): the dice and the conditions below that line are those actions',
 * so the cast asks its save and lands nothing. Dice above it are the cast's own,
 * and such a spell is not read here.
 */
function parseLaterActions(note: string): SpellConditionSpec | null {
  const prose = stripFrontmatter(note)
  const menu = LATER_ACTIONS.exec(prose)
  if (!menu) return null
  const onCast = prose.slice(0, menu.index)
  const save = saveIn(onCast)
  if (!save || /\d+d\d+/.test(onCast) || /\bspell attack\b/i.test(onCast)) return null
  return { trigger: 'save', save, halfOnSave: false, conditions: parseSpellConditions(onCast)?.conditions ?? [], damage: 'later' }
}

/**
 * What casting `spell` asks and imposes on each target, or null where nothing is
 * resolved on one. Only a save has several targets here: a spell that rolls to
 * hit counts its attacks (`attackCount`). One whose sides deal their own dice has
 * one: its save is rolled before its damage, which one roll could not serve for two.
 */
export function spellCastSpec(note: string, spell: string): SpellConditionSpec | null {
  if (NO_CAST_SAVE.has(compact(spell))) return null
  const own = parseLaterActions(note) ?? parseSaveSides(note)
  if (own) return own
  const spec = parseSpellConditions(note) ?? parseSpellSave(note, spell) ?? parsePhantasm(note) ?? parseLeaping(note) ?? parseStruck(note) ?? parseSmite(note)
  // One that also imposes a condition on a hit was read for the condition.
  if (spec?.trigger === 'hit' && !spec.attack) {
    const attack = parseSpellStrike(stripFrontmatter(note))
    return attack ? { ...spec, attack } : spec
  }
  const targets = spec?.trigger === 'save' && spec.save ? parseSpellTargets(note) : null
  return spec && targets ? { ...spec, targets } : spec
}

/**
 * Spells that make their one target save as they are cast, and impose no
 * standard condition. Each was read in its Lore note before it went in; what
 * else a failure does (Harm's lower maximum, Phantasmal Killer's later saves) is
 * the GM's to apply.
 */
const SAVE_SPELLS: ReadonlySet<string> = new Set([
  // The 2024 PHB: no damage on a success, then half.
  'disintegrate',
  'mindsliver',
  'sacredflame',
  'tollthedead',
  'viciousmockery',
  'befuddlement',
  'blight',
  'dissonantwhispers',
  'fingerofdeath',
  'harm',
  'hellishrebuke',
  'inflictwounds',
  'mindspike',
  'phantasmalkiller',
  // Its failure loses the target's spell, which nothing here holds: said, for the GM to apply (MYDND-409).
  'counterspell',
  // Its failure is Disadvantage on Strength and -1d8 damage: rolled and said, for the GM to apply.
  'rayofenfeeblement',
  // Other books.
  'antagonize',
  'frostbite',
  'immolation',
  'infestation',
  // Pulled on the failed save, and hurt only if that ends beside the caster (`spellPull`).
  'lightninglure',
  'negativeenergyflood',
  'timeravage',
  'wardaway',
  ...BOOK_SAVE_SPELLS,
])

/** Toll the Dead: "If the target is missing any of its Hit Points, it instead takes 1d12". */
const WOUNDED_DIE = /\bmissing any of its hit points, it instead takes \d+d(\d+)/i

/** The same number of dice, of the size a wounded target takes: `2d8+4` is `2d12+4`. */
export const woundedFormula = (formula: string, die: number): string =>
  formula.replace(/(\d+)d\d+/i, (_, count: string) => `${count}d${die}`)

/**
 * The save a single-target spell with no condition asks for (MYDND-398), or null.
 * `parseSpellConditions` finds the rest, by the condition they impose.
 *
 * Which spells is a table, because a save in the prose does not say who makes
 * it or when: Wall of Fire, Cordon of Arrows and Searing Smite name one too. The
 * ability and the half are the note's. A note that makes a spell attack (Inflict
 * Wounds before 2024) has no save to roll.
 */
export function parseSpellSave(note: string, spell: string): SpellConditionSpec | null {
  if (!SAVE_SPELLS.has(compact(spell))) return null
  const prose = stripFrontmatter(note)
  const save = saveIn(prose)
  if (!save || /\bspell attack\b/i.test(prose)) return null
  const wounded = WOUNDED_DIE.exec(prose)
  return {
    trigger: 'save',
    save,
    halfOnSave: halvesOnSave(prose),
    conditions: [],
    ...(wounded ? { woundedDie: Number(wounded[1]) } : {}),
  }
}

/**
 * Reads a creature's condition immunities (lowercased) from its linked note.
 *
 * Supports:
 * - Bestiary ` ```statblock ` fences (`condition_immunities: Charmed, Poisoned`).
 * - Player ` ```vault-vitals ` fences (`defenses` with `type: condition_immunity`).
 * - Player ` ```charsheet ` fences (`defenses` and `worn_defenses` with `type: condition_immunity`).
 */
export function conditionImmunitiesFrom(note: string): string[] {
  const out = new Set<string>()

  // 1. Bestiary statblock fence (or bare statblock lines in tests).
  const statblock = extractFence(note, 'statblock') ?? note
  const line = /^condition_immunities:\s*(.*)$/im.exec(statblock)?.[1] ?? ''
  if (line) {
    for (const raw of line.replace(/^["']|["']$/g, '').split(/[,;]/)) {
      const value = raw.trim().toLowerCase()
      if (value) out.add(value)
    }
  }

  // 2. Player `vault-vitals` fence.
  const vitals = extractVitalsFromNote(note)
  for (const def of vitals.defenses) {
    if (def.type === 'condition_immunity' && def.value) out.add(def.value.trim().toLowerCase())
  }

  // 3. Player `charsheet` fence (`defenses` and `worn_defenses`).
  const charsheetRaw = extractFence(note, 'charsheet')
  if (charsheetRaw) {
    try {
      const parsed = fromYaml(charsheetRaw) as Record<string, unknown> | null
      for (const key of ['defenses', 'worn_defenses'] as const) {
        const list = parsed?.[key]
        if (!Array.isArray(list)) continue
        for (const entry of list) {
          const item = entry as { type?: unknown; value?: unknown } | null
          if (item?.type === 'condition_immunity' && typeof item.value === 'string' && item.value.trim()) {
            out.add(item.value.trim().toLowerCase())
          }
        }
      }
    } catch {
      // A reader degrades on malformed YAML (ADR 0003).
    }
  }

  return [...out]
}

/** Whether `immunities` blocks `condition` (case-insensitive exact match). */
export function isImmuneToCondition(condition: string, immunities: readonly string[]): boolean {
  const key = condition.trim().toLowerCase()
  if (!key) return false
  return immunities.some(entry => entry.trim().toLowerCase() === key)
}

/**
 * Whether a linked note belongs to a player character (and therefore owns a
 * ` ```vault-vitals ` fence that should stay in sync with Atlas token conditions).
 * Never returns true for a bestiary statblock note.
 */
export function isCharacterNote(note: string, frontmatter?: Record<string, unknown> | null): boolean {
  if (frontmatter && typeof frontmatter.vc_ddb_id === 'string' && frontmatter.vc_ddb_id.trim() !== '') return true
  if (extractFence(note, 'charsheet') !== null) return true
  if (extractFence(note, 'vault-character') !== null) return true
  return false
}

/**
 * Resolves a canonical 5e condition name (`'prone'`) to the condition ID used by
 * the open Atlas map's active game system / collection.
 *
 * - When Atlas reports a non-empty `definitions` list for the map, matches by
 *   case-insensitive name (or id suffix) and returns `null` if the system has no
 *   matching condition.
 * - When Atlas reports an empty list, the map is in no game system or
 *   collection and Atlas offers no conditions there at all: null, rather than
 *   an id its token badges cannot draw and its next rules change strips.
 * - When `definitions` is absent (an Atlas without `collectionRules`, or a test
 *   double), falls back to Atlas' built-in D&D 5e ID (`dnd5e-<slug>`, the shape
 *   Atlas 0.21.4 gives its own 5e system's conditions).
 */
export function resolveAtlasConditionId(
  condition: string,
  definitions?: readonly AtlasConditionDef[] | null,
): string | null {
  const key = condition.trim().toLowerCase()
  if (!key) return null

  if (definitions) {
    const byName = definitions.find(d => typeof d.name === 'string' && d.name.trim().toLowerCase() === key)
    if (byName && typeof byName.id === 'string' && byName.id) return byName.id
    const slug = key.replace(/\s+/g, '-')
    const byId = definitions.find(
      d => typeof d.id === 'string' && (d.id.toLowerCase() === slug || d.id.toLowerCase().endsWith(`-${slug}`)),
    )
    return byId?.id ?? null
  }

  return CONDITION_SET.has(key) ? `dnd5e-${key.replace(/\s+/g, '-')}` : null
}

/**
 * Computes the 5.5e Topple weapon mastery save DC:
 * `8 + Proficiency Bonus + attack ability modifier`.
 */
export function toppleDc(
  abilities: readonly { label: string; mod: number }[] | null | undefined,
  proficiencyBonus: number | null | undefined,
  attackAbility?: string | null,
): number | null {
  if (typeof proficiencyBonus !== 'number' || !Number.isFinite(proficiencyBonus)) return null
  if (!abilities || abilities.length === 0) return null
  const want = (attackAbility?.trim() || 'STR').toUpperCase()
  const ability = abilities.find(a => a.label.trim().toUpperCase() === want)
  if (!ability || !Number.isFinite(ability.mod)) return null
  return 8 + proficiencyBonus + ability.mod
}

/** Formats condition outcomes for one target into readable summary phrases. */
export function formatConditionOutcomes(outcomes: readonly ConditionOutcome[]): string[] {
  const applied: string[] = []
  const immune: string[] = []
  const unsupported: string[] = []
  for (const outcome of outcomes) {
    const name = conditionDisplay(outcome.condition)
    if (!name) continue
    if (outcome.status === 'applied' && !applied.includes(name)) applied.push(name)
    else if (outcome.status === 'immune' && !immune.includes(name)) immune.push(name)
    else if (outcome.status === 'unsupported' && !unsupported.includes(name)) unsupported.push(name)
  }
  const parts: string[] = []
  if (applied.length > 0) parts.push(applied.join(', '))
  if (immune.length > 0) parts.push(`immune to ${immune.join(', ')}`)
  if (unsupported.length > 0) parts.push(`${unsupported.join(', ')} not in map rules`)
  return parts
}
