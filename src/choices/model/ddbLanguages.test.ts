import { describe, expect, it } from 'vitest'
import { featureLanguageGrant, languageGrantKey } from '@vault/derive/languages.js'

import { ddbLanguageAnswers } from './ddbLanguages'

// MYDND-332: D&D Beyond's one list, shared out as the builder's answers.
const grant = (id: string, description: string) => ({
  key: languageGrantKey.feature(id),
  source: id,
  level: 1,
  grant: featureLanguageGrant({ description }),
})

describe('ddbLanguageAnswers', () => {
  it("drops what the bake grants, gives the background two Standard ones and a grant the rest", () => {
    const answers = ddbLanguageAnswers(
      ['Common', 'Elvish', "Thieves' Cant", 'Abyssal', 'Dwarvish', 'Gnomish'],
      ['Elvish'],
      [grant('rogue:1:thieves-cant', "You know Thieves' Cant and one other language of your choice.")],
    )
    expect(answers).toEqual({
      languages: ['Dwarvish', 'Gnomish'],
      languagePicks: { 'feature:rogue:1:thieves-cant': ['Abyssal'] },
    })
  })

  it('keeps what fits nowhere, after the two, rather than drop it', () => {
    expect(ddbLanguageAnswers(['Common', 'Abyssal', 'Sylvan', 'Orc', 'Giant'], [], [])).toEqual({
      languages: ['Orc', 'Giant', 'Abyssal', 'Sylvan'],
      languagePicks: {},
    })
  })

  it('spells a language as the tables do, and takes it once', () => {
    expect(ddbLanguageAnswers(['common', 'ELVISH', 'Elvish'], [], []).languages).toEqual(['Elvish'])
  })
})
