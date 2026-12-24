// @ts-check
// A feat's prerequisite *line* as the envelope `prerequisiteEvaluator.js` takes
// (MYDND-402).
//
// `prerequisiteParser.js` reads a feat's structured prerequisite, which a note
// does not carry: its frontmatter holds one display line, "Level 4+, Strength or
// Dexterity 13+". This reads that line back. Two writers print it, word for
// word alike (the exporter's `joinPrerequisiteAlternatives` and the importer's
// in `featHelpers.ts`), and this follows their grammar:
//
// - what a feat asks together is joined with ", ";
// - alternatives of one part each are joined "A or B", "A, B, or C";
// - alternatives of several parts are joined with "; or ".
//
// **A part it cannot read becomes `{ other: text }`, which the evaluator answers
// `unknown`.** "Have died" is not something a character holds, and a hand-written
// note may say anything. Dropping such a part would make the line look easier
// than it is; refusing on it would warn a player who qualifies.
//
// **Where the line is ambiguous, the easier reading wins**, for the same reason:
// a warning nobody earned is worse than one missed. "A, B; or C" is read as
// (A and B) or C, though A may be shared.

import { ABILITY_FULL_NAMES } from './dnd5e.js'

/** @typedef {import('./prerequisiteEvaluator.js').PrerequisiteNode} PrerequisiteNode */
/**
 * The names a bare word is checked against: "Rocborn" is a species only because
 * a note is called that, and "Magic Initiate feat" names a feat only if one is.
 *
 * @typedef {{ species?: Iterable<string>, feats?: Iterable<string> }} PrerequisiteNames
 * @typedef {{ species: ReadonlySet<string>, feats: ReadonlySet<string> }} KnownNames
 */

/** @type {ReadonlyMap<string, string>} full name, lower case → slug */
const ABILITY_SLUG = new Map(Object.entries(ABILITY_FULL_NAMES).map(([slug, name]) => [name.toLowerCase(), slug]))

/** "(2014)" at the end of a note's title names an edition, not a lineage. */
const EDITION = /\s*\((?:19|20)\d{2}\)\s*$/

/** @param {string} name */
const keyOf = name => name.replace(EDITION, '').trim().toLowerCase()

const PACT = /^spellcasting or pact magic feature$/i
const FIGHTING_STYLE = /^fighting style feature$/i
const TRAINING = /^proficiency with (.+)$/i

/**
 * "Strength 13+" or a bare "Strength": the slug, and the score when it says one.
 *
 * @param {string} text
 * @returns {{ slug: string, score: number | null } | null}
 */
function abilityPart(text) {
  const match = text.trim().match(/^([a-z]+)(?:\s+(\d+)\+?)?$/i)
  const slug = match ? ABILITY_SLUG.get(match[1].toLowerCase()) : undefined
  if (!match || !slug) return null
  return { slug, score: match[2] ? Number(match[2]) : null }
}

/**
 * The line's parts, its "A, B, or C" lists put back together: their commas are
 * the list's own, not the ones between parts.
 *
 * @param {string} line
 * @returns {string[]}
 */
function partsOf(line) {
  /** @type {string[]} */
  const out = []
  for (const piece of line.split(/,\s+/).map(s => s.trim()).filter(Boolean)) {
    if (!/^or\s/i.test(piece)) {
      out.push(piece)
      continue
    }
    const last = piece.replace(/^or\s+/i, '')
    const ability = abilityPart(last) !== null
    const members = [last]
    while (out.length > 0) {
      const before = out[out.length - 1]
      if (/^level\s+\d/i.test(before) || / or /i.test(before) || (abilityPart(before) !== null) !== ability) break
      members.unshift(before)
      out.pop()
    }
    out.push(members.join(' or '))
  }
  return out
}

/**
 * "Strength or Dexterity 13+": either score will do, each bare name taking the
 * next score written. Null when a name is not an ability.
 *
 * @param {readonly string[]} names
 * @returns {PrerequisiteNode | null}
 */
function abilityNode(names) {
  /** @type {Record<string, number>} */
  const ability = {}
  let score = null
  for (const name of [...names].reverse()) {
    const part = abilityPart(name)
    if (!part) return null
    score = part.score ?? score
    if (score === null) return null
    ability[part.slug] = score
  }
  return { ability }
}

/**
 * "medium armor", "shields", "martial weapons", in the evaluator's words.
 *
 * @param {string} text
 * @returns {string | null}
 */
