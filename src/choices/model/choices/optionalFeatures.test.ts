import { describe, expect, it } from 'vitest'

import { effectSourceIds } from '@vault/derive/effectBaking.js'
import { withFeatureChoice } from '@vault/derive/builderDraft.js'

import type { FeatRow, OptionalFeatureFence, OptionalFeatureRow } from '../../../compendium'
import { blankDraft, toVaultJson, withClass, withLevel } from '../draft'
import { FIGHTER, WARLOCK, row as classRow } from './__fixtures__/classes'
import { itemComplete, levelItems } from './completeness'
import { invocationOffered, keepingPrerequisites } from './invocations'
import {
  choiceFeatureTypes,
  keepingOptionalFeaturePrerequisites,
  matchesFeatureTypes,
  mergeFightingStyleOptions,
  mergeInvocationOptions,
  mergeMetamagicOptions,
  mergeOptionalFeatureOptions,
  neededOptionalFeatureIds,
  optionalFeatureAnswer,
  optionalFeatureCost,
  optionalFeatureDescription,
  optionalFeatureMinLevel,
  optionalFeatureOffered,
  optionalFeatureRequires,
  type OptionalFeatureEntry,
} from './optionalFeatures'
import type { LevelItem } from './types'

function optEntry(
  name: string,
  featureTypes: string[],
  {
    id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    prerequisiteLevel = null as number | null,
    fence = null as OptionalFeatureFence | null,
    prose = `# ${name}\n*Optional feature | Source: HB*\n\nEffect of ${name}.`,
  } = {},
): OptionalFeatureEntry {
  const row: OptionalFeatureRow = {
    id,
    path: `optional-features/${id}.md`,
    name,
    source: 'HB',
    edition: null,
    featureTypes,
    kind: null,
    prerequisite: null,
    prerequisiteLevel,
    tree: null,
    tier: null,
    modification: false,
    martialLevel: null,
    consumes: fence?.consumes?.name ?? null,
    tags: ['optional-feature'],
  }
  return { row, fence, prose }
}

const featRow = (id: string, name: string, kind: FeatRow['kind'], prerequisiteClass: string | null = null): FeatRow =>
  ({
    id,
    path: `feats/${id}.md`,
    name,
    source: 'XPHB',
    edition: '5.5e',
    kind,
    prerequisite: null,
    prerequisiteClass,
    abilities: [],
    tags: ['feat', ...(prerequisiteClass ? ['replacement'] : [])],
    aliases: [],
  }) as unknown as FeatRow

const itemOf = (
  kind: LevelItem['kind'],
  className: string,
  choices: Record<string, unknown> | null,
  featureName = 'Feature',
): Pick<LevelItem, 'kind' | 'className' | 'feature'> => ({
  kind,
  className,
  feature: {
    id: `${className.toLowerCase()}:1:${featureName.toLowerCase()}`,
    name: featureName,
    level: 1,
    description: null,
    choices: choices as LevelItem['feature']['choices'],
    data: {},
  },
})

