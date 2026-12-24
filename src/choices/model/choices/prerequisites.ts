import { flattenResolvedEffects, proficiencyBaseline } from '@vault/derive/effectBaking.js'
import { isRepeatableFeat } from '@vault/derive/featAbilities.js'
import { isFightingStyleFeat } from '@vault/derive/fightingStyles.js'
import { evaluatePrerequisite, type PrerequisiteContext, type PrerequisiteSheet } from '@vault/derive/prerequisiteEvaluator.js'
import { prerequisiteReader } from '@vault/derive/prerequisiteLine.js'
import { resolveProficiencies, type ResolvedProficiencies } from '@vault/derive/proficiency.js'

import { baseClassName, type FeatRow } from '../../../compendium'
import { ABILITY_KEYS, type AbilityKey, type BuilderDraft, type StepKey } from '../draft'

import { judgedScores } from './abilityScores'
import { featureRows } from './features'
import { ORIGIN_FEAT_OWNER, invocationOwner } from './feats'
import { asList, asRecord } from './shared'
import { casters } from './spells'
import type { ClassContext, FeatData, OpenChoice } from './types'

// What a feat asks of the character, and which feats it already holds (MYDND-402).
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.
//
// **Advisory, always.** An unmet prerequisite is said, in the list and under the
// pick, and never refuses it: a table may waive one. What the notes do not say
// ("Have died") gets no warning either. Only a feat already held is refused,
// because taking it twice gives nothing.

/** A feat the character holds: who took it, and which. */
export interface HeldFeat {
  /** The `featureChoices` key it was answered under, or `ORIGIN_FEAT_OWNER`. */
  owner: string
  id: string
  name: string
}

/**
 * Every feat the draft holds, wherever it came from: the background's origin
 * feat, an Ability Score Improvement, a boon, a species, a fighting style, one
 * added on the sheet, and the Origin feat an invocation names.
 */
export function heldFeats(draft: Pick<BuilderDraft, 'originFeat' | 'featureChoices'>): HeldFeat[] {
  const held: HeldFeat[] = draft.originFeat
    ? [{ owner: ORIGIN_FEAT_OWNER, id: draft.originFeat.id, name: draft.originFeat.name }]
    : []
  const add = (owner: string, id: unknown, name: unknown) => {
    if (typeof id === 'string' && id) held.push({ owner, id, name: typeof name === 'string' ? name : id })
  }
  for (const [key, answer] of Object.entries(draft.featureChoices)) {
    const choice = asRecord(answer)
    if (choice?.type === 'feat' || choice?.type === 'boon') add(key, choice.featId, choice.featName)
    if (choice?.type === 'invocations') {
      asList(choice.invocations).forEach((p, i) => {
        const target = asRecord(asRecord(p)?.target)
        if (target?.kind === 'origin_feat') add(invocationOwner(key, i), target.id, target.name)
      })
    }
  }
  return held
}

/** What the character is judged on. Absent is unknown, and unknown never warns. */
export interface PrerequisiteFacts {
  sheet: PrerequisiteSheet
  context: PrerequisiteContext
  /** `sheet.proficiency` whole; null while a class note is still being read. */
  training: ResolvedProficiencies | null
}

/** Everything read from the vault that the draft alone does not say. */
export interface FactSources {
  contexts: readonly ClassContext[]
  /** The species as `raceData` hands it over, for the training it gives. */
  race: { id: string; name: string; data: Readonly<Record<string, unknown>> } | null
  /** The held feats with their fences: a half-feat's +1, the training one gives. */
  feats: readonly FeatData[]
  /** The sheet's own scores, where there is a sheet; otherwise the draft's are worked out. */
  scores?: Partial<Record<AbilityKey, number>> | null
}

/** The character's level: a class row with nothing picked has none. */
const levelOf = (draft: Pick<BuilderDraft, 'classes'>): number =>
  draft.classes.reduce((sum, c) => sum + (c.id ? c.level : 0), 0)

/**
 * The names of the features the classes and subclasses give at their levels, or
 * null while a note is still being read: an absent list is not an empty one.
 */
