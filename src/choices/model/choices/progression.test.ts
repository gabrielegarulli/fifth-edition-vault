import { describe, expect, it } from 'vitest'

import type { ClassFence, SubclassFence } from '../../../compendium'
import { blankDraft, withClass, withLevel } from '../draft'
import { FIGHTER, WARLOCK, row as classRow } from './__fixtures__/classes'
import { itemComplete, levelItems } from './completeness'
import { invocationCountAt } from './invocations'
import { neededOptionalFeatureIds, progressionCountAt, progressionCounts, progressionFeatures } from './optionalFeatures'
import type { FeatureRow } from './types'

/**
 * Questions from an imported 5etools `optionalfeatureProgression` (MYDND-335).
 *
 * The fences are what the 5etools importer (MYDND-333) writes: the progression
 * passed through into `data`, no `choices` on any feature. The progressions are
 * 5etools' own: the Artificer's 20-element array, the Battle Master's map.
 */

const ARTIFICER_INFUSIONS = [0, 4, 4, 4, 4, 6, 6, 6, 6, 8, 8, 8, 8, 10, 10, 10, 10, 12, 12, 12]
const WARLOCK_INVOCATIONS = [0, 2, 2, 2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8]

const IMPORTED_ARTIFICER: ClassFence = {
  name: 'Artificer',
  source: 'TCE',
  hit_die: 8,
  data: {
    optionalfeatureProgression: [{ name: 'Infusions', featureType: ['AI'], progression: ARTIFICER_INFUSIONS }],
  },
  features: [
    { name: 'Magical Tinkering', level: 1, description: 'Tinker.' },
    { name: 'Infuse Item', level: 2, description: 'You gain the ability to imbue mundane items.' },
  ],
}

/** A 2014 Warlock as imported: no Invocations column the table reader knows, the count in the progression. */
const IMPORTED_WARLOCK: ClassFence = {
  name: 'Warlock',
  source: 'PHB',
  hit_die: 8,
  data: {
    optionalfeatureProgression: [{ name: 'Eldritch Invocations', featureType: ['EI'], progression: WARLOCK_INVOCATIONS }],
  },
  features: [{ name: 'Eldritch Invocations', level: 2, description: 'Fragments of forbidden knowledge.' }],
}

const IMPORTED_SORCERER: ClassFence = {
  name: 'Sorcerer',
  source: 'PHB',
  hit_die: 6,
  data: {
    optionalfeatureProgression: [{ name: 'Metamagic', featureType: ['MM'], progression: { 3: 2, 10: 3, 17: 4 } }],
  },
  features: [{ name: 'Metamagic', level: 3, description: 'Twist your spells.' }],
}

const IMPORTED_BATTLE_MASTER: SubclassFence = {
  name: 'Battle Master',
  class_name: 'Fighter',
  class_source: 'PHB',
  source: 'PHB',
  data: {
    optionalfeatureProgression: [{ name: 'Maneuvers', featureType: ['MV:B'], progression: { 3: 3, 7: 5, 10: 7, 15: 9 } }],
  },
  features: [{ name: 'Combat Superiority', level: 3, description: 'Superiority dice.' }],
}

const rows = (ownerId: string, fence: ClassFence | SubclassFence): FeatureRow[] =>
  (fence.features ?? []).map(f => ({
    id: `${ownerId}:${f.level}:x`,
    name: f.name,
    level: f.level,
    description: f.description ?? null,
    choices: f.choices ?? null,
    data: {},
  }))

describe('progressionCounts', () => {
  it("reads 5etools' 20-element array as the levels where the count changes", () => {
    expect(progressionCounts(ARTIFICER_INFUSIONS)).toEqual({ 2: 4, 6: 6, 10: 8, 14: 10, 18: 12 })
  })

  it('reads the { level: count } map, dropping zero and junk', () => {
    expect(progressionCounts({ 3: 3, 7: 5, 0: 1, x: 2, 9: 0, 11: 'n' })).toEqual({ 3: 3, 7: 5 })
  })

  it('reads anything else as nothing', () => {
    expect(progressionCounts(null)).toEqual({})
    expect(progressionCounts('3')).toEqual({})
  })
})

