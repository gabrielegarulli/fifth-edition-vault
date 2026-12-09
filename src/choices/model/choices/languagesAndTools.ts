import type { ProficiencyChoice } from '@vault/derive/speciesChoices.js'
import { languageOptions, RARE_LANGUAGES, STANDARD_LANGUAGES } from '@vault/derive/languages.js'
import { TOOL_SLUGS, toolName, toolSlugsIn } from '@vault/derive/tools.js'

import { ALL_SKILLS, SKILL_NAME } from './skills'

import type { ToolChoice } from '../../../compendium'
import type { BuilderDraft } from '../draft'

// Languages and background tools (MYDND-171).
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.

// --- Languages and background tools (MYDND-171) ---------------------------------

/**
 * The SRD's Standard Languages table, less Common, which every character
 * knows. derive's since MYDND-332, beside the Rare and secret ones.
 */
export { RARE_LANGUAGES, STANDARD_LANGUAGES }

/** "Common plus two languages you roll or choose from the Standard Languages table." */
export const LANGUAGE_PICKS = 2

export function languagesComplete(draft: BuilderDraft): boolean {
  return (draft.languages ?? []).filter(Boolean).length >= LANGUAGE_PICKS
}

export function withLanguagePick(draft: BuilderDraft, slot: number, language: string): BuilderDraft {
  const languages = Array.from({ length: LANGUAGE_PICKS }, (_, i) => draft.languages?.[i] ?? '')
  languages[slot] = language
  return { ...draft, languages }
}

export const TOOL_CHOICE_LABEL: Record<ToolChoice['category'], string> = {
  gaming: 'Gaming set',
  artisan: "Artisan's tools",
  instrument: 'Musical instrument',
}

export const toolSlugsOf = (category: ToolChoice['category']): string[] => toolSlugsIn(category)

/** The picks of one kind, among everything the draft holds. */
export function toolPicksIn(draft: BuilderDraft, category: ToolChoice['category']): string[] {
  const slugs = new Set(toolSlugsOf(category))
  return (draft.backgroundTools ?? []).filter(t => slugs.has(t))
}

export function withToolPick(draft: BuilderDraft, category: ToolChoice['category'], slot: number, slug: string): BuilderDraft {
  const picks = toolPicksIn(draft, category)
  const others = (draft.backgroundTools ?? []).filter(t => !picks.includes(t))
  picks[slot] = slug
  return { ...draft, backgroundTools: [...others, ...picks.filter(Boolean)] }
}

export function toolChoiceComplete(draft: BuilderDraft, { category, count }: ToolChoice): boolean {
  return toolPicksIn(draft, category).length >= count
}

// --- A species' proficiency choices (MYDND-243) ---------------------------------

export interface ProficiencyOption {
  value: string
  label: string
}

/**
 * What one species proficiency choice offers: its own list where it has one,
 * else every option of its kind, narrowed by its category (`artisan` tools,
 * `standard` languages). A weapon is any weapon note the vault has, by name.
 */
export function speciesProficiencyOptions(
  choice: ProficiencyChoice,
  {
    weaponNames = [],
    languageNotes = [],
  }: {
    weaponNames?: readonly string[]
    /** The vault's language notes (MYDND-332): a homebrew language is offered too. */
    languageNotes?: ReadonlyArray<{ name: string; category?: string | null }>
  } = {},
): ProficiencyOption[] {
  switch (choice.kind) {
    case 'skill':
      return (choice.from ?? ALL_SKILLS).map(s => ({ value: s, label: SKILL_NAME[s] ?? s }))
    case 'tool': {
      const slugs = choice.from ?? (choice.category ? toolSlugsIn(choice.category) : [...TOOL_SLUGS])
      return slugs.map(t => ({ value: t, label: toolName(t) ?? t })).sort((a, b) => a.label.localeCompare(b.label))
    }
    case 'language': {
      // The tables, and the vault's own notes of the same tables, never a
      // secret language nor Common (MYDND-332). A species' own list wins.
      const names = choice.from ?? languageOptions({ category: choice.category === 'standard' ? 'standard' : 'any' }, languageNotes)
      return names.map(l => ({ value: l, label: l }))
    }
    case 'weapon':
      return (choice.from ?? weaponNames).map(w => ({ value: w, label: w }))
  }
}
