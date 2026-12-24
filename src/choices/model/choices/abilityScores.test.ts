import { describe, expect, it } from 'vitest'

import { blankDraft, type BuilderDraft } from '../draft'

import { adjustedScore, judgedScores, multiclassProblems, scoreOverCapText, scoresOverCap } from './abilityScores'
import type { FeatData } from './types'

describe('an increase a score cannot take (MYDND-155, MYDND-181)', () => {
  const scored = (over: Partial<BuilderDraft>): BuilderDraft => ({
    ...blankDraft(),
    abilityScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 19 },
    ...over,
  })
  const asi = { type: 'score', first: 'cha', second: 'cha' }
  const feat = (id: string, kind: string, max: number): FeatData => ({
    id,
    name: id,
    source: 'XPHB',
    kind,
    data: { benefits: [{ effects: [{ type: 'ability_score_choice', options: ['cha', 'str'], amount: 3, max }] }] },
  })

  it('holds the score at 20 and says what was lost, from whichever step set the base', () => {
    expect(scoresOverCap(scored({ featureChoices: { a: asi } }), [])).toEqual([{ ability: 'cha', score: 20, lost: 1 }])
    expect(scoreOverCapText({ ability: 'cha', score: 20, lost: 1 })).toBe('Charisma stops at 20: 1 point of increase is lost')
    expect(scoreOverCapText({ ability: 'cha', score: 20, lost: 4 })).toBe('Charisma stops at 20: 4 points of increase are lost')
  })

  it('stays quiet at exactly 20, and while the base is unassigned', () => {
    const exact = scored({ abilityScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 18 }, featureChoices: { a: asi } })
    expect(scoresOverCap(exact, [])).toEqual([])
    expect(scoresOverCap({ ...blankDraft(), featureChoices: { a: asi } }, [])).toEqual([])
  })

  it('counts a background increase and a half-feat toward the 20', () => {
    const draft = scored({
      backgroundBonuses: { primary: 'cha', secondary: 'wis' },
      featureChoices: { a: { type: 'feat', featId: 'half', abilityBonus: 'cha' } },
    })
    expect(scoresOverCap(draft, [feat('half', 'general', 20)])).toEqual([{ ability: 'cha', score: 20, lost: 4 }])
  })

  it('lets an Epic Boon pass 20, as a boon or as a feat added on the sheet', () => {
    const boon = feat('boon-of-fate', 'epic_boon', 30)
    const picked = { featId: 'boon-of-fate', abilityBonus: 'cha' }
    const base = { abilityScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 20 } }
    expect(scoresOverCap(scored({ ...base, featureChoices: { a: { type: 'boon', ...picked } } }), [boon])).toEqual([])
    expect(scoresOverCap(scored({ ...base, featureChoices: { feat_boon: { type: 'feat', ...picked } } }), [boon])).toEqual([])
  })

  it('still warns when a boon sits beside an ASI that lost a point to 20 by itself', () => {
    // The ASI is held to 20 first; the boon's +3 then goes on to its own 30.
    const draft = scored({ featureChoices: { a: asi, b: { type: 'boon', featId: 'boon-of-fate', abilityBonus: 'cha' } } })
    expect(scoresOverCap(draft, [feat('boon-of-fate', 'epic_boon', 30)])).toEqual([{ ability: 'cha', score: 23, lost: 1 }])
  })

  it('leaves a base over 20 alone: a converted character arrives with its finals', () => {
    const draft = scored({ abilityScores: { str: 8, dex: 8, con: 22, int: 8, wis: 8, cha: 8 } })
    expect(scoresOverCap(draft, [])).toEqual([])
  })
})

describe('the scores a prerequisite is judged on (MYDND-402)', () => {
  const SET = { str: 15, dex: 8, con: 14, int: 12, wis: 10, cha: 13 }
  const at = (abilityScores: BuilderDraft['abilityScores'], over: Partial<BuilderDraft> = {}): BuilderDraft => ({
    ...blankDraft(),
    abilityScores,
    ...over,
  })

  it('are null until they are set', () => {
    expect(judgedScores(at({ ...SET, cha: 0 }), [])).toBeNull()
    expect(judgedScores(at({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }), [])).toBeNull()
    expect(judgedScores(at(SET), [])).toEqual(SET)
  })

  it('carry the modifier lines, and an override wins over them', () => {
    const abilityAdjustments = [
      { id: 'a', ability: 'int', value: 2, label: '' },
      { id: 'b', ability: 'int', value: -1, label: '' },
    ] as unknown as BuilderDraft['abilityAdjustments']
    expect(adjustedScore(at(SET, { abilityAdjustments }), 'int', 12)).toBe(13)
    expect(judgedScores(at(SET, { abilityAdjustments }), [])?.int).toBe(13)
    expect(judgedScores(at(SET, { abilityAdjustments, abilityOverrides: { int: 19 } }), [])?.int).toBe(19)
  })
})

describe('multiclassProblems (MYDND-402)', () => {
  const SET = { str: 15, dex: 8, con: 14, int: 12, wis: 10, cha: 13 }
  const draft = (...names: string[]): BuilderDraft => ({
    ...blankDraft(),
    abilityScores: SET,
    classes: names.map(name => ({ ...blankDraft().classes[0], id: name.toLowerCase(), name, level: 1 })),
  })

  it('asks every class held, the first one included', () => {
    expect(multiclassProblems(draft('Wizard', 'Fighter'), [])).toEqual([
      { className: 'Wizard', text: 'Wizard: multiclass prerequisite not met. It needs Intelligence 13 (you have 12)' },
    ])
    expect(multiclassProblems(draft('Fighter', 'Wizard'), []).map(p => p.className)).toEqual(['Wizard'])
  })

  it('asks nothing of a single class until a second is being added', () => {
    expect(multiclassProblems(draft('Wizard'), [])).toEqual([])
    expect(multiclassProblems(draft('Wizard'), [], 'Rogue').map(p => p.className)).toEqual(['Wizard', 'Rogue'])
  })

  it('reads a 2014 class by its base name, and passes homebrew and unset scores', () => {
    const weak = { ...draft('Paladin (2014)', 'Fighter'), abilityScores: { ...SET, cha: 10 } }
    expect(multiclassProblems(weak, []).map(p => p.className)).toEqual(['Paladin (2014)'])
    expect(multiclassProblems(draft('Tidecaller', 'Fighter'), [])).toEqual([])
    const eights = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }
    expect(multiclassProblems({ ...draft('Wizard', 'Rogue'), abilityScores: eights }, [])).toEqual([])
  })
})
