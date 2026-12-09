import { describe, expect, it } from 'vitest'

import { languageSegments } from './languageLinks'

const NOTES = [
  { name: 'Common', path: 'languages/common.md' },
  { name: 'Giant', path: 'languages/giant.md' },
  { name: 'Deep Speech', path: 'languages/deep-speech.md' },
  { name: 'Common Sign Language', path: 'languages/common-sign-language.md' },
  { name: "Thieves' Cant", path: 'languages/thieves-cant.md' },
]

describe('languageSegments (MYDND-332)', () => {
  it('links each language a note exists for, and leaves the rest as text', () => {
    expect(languageSegments('Common, Giant plus telepathy 60 ft.', NOTES)).toEqual([
      { text: 'Common', path: 'languages/common.md' },
      { text: ', ', path: null },
      { text: 'Giant', path: 'languages/giant.md' },
      { text: ' plus telepathy 60 ft.', path: null },
    ])
  })

  it('takes the longest name, whole words only, case and apostrophe ignored', () => {
    expect(languageSegments('understands Common Sign Language and deep speech but can’t speak', NOTES).filter(s => s.path).map(s => s.path)).toEqual([
      'languages/common-sign-language.md',
      'languages/deep-speech.md',
    ])
    expect(languageSegments('Thieves’ Cant', NOTES)).toEqual([{ text: 'Thieves’ Cant', path: 'languages/thieves-cant.md' }])
    expect(languageSegments('Giantish', NOTES)).toEqual([{ text: 'Giantish', path: null }])
  })

  it('is the text alone with no notes, and nothing for no text', () => {
    expect(languageSegments('Abyssal', [])).toEqual([{ text: 'Abyssal', path: null }])
    expect(languageSegments('', NOTES)).toEqual([])
  })
})