describe('choiceFeatureTypes and lazy id filtering (MYDND-331)', () => {
  it('maps each choice kind to its feature_type codes and honours explicit choices.featureType', () => {
    expect(choiceFeatureTypes(itemOf('invocations', 'Warlock', { type: 'invocations' }))).toEqual(['EI'])
    expect(choiceFeatureTypes(itemOf('metamagic', 'Sorcerer', { type: 'metamagic' }))).toEqual(['MM'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Fighter', { type: 'fighting_style' }))).toEqual(['FS:F', 'FS'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Fighter (2014)', { type: 'fighting_style' }))).toEqual(['FS:F', 'FS'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Paladin', { type: 'fighting_style' }))).toEqual(['FS:P', 'FS'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Ranger', { type: 'fighting_style' }))).toEqual(['FS:R', 'FS'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Bard', { type: 'fighting_style' }))).toEqual(['FS:B', 'FS'])
    expect(choiceFeatureTypes(itemOf('fighting_style', 'Warden', { type: 'fighting_style' }))).toEqual(['FS'])
    expect(
      choiceFeatureTypes(itemOf('optional_features', 'Fighter', { type: 'optional_features', name: 'Maneuvers', featureType: ['mv:b'] })),
    ).toEqual(['MV:B'])
    expect(
      choiceFeatureTypes(itemOf('optional_features', 'Barbarian', { type: 'optional_features', featureType: ['MV:CR'] })),
    ).toEqual(['MV:CR'])
    expect(choiceFeatureTypes(itemOf('optional_features', 'Fighter', { type: 'optional_features', name: 'Maneuvers' }))).toEqual(['MV:B'])
    expect(choiceFeatureTypes(itemOf('optional_features', 'Artificer', { type: 'optional_features', name: 'Infusions' }))).toEqual(['AI'])
    expect(choiceFeatureTypes(itemOf('optional_features', 'Fighter', { type: 'optional_features', name: 'Runes' }))).toEqual(['RN'])
    expect(choiceFeatureTypes(itemOf('optional_features', 'Fighter', { type: 'optional_features', name: 'Arcane Shots' }))).toEqual(['AS'])
    expect(choiceFeatureTypes(itemOf('optional_features', 'Homebrew', { type: 'optional_features', name: 'Mystery' }))).toEqual([])
    expect(choiceFeatureTypes(itemOf('asi', 'Fighter', { type: 'asi' }))).toEqual([])
  })

  it('loads only optional-features rows matching active choices', () => {
    const rows = [
      optEntry('Ghostly Gaze', ['EI']).row,
      optEntry('Lunging Attack', ['MV:B']).row,
      optEntry('Seeking Spell', ['MM']).row,
    ]
    expect(neededOptionalFeatureIds([itemOf('asi', 'Fighter', { type: 'asi' })], rows)).toEqual([])
    expect(neededOptionalFeatureIds([itemOf('invocations', 'Warlock', { type: 'invocations' })], rows)).toEqual(['ghostly-gaze'])
    expect(matchesFeatureTypes(rows[1], ['mv:b'])).toBe(true)
    expect(matchesFeatureTypes(rows[1], ['EI'])).toBe(false)
  })
})

describe('projecting an optional-feature note into a picker option', () => {
  it('strips preamble and leading Prerequisite line from prose', () => {
    const prose = [
      '# Ghostly Gaze',
      '*Eldritch Invocation | Source: XGE*',
      '',
      '**Prerequisite:** Level 7+ Warlock',
      '',
      'As an action, you gain the ability to see through solid objects.',
    ].join('\n')
    expect(optionalFeatureDescription(prose)).toBe('As an action, you gain the ability to see through solid objects.')
  })

  it('reads minLevel from flat frontmatter or fence, ignoring level 1', () => {
    const e1 = optEntry('A', ['EI'], { prerequisiteLevel: 7 })
    expect(optionalFeatureMinLevel(e1.row, null)).toBe(7)
    const e2 = optEntry('B', ['EI'], { fence: { prerequisites: [{ level: 9 }, { level: 5 }] } })
    expect(optionalFeatureMinLevel(e2.row, e2.fence)).toBe(5)
    const e3 = optEntry('C', ['EI'], { prerequisiteLevel: 1 })
    expect(optionalFeatureMinLevel(e3.row, null)).toBeUndefined()
  })

  it('extracts pact and feature prerequisites only when every alternative agrees', () => {
    expect(optionalFeatureRequires({ prerequisites: [{ level: 5, pact: 'Blade' }] })).toBe('Pact of the Blade')
    expect(optionalFeatureRequires({ prerequisites: [{ pact: 'Pact of the Chain' }] })).toBe('Pact of the Chain')
    expect(optionalFeatureRequires({ prerequisites: [{ features: ['Thirsting Blade'] }] })).toBe('Thirsting Blade')
    // OR alternatives: Level 9 Warlock OR Level 5 + Pact of the Blade — must not lock out a level 9 without Blade.
    expect(optionalFeatureRequires({ prerequisites: [{ level: 9, class: 'Warlock' }, { level: 5, pact: 'Blade' }] })).toBeUndefined()
    // All alternatives require the same pact.
    expect(
      optionalFeatureRequires({
        prerequisites: [
          { level: 5, pact: 'Blade', other: 'Path A' },
          { level: 5, pact: 'Blade', other: 'Path B' },
        ],
      }),
    ).toBe('Pact of the Blade')
  })

  it('extracts Sorcery Point cost for Metamagic and ignores other resources', () => {
    expect(optionalFeatureCost({ consumes: { name: 'Sorcery Point', amount: 2 } })).toBe(2)
    expect(optionalFeatureCost({ consumes: { name: 'Sorcery Points', amount: 1 } })).toBe(1)
    expect(optionalFeatureCost({ consumes: { name: 'Superiority Die', amount: 1 } })).toBeUndefined()
    expect(optionalFeatureCost({ consumes: { name: 'Sorcery Point' } })).toBeUndefined()
  })
})

