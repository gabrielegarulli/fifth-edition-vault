import { describe, expect, it } from 'vitest'

import type { ClassFence, FeatRow } from '../../../compendium'
import { blankDraft, withClass, withLevel, type BuilderDraft } from '../draft'

import { ORIGIN_FEAT_OWNER } from './feats'
import { CLERIC, FIGHTER, WARLOCK, ctx, row } from './__fixtures__/classes'
import { featOffers, heldFeats, unmetFeatPicks, type FactSources } from './prerequisites'
import type { ClassContext, FeatData } from './types'

/** What a feat asks, and which feats are already held (MYDND-402). */

const SCORES = { str: 12, dex: 14, con: 13, int: 10, wis: 10, cha: 10 }
const TRAINED: ClassFence = { ...FIGHTER, data: { ...FIGHTER.data, armorProficiencies: ['light', 'medium', 'heavy', 'shields'] } }

function drafted(id: string, fence: ClassFence, level: number, over: Partial<BuilderDraft> = {}) {
  const draft = withLevel(withClass(blankDraft(), { row: row(id, fence.name), fence }, 0), level, fence, 0)
  const contexts: ClassContext[] = [ctx(0, id, fence)]
  return { draft: { ...draft, abilityScores: SCORES, ...over }, contexts }
}

const NAMES = { species: ['Elf', 'Tengu'], feats: ['Alert', 'Chef', 'Grappler'] }
const line = (prerequisite: string | null) => ({ prerequisite })
const offer = (
  { draft, contexts }: ReturnType<typeof drafted>,
  key: string | null = null,
  over: Partial<FactSources> = {},
) => featOffers(draft, { contexts, race: null, feats: [], ...over }, NAMES)(key)

const halfFeat = (id: string, name: string, repeatable = false): FeatData => ({
  id,
  name,
  source: 'XPHB',
  kind: 'general',
  data: {
    benefits: [
      { effects: [{ type: 'ability_score_choice', options: ['str', 'dex'], amount: 1, max: 20 }] },
      ...(repeatable ? [{ key: 'repeatable', name: 'Repeatable', text: 'You can take this feat more than once.' }] : []),
    ],
  },
})

const ALERT = { id: 'alert', name: 'Alert', source: 'XPHB' } as unknown as BuilderDraft['originFeat']

describe('unmet prerequisites (MYDND-402)', () => {
  it('says what a score or the level lacks, and nothing once it is met', () => {
    const at4 = offer(drafted('fighter', FIGHTER, 4))
    expect(at4.unmet(line('Level 4+, Strength 13+'))).toBe('Strength 13 (you have 12)')
    expect(at4.unmet(line('Level 4+, Strength or Dexterity 13+'))).toBeNull()
    expect(at4.unmet(line('Level 8+'))).toBe('Level 8 (you are level 4)')
    expect(at4.unmet(line(null))).toBeNull()
  })

  it('gives no warning it cannot justify: an unread line, or scores nobody has set', () => {
    const set = drafted('fighter', FIGHTER, 4)
    expect(offer(set).unmet(line('Have died'))).toBeNull()
    const eights = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }
    const unset = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }
    for (const abilityScores of [eights, unset]) {
      expect(offer({ ...set, draft: { ...set.draft, abilityScores } }).unmet(line('Strength 13+'))).toBeNull()
    }
  })

  it("does not let a feat's own +1 meet its own prerequisite, but counts another feat's", () => {
    const pick = { type: 'feat', featId: 'grappler', featName: 'Grappler', abilityBonus: 'str' }
    const state = drafted('fighter', FIGHTER, 4, { featureChoices: { asi: pick } })
    const feats = [halfFeat('grappler', 'Grappler')]
    expect(offer(state, 'asi', { feats }).unmet(line('Strength 13+'))).toBe('Strength 13 (you have 12)')
    expect(offer(state, 'another', { feats }).unmet(line('Strength 13+'))).toBeNull()
  })

  it('reads spellcasting, armour training and held feats off the character', () => {
    const warlock = offer(drafted('warlock', WARLOCK, 4, { originFeat: ALERT }))
    const fighter = offer(drafted('fighter', TRAINED, 4))
    expect(warlock.unmet(line('Spellcasting or Pact Magic feature'))).toBeNull()
    expect(fighter.unmet(line('Spellcasting or Pact Magic feature'))).not.toBeNull()
    expect(fighter.unmet(line('Proficiency with heavy armor'))).toBeNull()
    expect(warlock.unmet(line('Alert feat'))).toBeNull()
    expect(fighter.unmet(line('Alert feat'))).not.toBeNull()
  })

  it('judges a species by its lineage where the line names one', () => {
    const tengu = (subrace: string) =>
      offer(drafted('fighter', FIGHTER, 4, { race: { id: 'tengu', name: 'Tengu', subrace } as BuilderDraft['race'] }))
    expect(tengu('Karasu Tengu').unmet(line('Tengu (Karasu)'))).toBeNull()
    expect(tengu('Hanataka Tengu').unmet(line('Tengu (Karasu)'))).not.toBeNull()
    expect(tengu('Karasu Tengu').unmet(line('Elf'))).not.toBeNull()
  })

  it('judges no feature while a class note is unread', () => {
    const { draft } = drafted('fighter', FIGHTER, 4)
    const unread: ClassContext[] = [{ index: 0, source: null, subclassId: null, subclassFence: null }]
    expect(offer({ draft, contexts: unread }).unmet(line('Spellcasting or Pact Magic feature'))).toBeNull()
  })
})