function trainingPhrase(text) {
  const armour = text.match(/^(light|medium|heavy) armou?r$/i)
  if (armour) return `${armour[1].toLowerCase()} armor`
  if (/^shields?$/i.test(text)) return 'shield armor'
  const weapons = text.match(/^(simple|martial) weapons$/i)
  return weapons ? `${weapons[1].toLowerCase()} weapons` : null
}

/**
 * One requirement with no alternative in it.
 *
 * @param {string} text
 * @param {KnownNames} known
 * @returns {PrerequisiteNode}
 */
function single(text, known) {
  const level = text.match(/^level (\d+)\+?$/i)
  if (level) return { level: Number(level[1]) }
  // "Level 1 Sorcerer" is that class's level, not the character's.
  const classLevel = text.match(/^Level (\d+)\+? ([A-Z][A-Za-z'’-]*(?: [A-Z][A-Za-z'’-]*)*)$/)
  if (classLevel) return { level: Number(classLevel[1]), class: classLevel[2] }
  const ability = abilityNode([text])
  if (ability) return ability
  if (FIGHTING_STYLE.test(text)) return { feature: 'Fighting Style' }
  const training = text.match(TRAINING)
  const phrase = training ? trainingPhrase(training[1]) : null
  if (phrase) return { proficiency: phrase }
  const feat = text.match(/^(.+?) feats?$/i)
  if (feat && known.feats.has(keyOf(feat[1]))) return { feat: [feat[1]] }
  const background = text.match(/^(.+?) background$/i)
  if (background) return { background: [background[1]] }
  // "Tengu (Karasu)" is a Tengu of one lineage.
  if (known.species.has(keyOf(text.replace(/\s*\([^)]*\)$/, '')))) return { species: [text] }
  return { other: text }
}

/**
 * What one comma-separated part asks.
 *
 * @param {string} part
 * @param {KnownNames} known
 * @returns {PrerequisiteNode[]}
 */
function nodesOf(part, known) {
  if (PACT.test(part)) return [{ spellcasting: 'pact' }]
  // "Gift of Raiko and Fragment of Raiko Feats": both.
  const both = part.match(/^(.+?) feats$/i)?.[1].split(/ and /i) ?? []
  if (both.length > 1 && both.every(name => known.feats.has(keyOf(name)))) return both.map(name => ({ feat: [name] }))

  const options = part.split(/ or /i)
  if (options.length === 1) return [single(part, known)]
  const ability = abilityNode(options)
  if (ability) return [ability]
  // "Proficiency with light armor or medium armor" says its first words once.
  const training = TRAINING.test(options[0])
  const nodes = options.map(o => single(training && !TRAINING.test(o) ? `Proficiency with ${o}` : o, known))
  return nodes.every(n => n.other !== undefined) ? [{ other: part }] : [{ any: nodes }]
}

/**
 * A reader of prerequisite lines that indexes the names once and reads each
 * line once. A feat list asks about every feat in the vault, for every question
 * on the page, so indexing per line cost some 100,000 passes a render.
 *
 * @param {PrerequisiteNames} [names] the species and feats the vault has notes for
 * @returns {(line: string | null | undefined) => PrerequisiteNode | null}
 */
export function prerequisiteReader(names = {}) {
  /** @type {KnownNames} */
  const known = {
    species: new Set([...(names.species ?? [])].map(keyOf)),
    feats: new Set([...(names.feats ?? [])].map(keyOf)),
  }
  /** @type {Map<string, PrerequisiteNode>} */
  const read = new Map()
  return line => {
    if (typeof line !== 'string' || !line.trim()) return null
    const node = read.get(line) ?? envelopeOf(line, known)
    read.set(line, node)
    return node
  }
}

/**
 * One prerequisite line as an envelope, or null when there is no line.
 *
 * @param {string | null | undefined} line the note's `prerequisite`
 * @param {PrerequisiteNames} [names] the species and feats the vault has notes for
 * @returns {PrerequisiteNode | null}
 */
export const readPrerequisiteLine = (line, names) => prerequisiteReader(names)(line)

/**
 * @param {string} line
 * @param {KnownNames} known
 * @returns {PrerequisiteNode}
 */
function envelopeOf(line, known) {
  const alternatives = line
    .split(/;\s+or\s+/i)
    .map(alternative => ({ all: partsOf(alternative).flatMap(part => nodesOf(part, known)) }))
  return alternatives.length === 1 ? alternatives[0] : { any: alternatives }
}
