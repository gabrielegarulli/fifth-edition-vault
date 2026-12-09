import type { SourcedLanguageGrant } from '@vault/derive/languages.js'

import { languageChoiceText, languageGrantOptions, languagePicksAt, type LanguageNote } from '../model/choices'
import type { BuilderDraft } from '../model/draft'
import { SlotSelects, type SetDraft } from './fields'

/**
 * One grant's language picks (MYDND-332): Thieves' Cant's one, Deft
 * Explorer's two, a feat's. A select per pick, each refusing a language the
 * character knows from elsewhere and saying where from; written to
 * `draft.languagePicks[grant.key]`.
 *
 * The Class step draws it under the feature, the Background step under the
 * feat. `held` is everything known besides this grant's own picks.
 */
export function LanguageGrantPicks({
  grant,
  draft,
  setDraft,
  notes,
  held,
}: {
  grant: SourcedLanguageGrant
  draft: BuilderDraft
  setDraft: SetDraft
  notes: readonly LanguageNote[]
  held: Readonly<Record<string, string>>
}) {
  const choice = grant.grant.choice
  if (!choice) return null
  const picks = languagePicksAt(draft, grant.key, choice)
  const fixed = grant.grant.fixed
  return (
    <>
      <p className="bst-note">
        {fixed.length > 0 ? `You know ${fixed.join(' and ')}. ` : ''}
        {languageChoiceText(choice)}
      </p>
      <SlotSelects
        count={choice.count}
        label={i => (choice.count > 1 ? `Language ${i + 1}` : 'Language')}
        picks={picks}
        options={languageGrantOptions(choice, notes, held)}
        disabled={(value, i) => Boolean(held[value.toLowerCase()]) && value !== picks[i]}
        placeholder="— Choose a language"
        onChange={next =>
          setDraft(d => ({ ...d, languagePicks: { ...(d.languagePicks ?? {}), [grant.key]: next } }))
        }
      />
    </>
  )
}