describe('progressionFeatures', () => {
  it('turns an imported subclass map into one optional_features question that grows', () => {
    const [f, ...rest] = progressionFeatures('battle-master', 'Fighter', IMPORTED_BATTLE_MASTER.data, [], 9)
    expect(rest).toEqual([])
    expect(f).toEqual({
      id: 'battle-master#ofp:maneuvers',
      name: 'Maneuvers',
      level: 3,
      description: null,
      choices: { type: 'optional_features', name: 'Maneuvers', featureType: ['MV:B'], progression: { 3: 3, 7: 5, 10: 7, 15: 9 } },
      data: {},
    })
  })

  it('maps EI to invocations and MM to metamagic, whose count is the one at the level', () => {
    const [inv] = progressionFeatures('warlock', 'Warlock', IMPORTED_WARLOCK.data, [], 5)
    expect(inv?.choices?.type).toBe('invocations')
    expect(inv?.level).toBe(2)
    const [mm] = progressionFeatures('sorcerer', 'Sorcerer', IMPORTED_SORCERER.data, [], 10)
    expect(mm?.choices).toMatchObject({ type: 'metamagic', count: 3 })
  })

  it("borrows the description of the note's feature of the same name", () => {
    const own = rows('warlock', IMPORTED_WARLOCK)
    const [inv] = progressionFeatures('warlock', 'Warlock', IMPORTED_WARLOCK.data, own, 2)
    expect(inv?.description).toBe('Fragments of forbidden knowledge.')
    // Its id stays its own, so the note's feature and the question never share an answer.
    expect(inv?.id).not.toBe(own[0]?.id)
  })

  it("asks nothing for a code a feature's explicit choices already ask (every Lore-exported note)", () => {
    const lore: FeatureRow[] = [{
      id: 'battle-master:3:maneuver-options',
      name: 'Maneuver Options',
      level: 3,
      description: null,
      choices: { type: 'optional_features', name: 'Maneuvers', featureType: ['MV:B'], progression: { 3: 3 } },
      data: {},
    }]
    expect(progressionFeatures('battle-master', 'Fighter', IMPORTED_BATTLE_MASTER.data, lore, 3)).toEqual([])
  })

  it('counts a Fighting Style feature as asking every FS code', () => {
    const style: FeatureRow[] = [{ id: 'f:1:fs', name: 'Fighting Style', level: 1, description: null, choices: { type: 'fighting_style' }, data: {} }]
    const data = { optionalfeatureProgression: [{ name: 'Fighting Style', featureType: ['FS:X'], progression: { 1: 1 } }] }
    expect(progressionFeatures('homebrew', 'Homebrew', data, style, 1)).toEqual([])
    expect(progressionFeatures('homebrew', 'Homebrew', data, [], 1)).toHaveLength(1)
  })

  it('skips an entry with no codes or no counts', () => {
    const data = {
      optionalfeatureProgression: [
        { name: 'No codes', progression: { 1: 1 } },
        { name: 'No counts', featureType: ['ZZ'], progression: [0, 0] },
        'junk',
      ],
    }
    expect(progressionFeatures('x', 'X', data, [], 20)).toEqual([])
  })
})