export function featureNames(draft: Pick<BuilderDraft, 'classes'>, contexts: readonly ClassContext[]): string[] | null {
  const names: string[] = []
  for (const [i, cls] of draft.classes.entries()) {
    if (!cls.id) continue
    const context = contexts[i]
    if (!context?.source?.fence || (cls.subclass && !context.subclassFence)) return null
    for (const f of [...(context.source.fence.features ?? []), ...(context.subclassFence?.features ?? [])]) {
      if (typeof f?.name === 'string' && f.level <= cls.level) names.push(f.name)
    }
  }
  return names
}

/** Whether a class or subclass gives the Fighting Style feature by now. */
export const hasFightingStyle = (draft: Pick<BuilderDraft, 'classes'>, contexts: readonly ClassContext[]): boolean =>
  (featureNames(draft, contexts) ?? []).some(n => n.trim().toLowerCase() === 'fighting style')

/** The armour and weapons the choices train, through the bake's own rules. */
function trainingOf(draft: BuilderDraft, { contexts, race, feats }: FactSources): ResolvedProficiencies {
  const classRows = draft.classes.flatMap((c, i) => {
    if (!c.id) return []
    const source = contexts[i]?.source
    // A hole, not a gap: the index says first class or multiclass, and a class
    // whose note is missing makes the baseline unknown.
    return [source?.fence ? { id: source.row.id, name: source.row.name, data: source.fence.data ?? {} } : null]
  })
  // Rows as the bake hands them over (`bake.ts`): the fence's own, unread here.
  const rows = (ownerId: string, features: Parameters<typeof featureRows>[1], level: number): Array<Record<string, unknown>> =>
    featureRows(ownerId, features)
      .filter(f => f.level <= level)
      .map(f => ({ ...f }))
  const featureLists = draft.classes.flatMap((c, i) => {
    const context = contexts[i]
    if (!c.id || !context) return []
    return [
      rows(c.id, context.source?.fence?.features, c.level),
      rows(c.subclass?.id ?? '', context.subclassFence?.features, c.level),
    ]
  })
  const speciesRow: Record<string, unknown> | null = race
    ? { ...race, data: { ...race.data, effects: asList(race.data.traits).flatMap(t => asList(asRecord(t)?.effects)) } }
    : null
  const effects = flattenResolvedEffects({
    feats: feats.map(f => ({ id: f.id, name: f.name, data: f.data })),
    race: speciesRow,
    featureLists,
    classRows,
    featureChoices: draft.featureChoices,
    originFeat: draft.originFeat,
    raceChoice: draft.race,
    totalLevel: levelOf(draft),
  })
  return resolveProficiencies({ baseline: proficiencyBaseline({ classRows, featureLists }), effects })
}

/** The facts of a draft in the builder or the level-up panel. */
export function draftFacts(draft: BuilderDraft, sources: FactSources): PrerequisiteFacts {
  const scores = sources.scores ?? judgedScores(draft, sources.feats)
  const classed = draft.classes.filter(c => c.id)
  const features = featureNames(draft, sources.contexts)
  const casting =
    features === null
      ? undefined
      : casters(draft, sources.contexts.map(c => c.source), sources.contexts.map(c => c.subclassFence)).length > 0
  const training = features === null ? null : trainingOf(draft, sources)
  return {
    sheet: {
      abilityScores: scores ? ABILITY_KEYS.map(key => ({ key, score: scores[key] })) : undefined,
      feats: heldFeats(draft).map(f => ({ name: f.name })),
      totalLevel: classed.length > 0 ? levelOf(draft) : undefined,
      race: draft.race?.name ?? null,
      lineage: draft.race?.subrace ?? null,
      proficiency: training,
    },
    context: {
      classes: classed.map(c => ({ name: baseClassName(c.name ?? ''), level: c.level })),
      spellcasting: casting,
      pactMagic: casting,
      background: draft.background?.name ?? null,
      features: features ?? undefined,
    },
    training,
  }
}

/** The vault's own names: what a bare word on a prerequisite line is checked against. */
export interface PrerequisiteNames {
  species: readonly string[]
  feats: readonly string[]
}

/**
 * What the character lacks for a feat, in words, or null when it qualifies or
 * the line cannot be judged. "Strength 13 (you have 8) or Dexterity 13 (you
 * have 12)".
 */
export function unmetPrerequisite(
  feat: Pick<FeatRow, 'prerequisite'>,
  { sheet, context }: PrerequisiteFacts,
  read: ReturnType<typeof prerequisiteReader>,
): string | null {
  const envelope = read(feat.prerequisite)
  const { qualified, missing } = evaluatePrerequisite(envelope, sheet, context)
  if (qualified !== 'no' || missing.length === 0) return null
  return missing.join(envelope?.any ? ' or ' : ', ')
}