describe('merging optional-features notes into class pickers', () => {
  it('merges EI notes into invocations with minLevel, requires, repeatable and class-note precedence', () => {
    const warlockItem = itemOf('invocations', 'Warlock', {
      type: 'invocations',
      options: [
        { name: 'Pact of the Blade', description: 'Class version.' },
        { name: "Devil's Sight", minLevel: 2, description: 'Class version.' },
      ],
    })
    const entries = [
      // Smart apostrophe duplicate — class note wins.
      optEntry('Devil’s Sight', ['EI'], { prerequisiteLevel: 5, prose: '# Devil’s Sight\n*EI*\n\nImported version.' }),
      optEntry('Eldritch Smite', ['EI'], {
        prerequisiteLevel: 5,
        fence: { prerequisites: [{ level: 5, pact: 'Blade' }] },
        prose: '# Eldritch Smite\n*EI*\n\n**Prerequisite:** Level 5+ Warlock, Pact of the Blade\n\nSpend a slot for force damage.',
      }),
      optEntry('Homebrew Blast', ['EI'], {
        prerequisiteLevel: 2,
        fence: { prerequisites: [{ level: 2, spells: ['Warlock Cantrip That Deals Damage'] }] },
        prose: '# Homebrew Blast\n*EI*\n\nPush a target.\n\n**Repeatable.** Choose another cantrip.',
      }),
      optEntry('Ambush', ['MV:B']),
    ]

    const merged = mergeInvocationOptions(warlockItem, entries)
    expect(merged.map(o => o.name)).toEqual(['Pact of the Blade', "Devil's Sight", 'Eldritch Smite', 'Homebrew Blast'])
    expect(merged.find(o => o.name === "Devil's Sight")?.description).toBe('Class version.')

    const smite = merged.find(o => o.name === 'Eldritch Smite')!
    expect(smite).toEqual({
      name: 'Eldritch Smite',
      description: 'Spend a slot for force damage.',
      minLevel: 5,
      requires: 'Pact of the Blade',
    })
    // Prerequisite works directly with invocationOffered and keepingPrerequisites.
    expect(invocationOffered(smite, [], 0, 5, 0)).toBe(false)
    expect(invocationOffered(smite, [{ name: 'Pact of the Blade' }], 1, 5, 0)).toBe(true)
    expect(keepingPrerequisites([smite])).toEqual([])

    const blast = merged.find(o => o.name === 'Homebrew Blast')!
    expect(blast.repeatable).toBe(true)
    expect(blast.cantripNote).toBe('Warlock Cantrip That Deals Damage')
  })

  it('merges MM notes into Metamagic with cost, level gate, and class-note precedence', () => {
    const item = itemOf('metamagic', 'Sorcerer', {
      type: 'metamagic',
      count: 2,
      options: [{ name: 'Quickened Spell', cost: 2, description: 'Class text.' }],
    })
    const entries = [
      optEntry('Quickened Spell', ['MM'], { fence: { consumes: { name: 'Sorcery Point', amount: 3 } } }),
      optEntry('Seeking Spell', ['MM'], {
        fence: { consumes: { name: 'Sorcery Point', amount: 2 } },
        prose: '# Seeking Spell\n*MM*\n\nReroll a missed spell attack.',
      }),
      optEntry('Master Metamagic', ['MM'], { prerequisiteLevel: 10 }),
      optEntry('Ghostly Gaze', ['EI']),
    ]
    const at3 = mergeMetamagicOptions(item, entries, 3)
    expect(at3).toEqual([
      { name: 'Quickened Spell', cost: 2, description: 'Class text.' },
      { name: 'Seeking Spell', description: 'Reroll a missed spell attack.', cost: 2 },
    ])
    expect(mergeMetamagicOptions(item, entries, 10).map(o => o.name)).toContain('Master Metamagic')
  })

  it('merges matching notes into optional_features, honours higher-level class precedence, and preserves imported picks in answers', () => {
    const item = itemOf('optional_features', 'Fighter', {
      type: 'optional_features',
      name: 'Maneuvers',
      featureType: ['MV:B'],
      progression: { 3: 3 },
      options: [
        { name: 'Parry', description: 'Class parry.' },
        { name: 'Late Trick', minLevel: 7, description: 'Class late trick.' },
      ],
    })
    const entries = [
      // Same name as level-7 class option, with no minLevel — class note still wins at level 3.
      optEntry('Late Trick', ['MV:B'], { prose: '# Late Trick\n*MV:B*\n\nImported version.' }),
      optEntry('Brace', ['MV:B'], { prose: '# Brace\n*MV:B*\n\nStrike a creature that enters your reach.' }),
      optEntry('Greater Brace', ['MV:B'], {
        fence: { prerequisites: [{ features: ['Brace'] }] },
        prose: '# Greater Brace\n*MV:B*\n\nStrike twice.',
      }),
      optEntry('Rune of Fire', ['RN']),
    ]
    const at3 = mergeOptionalFeatureOptions(item, entries, 3)
    expect(at3.map(o => o.name)).toEqual(['Parry', 'Brace', 'Greater Brace'])
    expect(optionalFeatureOffered(at3[2], [], [], 0)).toBe(false)
    expect(optionalFeatureOffered(at3[2], ['Brace'], [], 1)).toBe(true)
    expect(keepingOptionalFeaturePrerequisites(['Greater Brace'], at3)).toEqual([])
    expect(keepingOptionalFeaturePrerequisites(['Brace', 'Greater Brace'], at3)).toEqual(['Brace', 'Greater Brace'])

    expect(optionalFeatureAnswer(item, ['Parry', 'Brace'], at3)).toEqual({
      type: 'optional_features',
      label: 'Maneuvers',
      picks: [
        { name: 'Parry', description: 'Class parry.' },
        { name: 'Brace', description: 'Strike a creature that enters your reach.' },
      ],
    })
    // Dropping Brace drops Greater Brace along the prerequisite chain.
    expect(optionalFeatureAnswer(item, ['Greater Brace'], at3).picks).toEqual([])
  })

  it('merges FS:<class> notes into Fighting Style beside feats, keeps feat precedence, and completes without missing feats', () => {
    const fighterItem = itemOf('fighting_style', 'Fighter', { type: 'fighting_style' }, 'Fighting Style')
    const feats = [
      featRow('archery', 'Archery', 'fighting_style'),
      featRow('blessed-warrior', 'Blessed Warrior', 'fighting_style', 'Paladin'),
    ]
    const entries = [
      optEntry('Archery', ['FS:F'], { prose: '# Archery\n*FS:F*\n\nImported Archery.' }),
      optEntry('Tunnel Fighter', ['FS:F'], { prose: '# Tunnel Fighter\n*FS:F*\n\nEnter a defensive stance.' }),
      optEntry('Paladin Only Style', ['FS:P']),
    ]
    const merged = mergeFightingStyleOptions(fighterItem, feats, entries, 1)
    expect(merged.map(o => `${o.kind}:${o.name}`)).toEqual(['feat:Archery', 'optional:Tunnel Fighter'])

    // Saving an imported Fighting Style as `optional_features` completes the item
    // and never puts a bogus feat id into `effectSourceIds`.
    const source = { row: classRow('fighter', 'Fighter'), fence: FIGHTER }
    let draft = withLevel(withClass(blankDraft(), source, 0), 1, FIGHTER, 0)
    const items = levelItems(draft, [{ index: 0, source, subclassId: null, subclassFence: null }])
    const fsItem = items.find(i => i.kind === 'fighting_style')!
    expect(itemComplete(fsItem, draft, { feats: [], masteryCount: 0, invocationCount: 0 })).toBe(false)
    draft = withFeatureChoice(draft, fsItem.feature.id, {
      type: 'optional_features',
      label: 'Fighting Style',
      picks: [{ name: 'Tunnel Fighter', description: 'Enter a defensive stance.' }],
    })
    expect(itemComplete(fsItem, draft, { feats: [], masteryCount: 0, invocationCount: 0 })).toBe(true)
    const json = toVaultJson(draft, { classSources: [source], subclassFences: [null], race: null, background: null })
    expect(effectSourceIds(json).featIds).toEqual([])
  })

  it('keeps invocations working identically when no optional-features notes are present', () => {
    const source = { row: classRow('warlock', 'Warlock'), fence: WARLOCK }
    const draft = withLevel(withClass(blankDraft(), source, 0), 2, WARLOCK, 0)
    const [invItem] = levelItems(draft, [{ index: 0, source, subclassId: null, subclassFence: null }])
    expect(mergeInvocationOptions(invItem, []).map(o => o.name)).toEqual([
      'Pact of the Blade',
      'Agonizing Blast',
      'Thirsting Blade',
    ])
  })
})