describe('held feats (MYDND-402)', () => {
  const choices = {
    asi: { type: 'feat', featId: 'chef', featName: 'Chef' },
    boon: { type: 'boon', featId: 'boon-of-fate', featName: 'Boon of Fate' },
    score: { type: 'score', first: 'str', second: 'str' },
    inv: { type: 'invocations', invocations: [{ name: 'Lessons', target: { kind: 'origin_feat', id: 'lucky', name: 'Lucky' } }] },
  }

  it('finds them wherever they came from', () => {
    const held = heldFeats({ originFeat: ALERT, featureChoices: choices })
    expect(held.map(f => f.id)).toEqual(['alert', 'chef', 'boon-of-fate', 'lucky'])
  })

  it('refuses a second copy, unless the feat is repeatable or it is this question’s own', () => {
    const state = drafted('fighter', FIGHTER, 8, { featureChoices: choices })
    const once = [halfFeat('chef', 'Chef')]
    expect(offer(state, 'asi2', { feats: once }).taken.has('chef')).toBe(true)
    expect(offer(state, 'asi', { feats: once }).taken.has('chef')).toBe(false)
    expect(offer(state, 'asi2', { feats: [halfFeat('chef', 'Chef', true)] }).taken.has('chef')).toBe(false)
  })

  it('does not count the origin feat against its own question', () => {
    const state = drafted('fighter', FIGHTER, 1, { originFeat: ALERT })
    expect(offer(state, ORIGIN_FEAT_OWNER).taken.has('alert')).toBe(false)
    expect(offer(state).taken.has('alert')).toBe(true)
  })
})

describe('Fighting Style feats (MYDND-402)', () => {
  type Styled = Pick<FeatRow, 'kind' | 'prerequisiteClass'>
  const style = (prerequisiteClass: string | null = null): Styled => ({ kind: 'fighting_style', prerequisiteClass })

  it('need the feature, and a replacement style its own class', () => {
    const fighter = offer(drafted('fighter', FIGHTER, 1))
    const cleric = offer(drafted('cleric', CLERIC, 5))
    expect([fighter.stylable(style()), cleric.stylable(style())]).toEqual([true, false])
    expect(fighter.stylable(style('Paladin'))).toBe(false)
    expect(cleric.stylable({ kind: 'general', prerequisiteClass: null })).toBe(true)
  })
})

describe('unmetFeatPicks (MYDND-402)', () => {
  it('names the picks on the steps it is given, and no others', () => {
    const { draft, contexts } = drafted('fighter', FIGHTER, 4, {
      featureChoices: {
        asi: { type: 'feat', featId: 'grappler', featName: 'Grappler' },
        feat_chef: { type: 'feat', featId: 'chef', featName: 'Chef' },
      },
    })
    const feats = [
      { id: 'grappler', name: 'Grappler', prerequisite: 'Strength 13+' },
      { id: 'chef', name: 'Chef', prerequisite: 'Strength 13+' },
    ] as FeatRow[]
    const offers = featOffers(draft, { contexts, race: null, feats: [] }, NAMES)
    expect(unmetFeatPicks(draft, offers, feats, new Map([['asi', 'class']]))).toEqual([
      { step: 'class', text: 'Grappler: prerequisite not met. It needs Strength 13 (you have 12)' },
    ])
  })
})