/** What one feat question may offer, and what it says of each feat. */
export interface FeatOffer {
  /** What the character lacks for the feat, or null. */
  unmet: (feat: Pick<FeatRow, 'prerequisite'>) => string | null
  /** Feats held elsewhere that may not be taken again. */
  taken: ReadonlySet<string>
  /** Whether a Fighting Style feat may be taken here: the feature is held, and the style is not another class's. */
  stylable: (feat: Pick<FeatRow, 'kind' | 'prerequisiteClass'>) => boolean
  /** The character's total level: an Epic Boon is a feat of level 19. */
  level: number
  /** What the character is trained in, for a weapon mastery's picker (`canMaster`); null while unread. */
  training: ResolvedProficiencies | null
}

/** A question's own offer, by its `featureChoices` key or `ORIGIN_FEAT_OWNER`; null for a feat not yet given one. */
export type FeatOffers = (key: string | null) => FeatOffer

/** The level an Epic Boon asks, whatever its note says. */
export const EPIC_BOON_LEVEL = 19

/** The draft with one question unanswered. */
function without(draft: BuilderDraft, key: string | null): BuilderDraft {
  if (key === ORIGIN_FEAT_OWNER) return { ...draft, originFeat: null }
  if (key === null || !(key in draft.featureChoices)) return draft
  return { ...draft, featureChoices: Object.fromEntries(Object.entries(draft.featureChoices).filter(([k]) => k !== key)) }
}

/**
 * Which Fighting Style feats a character may take outside the feature itself:
 * none without the feature, and a replacement style (Blessed Warrior) only for
 * the class it belongs to.
 */
export function styleRule(
  classes: ReadonlyArray<{ name?: string | null }>,
  held: boolean,
): (feat: Pick<FeatRow, 'kind' | 'prerequisiteClass'>) => boolean {
  const names = new Set(classes.map(c => baseClassName(c.name ?? '')))
  return feat => !isFightingStyleFeat(feat) || (held && (!feat.prerequisiteClass || names.has(feat.prerequisiteClass)))
}

/**
 * The offers of every feat question a draft asks.
 *
 * **A question is judged without its own answer**: Grappler's +1 to Strength
 * must not be what makes Strength 13, and a feat is not "taken" by the pick
 * that takes it.
 */
export function featOffers(draft: BuilderDraft, sources: FactSources, names: PrerequisiteNames): FeatOffers {
  const read = prerequisiteReader(names)
  return key => {
    const rest = without(draft, key)
    const held = heldFeats(rest)
    const ids = new Set(held.map(f => f.id))
    const repeatable = new Set(sources.feats.filter(f => isRepeatableFeat(f.data)).map(f => f.id))
    const facts = draftFacts(rest, { ...sources, feats: sources.feats.filter(f => ids.has(f.id)) })
    return {
      unmet: feat => unmetPrerequisite(feat, facts, read),
      taken: new Set([...ids].filter(id => !repeatable.has(id))),
      stylable: styleRule(rest.classes, hasFightingStyle(rest, sources.contexts)),
      level: levelOf(rest),
      training: facts.training,
    }
  }
}

/**
 * The feats picked in the builder whose prerequisite is not met, for the sidebar
 * and Review (MYDND-402). `keys` names the questions the builder draws and the
 * step each is on, so a feat added on the sheet is not listed against a step
 * with nothing to change.
 */
export function unmetFeatPicks(
  draft: BuilderDraft,
  offers: FeatOffers,
  feats: readonly FeatRow[],
  keys: ReadonlyMap<string, StepKey>,
): OpenChoice[] {
  return heldFeats(draft).flatMap(({ owner, id }) => {
    const step = keys.get(owner)
    const feat = step ? feats.find(f => f.id === id) : undefined
    const unmet = feat ? offers(owner).unmet(feat) : null
    return step && feat && unmet ? [{ step, text: unmetText(feat.name, unmet) }] : []
  })
}

/** How an unmet prerequisite reads under a pick, in the sidebar and on Review. */
export const unmetText = (name: string, unmet: string): string => `${name}: prerequisite not met. It needs ${unmet}`
