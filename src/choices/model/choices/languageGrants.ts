import {
  COMMON,
  featLanguageGrants,
  featureLanguageGrants,
  languageOptions,
  languagePicksFor,
  sameLanguage,
  type LanguageChoice,
  type SourcedLanguageGrant,
} from '@vault/derive/languages.js'

import type { BuilderDraft } from '../draft'

import { featureRows } from './features'
import type { ClassContext, FeatData } from './types'

// The languages a class feature, a subclass feature or a feat grants
// (MYDND-332). One module of the builder's choices (MYDND-197); index.ts says
// what the folder is.
//
// A class's and subclass's picks are asked on the Class step, under the
// feature (a `languages` level item, `levelItems`); a feat's on the Background
// step, beside the background's two. Either way the answer is
// `draft.languagePicks[grant.key]`, which the bake reads (`derive/languages.js`).

/** A language note, as a picker offers it: its name and table. */
export interface LanguageNote {
  name: string
  category?: string | null
}

/** Every class and subclass feature grant the draft's levels reach, fixed ones included. */
export function classLanguageGrants(draft: BuilderDraft, contexts: readonly ClassContext[], known: readonly string[] = []): SourcedLanguageGrant[] {
  const chosen = new Set(
    Object.values(draft.featureChoices)
      .map(a => a as { type?: unknown; optionId?: unknown } | null)
      .filter(a => a?.type === 'feature_option' && typeof a.optionId === 'string')
      .map(a => a!.optionId as string),
  )
  return contexts.flatMap(ctx => {
    const cls = draft.classes[ctx.index]
    if (!cls?.id || !ctx.source) return []
    const level = cls.level ?? 1
    const rows = [
      ...featureRows(ctx.source.row.id, ctx.source.fence?.features),
      ...(ctx.subclassId && ctx.subclassFence ? featureRows(ctx.subclassId, ctx.subclassFence.features) : []),
    ].filter(r => r.level <= level)
    return featureLanguageGrants(rows, { chosen, known })
  })
}

/**
 * The feats' grants: every feat the draft holds (an Ability Score
 * Improvement's, the species', the origin feat), each once.
 */
export function featLanguageGrantsOf(feats: readonly Pick<FeatData, 'id' | 'name' | 'data'>[], known: readonly string[] = []): SourcedLanguageGrant[] {
  return featLanguageGrants(feats, { known })
}

/** A grant's picks so far, at most its count. */
export function languagePicksAt(draft: BuilderDraft, key: string, choice: LanguageChoice | null): string[] {
  return languagePicksFor(draft.languagePicks?.[key] ?? [], choice)
}

/** The `slot`th pick of a grant set to `language`; a blank clears it. */
export function withLanguageGrantPick(draft: BuilderDraft, key: string, count: number, slot: number, language: string): BuilderDraft {
  if (slot < 0 || slot >= count) return draft
  const picks = Array.from({ length: count }, (_, i) => draft.languagePicks?.[key]?.[i] ?? '')
  picks[slot] = language
  return { ...draft, languagePicks: { ...(draft.languagePicks ?? {}), [key]: picks } }
}

/** Whether a grant's question is answered: every pick made. A fixed grant asks nothing. */
export function languageGrantComplete(draft: BuilderDraft, grant: SourcedLanguageGrant): boolean {
  const choice = grant.grant.choice
  return !choice || languagePicksAt(draft, grant.key, choice).filter(Boolean).length >= choice.count
}

/**
 * Every language the character knows other than `exceptKey`'s own picks, and
 * from where: Common, the background's two, the species', each grant's fixed
 * ones and the other grants' picks. What a picker offers as taken.
 */
export function languagesHeldBesides(
  draft: BuilderDraft,
  {
    species = [],
    grants = [],
    background = 'Background',
  }: { species?: readonly string[]; grants?: readonly SourcedLanguageGrant[]; background?: string | null },
  exceptKey: string | null,
): Record<string, string> {
  const held: Record<string, string> = {}
  const add = (names: readonly string[], from: string) => {
    for (const name of names) {
      const key = name.trim().toLowerCase()
      if (key && !held[key]) held[key] = from
    }
  }
  add([COMMON], 'every character')
  if (exceptKey !== 'background') add((draft.languages ?? []).filter(Boolean), background ?? 'Background')
  add(species, 'Species')
  for (const g of grants) {
    add(g.grant.fixed, g.source)
    if (g.key !== exceptKey) add(languagePicksAt(draft, g.key, g.grant.choice), g.source)
  }
  return held
}

export interface LanguageOption {
  value: string
  label: string
  disabled: boolean
}

/**
 * What one language select offers: the tables and the vault's notes, a
 * language known from elsewhere offered as taken, with where from. The slot's
 * own pick stays selectable, so the select still shows it.
 */
export function languageGrantOptions(
  choice: Pick<LanguageChoice, 'category' | 'suggested'> | null,
  notes: readonly LanguageNote[],
  held: Readonly<Record<string, string>>,
  current = '',
): LanguageOption[] {
  return languageOptions(choice, notes).map(name => {
    const from = held[name.toLowerCase()]
    const suggested = choice?.suggested && sameLanguage(choice.suggested, name)
    return {
      value: name,
      label: from ? `${name} (${from})` : suggested ? `${name} (suggested)` : name,
      disabled: Boolean(from) && !sameLanguage(name, current),
    }
  })
}

/** "Choose 2 languages", "Choose 1 Standard language", with the suggestion. */
export function languageChoiceText(choice: LanguageChoice): string {
  const kind = choice.category === 'standard' ? 'Standard language' : 'language'
  const base = `Choose ${choice.count} ${kind}${choice.count === 1 ? '' : 's'}`
  return choice.suggested ? `${base}: ${choice.suggested}, or another if you already know it.` : `${base}.`
}
