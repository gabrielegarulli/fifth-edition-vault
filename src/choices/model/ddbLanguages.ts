// A D&D Beyond character's languages, as the builder's answers (MYDND-332).
//
// D&D Beyond lists every language a character knows, from wherever, as one
// list. The Vault keeps only the *answers*: the background's two picks
// (`languages`) and each class or subclass grant's picks (`languagePicks`),
// since Common, the species' fixed ones and a grant's fixed ones (Thieves'
// Cant) are granted again by every bake. So the converted character's list is
// what D&D Beyond knows, less what the bake will grant, shared out:
//
// 1. a **Standard** language to the background's two, as the Background step
//    offers only those;
// 2. the rest to the class grants with a pick, in order (Deft Explorer's two,
//    Thieves' Cant's one);
// 3. what is still left to a background slot still empty, then after them,
//    so nothing D&D Beyond knew is dropped.
//
// A feat's pick is not filled: the plan has no feat fences, and the language
// lands in step 3 instead, still on the sheet.
import { COMMON, STANDARD_LANGUAGES, languageName, sameLanguage, type SourcedLanguageGrant } from '@vault/derive/languages.js'

import type { BuilderDraft } from './draft'
import { LANGUAGE_PICKS } from './choices/languagesAndTools'

export interface DdbLanguageAnswers {
  languages: string[]
  languagePicks: Record<string, string[]>
}

/**
 * @param ddb D&D Beyond's languages, as `getProficiencies` labels them.
 * @param granted What the bake grants by itself: the species' fixed languages.
 * @param grants The class and subclass grants the character's levels reach, fixed ones included.
 */
export function ddbLanguageAnswers(ddb: readonly string[], granted: readonly string[], grants: readonly SourcedLanguageGrant[]): DdbLanguageAnswers {
  const given = [COMMON, ...granted, ...grants.flatMap(g => g.grant.fixed)]
  const left = [...new Set(ddb.map(l => languageName(l)).filter((l): l is string => !!l))].filter(l => !given.some(g => sameLanguage(g, l)))
  const take = (pred: (l: string) => boolean): string | null => {
    const i = left.findIndex(pred)
    return i < 0 ? null : left.splice(i, 1)[0]
  }
  const standard = (l: string) => STANDARD_LANGUAGES.some(s => sameLanguage(s, l))

  const background: string[] = []
  for (let slot = 0; slot < LANGUAGE_PICKS; slot += 1) {
    const l = take(standard)
    if (l) background.push(l)
  }
  const languagePicks: Record<string, string[]> = {}
  for (const g of grants) {
    if (!g.grant.choice) continue
    const picks: string[] = []
    for (let i = 0; i < g.grant.choice.count; i += 1) {
      const l = take(() => true)
      if (l) picks.push(l)
    }
    if (picks.length > 0) languagePicks[g.key] = picks
  }
  return { languages: [...background, ...left], languagePicks }
}

/** The draft with D&D Beyond's languages as its answers. */
export function withDdbLanguages(draft: BuilderDraft, answers: DdbLanguageAnswers): BuilderDraft {
  return {
    ...draft,
    ...(answers.languages.length > 0 ? { languages: answers.languages } : {}),
    ...(Object.keys(answers.languagePicks).length > 0 ? { languagePicks: answers.languagePicks } : {}),
  }
}