describe('invocationCountAt with an imported progression', () => {
  it('falls back to the EI progression when the class table has no Invocations column', () => {
    const source = { row: classRow('warlock', 'Warlock'), fence: IMPORTED_WARLOCK }
    expect(invocationCountAt(source, 1)).toBe(0)
    expect(invocationCountAt(source, 5)).toBe(3)
    expect(progressionCountAt(IMPORTED_WARLOCK.data, 'ei', 20)).toBe(8)
  })

  it("keeps the class table's count when it has one", () => {
    const source = { row: classRow('warlock', 'Warlock'), fence: WARLOCK }
    const tableOnly = invocationCountAt(source, 2)
    const both = { row: classRow('warlock', 'Warlock'), fence: { ...WARLOCK, data: { ...WARLOCK.data, ...IMPORTED_WARLOCK.data } } }
    expect(invocationCountAt(both, 2)).toBe(tableOnly)
  })
})

describe('levelItems with an imported optionalfeatureProgression', () => {
  it('asks an imported Battle Master its maneuvers, and the optional-features notes load for it', () => {
    const source = { row: classRow('fighter', 'Fighter'), fence: FIGHTER }
    const draft = withLevel(withClass(blankDraft(), source, 0), 7, FIGHTER, 0)
    const items = levelItems(draft, [{ index: 0, source, subclassId: 'battle-master', subclassFence: IMPORTED_BATTLE_MASTER }])
    const item = items.find(i => i.feature.id === 'battle-master#ofp:maneuvers')
    expect(item).toMatchObject({ kind: 'optional_features', isSubclass: true, level: 3 })
    if (!item) return

    const notes = [{ id: 'trip-attack', featureTypes: ['MV:B'] }, { id: 'agonizing-blast', featureTypes: ['EI'] }]
    expect(neededOptionalFeatureIds([item], notes)).toEqual(['trip-attack'])

    const ctx = { feats: [], masteryCount: 0, invocationCount: 0 }
    const picks = (n: number) => ({ type: 'optional_features', label: 'Maneuvers', picks: Array.from({ length: n }, (_, i) => ({ name: `M${i}` })) })
    const answered = (n: number) => ({ ...draft, featureChoices: { ...draft.featureChoices, [item.feature.id]: picks(n) } })
    // Five maneuvers at level 7, from the map.
    expect(itemComplete(item, answered(4), ctx)).toBe(false)
    expect(itemComplete(item, answered(5), ctx)).toBe(true)
  })

  it('asks an imported Artificer its infusions from level 2, not at level 1', () => {
    const source = { row: classRow('artificer', 'Artificer'), fence: IMPORTED_ARTIFICER }
    const at = (level: number) =>
      levelItems(withLevel(withClass(blankDraft(), source, 0), level, IMPORTED_ARTIFICER, 0), [
        { index: 0, source, subclassId: null, subclassFence: null },
      ]).filter(i => i.kind === 'optional_features')
    expect(at(1)).toEqual([])
    const [item] = at(2)
    expect(item?.feature).toMatchObject({ id: 'artificer#ofp:infusions', name: 'Infusions', choices: { featureType: ['AI'] } })
  })

  it('asks an imported Warlock its invocations', () => {
    const source = { row: classRow('warlock', 'Warlock'), fence: IMPORTED_WARLOCK }
    const draft = withLevel(withClass(blankDraft(), source, 0), 2, IMPORTED_WARLOCK, 0)
    const items = levelItems(draft, [{ index: 0, source, subclassId: null, subclassFence: null }])
    expect(items.filter(i => i.kind === 'invocations').map(i => i.feature.id)).toEqual(['warlock#ofp:eldritch-invocations'])
  })

  it('asks a Lore-exported Warlock its invocations once, as before', () => {
    const source = { row: classRow('warlock', 'Warlock'), fence: { ...WARLOCK, data: { ...WARLOCK.data, ...IMPORTED_WARLOCK.data } } }
    const draft = withLevel(withClass(blankDraft(), source, 0), 2, source.fence, 0)
    const items = levelItems(draft, [{ index: 0, source, subclassId: null, subclassFence: null }])
    const inv = items.filter(i => i.kind === 'invocations')
    expect(inv).toHaveLength(1)
    expect(inv[0]?.feature.id).not.toContain('#ofp:')
  })
})
