import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { levelItems, OPTIONAL_STYLE_ID_PREFIX, type ClassContext, type OptionalFeatureEntry } from '../../model/choices'
import { FIGHTER, ROGUE, WARLOCK, row } from '../../model/choices/__fixtures__/classes'
import { blankDraft, withClass, withFeatureChoice, withLevel, withSubclass, type BuilderDraft } from '../../model/draft'
import type { ClassFence, FeatRow, OptionalFeatureFence, OptionalFeatureRow, SpellRow, SubclassFence } from '../../../compendium'
import { ObsidianProvider } from '../../../platform/obsidian/ObsidianContext'
import { TestProviders } from '../../../test-support/providers.stub.test'
import { FeaturesStep, type FeaturesStepProps } from '.'

/**
 * The five Features-step pickers no other test renders (MYDND-206): Skill,
 * Expertise, Epic Boon, optional features and a fixed-level spell. Their rules
 * are pinned in `model/choices/`; this pins the markup — that each question is
 * drawn, offers what it should, and stores under the feature's id the answer
 * the bake reads. MYDND-197's negative control found each could render nothing
 * and every suite still passed.
 *
 * Mounted as the builder and the level-up panel mount it: the step alone,
 * inside the domain providers, its `setDraft` folding each update into a local
 * draft.
 */

function fakeApp(): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  return {
    workspace: { ...events, openLinkText: () => Promise.resolve(), getLeavesOfType: () => [] },
    vault: { ...events, getFileByPath: () => null, getResourcePath: () => '' },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
}

const fence = (name: string, features: ClassFence['features']): ClassFence => ({
  name,
  source: 'XPHB',
  hit_die: 10,
  data: {},
  features,
})

const feat = (id: string, name: string, kind: FeatRow['kind']): FeatRow =>
  ({ id, name, kind, source: 'XPHB', path: `feats/${id}.md`, prerequisite: null, prerequisiteClass: null, abilities: [], tags: [], aliases: [] }) as unknown as FeatRow

const spell = (name: string, level: number): SpellRow =>
  ({ id: name.toLowerCase().replace(/\s+/g, '-'), name, level, school: 'Necromancy', ritual: false, classes: ['Warlock'], path: `spells/${name}.md` }) as unknown as SpellRow

const optFeature = (
  name: string,
  featureTypes: string[],
  {
    prerequisiteLevel = null as number | null,
    fence = null as OptionalFeatureFence | null,
    prose = `# ${name}\n*Optional feature | Source: HB*\n\nEffect of ${name}.`,
  } = {},
): OptionalFeatureEntry => ({
  row: {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    path: `optional-features/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
    name,
    source: 'HB',
    edition: null,
    featureTypes,
    kind: null,
    prerequisite: null,
    prerequisiteLevel,
    consumes: fence?.consumes?.name ?? null,
    tags: ['optional-feature'],
  } as OptionalFeatureRow,
  fence,
  prose,
})

interface Mount {
  id: string
  fence: ClassFence
  level: number
  sub?: { id: string; fence: SubclassFence }
  draft?: (d: BuilderDraft) => BuilderDraft
  props?: Partial<FeaturesStepProps>
}

function mount({ id, fence, level, sub, draft: transform, props = {} }: Mount) {
  const source = { row: row(id, fence.name), fence }
  let draft: BuilderDraft = withLevel(withClass(blankDraft(), source, 0), level, fence, 0)
  if (sub) draft = withSubclass(draft, { id: sub.id, name: sub.fence.name }, 0)
  if (transform) draft = transform(draft)
  const ctx: ClassContext[] = [{ index: 0, source, subclassId: sub?.id ?? null, subclassFence: sub?.fence ?? null }]
  const setDraft = vi.fn((update: (d: BuilderDraft) => BuilderDraft) => {
    draft = update(draft)
  })
  const all: FeaturesStepProps = {
    draft,
    setDraft: setDraft,
    items: levelItems(draft, ctx),
    feats: [],
    featData: [],
    scores: {},
    skillSources: {},
    masteryCount: 0,
    masteryWeapons: [],
    invocationCount: () => 0,
    spellsFor: () => [],
    spells: [],
    familiars: [],
    onFamiliar: () => {},
    ...props,
  }
  render(
    <ObsidianProvider app={fakeApp()}>
      <TestProviders>
        <FeaturesStep {...all} />
      </TestProviders>
    </ObsidianProvider>,
  )
  return { answer: (featureId: string) => draft.featureChoices[featureId] }
}

/** A select's options, as offered: the placeholder dropped, a refused one marked. */
const offered = (label: string | RegExp) =>
  within(screen.getByRole('combobox', { name: label }))
    .getAllByRole('option')
    .slice(1)
    .map(o => `${o.textContent}${(o as HTMLOptionElement).disabled ? ' (refused)' : ''}`)

const pick = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } })

describe('the Features step, for the pickers no page test reaches', () => {
  it('SkillPicker: offers the feature’s skills, refuses one held elsewhere, stores the slugs', () => {
    const { answer } = mount({
      id: 'barbarian',
      fence: fence('Barbarian', [
        { name: 'Primal Knowledge', level: 3, choices: { type: 'skill', count: 1, options: ['athletics', 'stealth', 'survival'] } },
      ]),
      level: 3,
      props: { skillSources: { athletics: 'Background' } },
    })
    expect(offered('Skill')).toEqual(['Athletics (Background) (refused)', 'Stealth', 'Survival'])
    pick('Skill', 'stealth')
    expect(answer('barbarian:3:primal-knowledge')).toEqual(['stealth'])
  })

  it('ExpertisePicker: offers only skills already held, stores them as an expertise answer', () => {
    const { answer } = mount({
      id: 'rogue',
      fence: ROGUE,
      level: 1,
      props: { skillSources: { stealth: 'Rogue', perception: 'Background' } },
    })
    expect(offered('Expertise 1')).toEqual(['Perception', 'Stealth'])
    expect(screen.getByRole('combobox', { name: 'Expertise 2' })).toBeTruthy()
    pick('Expertise 1', 'stealth')
    expect(answer('rogue:1:expertise')).toEqual({ type: 'expertise', skills: ['stealth'] })
  })

  it('BoonPicker: offers epic boons and no other feat, stores the boon', () => {
    const { answer } = mount({
      id: 'fighter',
      fence: fence('Fighter', [{ name: 'Epic Boon', level: 19, choices: { type: 'boon' } }]),
      level: 19,
      props: {
        feats: [
          feat('boon-of-fortitude', 'Boon of Fortitude', 'epic_boon'),
          feat('boon-of-speed', 'Boon of Speed', 'epic_boon'),
          feat('alert', 'Alert', 'origin'),
        ],
      },
    })
    expect(offered('Epic boon')).toEqual(['Boon of Fortitude', 'Boon of Speed'])
    pick('Epic boon', 'boon-of-speed')
    expect(answer('fighter:19:epic-boon')).toEqual({
      type: 'boon',
      featId: 'boon-of-speed',
      featName: 'Boon of Speed',
      featSource: 'XPHB',
    })
  })

  it('OptionalFeaturesPicker: one slot per option known, a later option waits, stores each pick with its text', () => {
    const MANEUVERS: SubclassFence = {
      name: 'Battle Master',
      class_name: 'Fighter',
      class_source: 'XPHB',
      source: 'XPHB',
      data: {},
      features: [
        {
          name: 'Combat Superiority',
          level: 3,
          choices: {
            type: 'optional_features',
            name: 'Maneuvers',
            progression: { 3: 3, 7: 5 },
            options: [
              { name: 'Parry', description: 'Reduce the damage by your superiority die.' },
              { name: 'Riposte' },
              { name: 'Trip Attack' },
              { name: 'Later Trick', minLevel: 7 },
            ],
          },
        },
      ],
    }
    const { answer } = mount({
      id: 'fighter',
      fence: fence('Fighter', []),
      level: 3,
      sub: { id: 'fighter-battle-master', fence: MANEUVERS },
    })
    expect(screen.getAllByRole('combobox', { name: /^Maneuver \d$/ })).toHaveLength(3)
    expect(offered('Maneuver 1')).toEqual(['Parry', 'Riposte', 'Trip Attack'])
    pick('Maneuver 1', 'Parry')
    expect(answer('fighter-battle-master:3:combat-superiority')).toEqual({
      type: 'optional_features',
      label: 'Maneuvers',
      picks: [{ name: 'Parry', description: 'Reduce the damage by your superiority die.' }],
    })
  })

  it('SpellChoicePicker: offers the class’s spells of the slot’s level, stores the pick with its uses', () => {
    const { answer } = mount({
      id: 'warlock',
      fence: WARLOCK,
      level: 11,
      props: { spellsFor: () => [spell('Fireball', 3), spell('Circle of Death', 6), spell('Mass Suggestion', 6)] },
    })
    expect(offered('Level 6 spell')).toEqual(['Circle of Death', 'Mass Suggestion'])
    pick('Level 6 spell', 'mass-suggestion')
    expect(answer('warlock:11:mystic-arcanum')).toEqual({
      type: 'spell_choice',
      label: 'Mystic Arcanum',
      className: 'Warlock',
      minLevel: 11,
      uses: null,
      resets: null,
      spells: [{ spellLevel: 6, spellId: 'mass-suggestion', spellName: 'Mass Suggestion' }],
    })
  })
})

describe('imported optional-features notes in the class pickers (MYDND-331)', () => {
  it('InvocationPicker: merges EI notes, enforces minLevel and requires, and lets the class note win on same name', () => {
    const { answer } = mount({
      id: 'warlock',
      fence: WARLOCK,
      level: 5,
      draft: d =>
        withFeatureChoice(d, 'warlock:1:eldritch-invocations', {
          type: 'invocations',
          invocations: [{ name: 'Pact of the Blade' }],
        }),
      props: {
        invocationCount: () => 2,
        optionalFeatures: [
          optFeature('Thirsting Blade', ['EI'], { prerequisiteLevel: 2, prose: '# Thirsting Blade\n*EI*\n\nImported copy.' }),
          optFeature('Ghostly Gaze', ['EI'], {
            prerequisiteLevel: 7,
            prose: '# Ghostly Gaze\n*EI*\n\nSee through walls.',
          }),
          optFeature('Eldritch Smite', ['EI'], {
            prerequisiteLevel: 5,
            fence: { prerequisites: [{ level: 5, pact: 'Blade' }] },
            prose: '# Eldritch Smite\n*EI*\n\n**Prerequisite:** Level 5+ Warlock, Pact of the Blade\n\nDeal extra force damage.',
          }),
          optFeature('Brace', ['MV:B']),
        ],
      },
    })
    const opts = offered('Invocation 2')
    expect(opts).toContain('Eldritch Smite · Warlock 5+ · needs Pact of the Blade')
    expect(opts).toContain('Ghostly Gaze · Warlock 7+ (refused)')
    expect(opts.filter(o => o.startsWith('Thirsting Blade'))).toHaveLength(1)
    expect(opts.some(o => o.startsWith('Brace'))).toBe(false)

    pick('Invocation 2', 'Eldritch Smite')
    expect(answer('warlock:1:eldritch-invocations')).toEqual({
      type: 'invocations',
      invocations: [
        { name: 'Pact of the Blade' },
        { name: 'Eldritch Smite', description: 'Deal extra force damage.', minLevel: 5, requires: 'Pact of the Blade' },
      ],
    })
  })

  it('MetamagicPicker: merges MM notes with Sorcery Point cost and stores the pick with its text', () => {
    const { answer } = mount({
      id: 'sorcerer',
      fence: fence('Sorcerer', [
        {
          name: 'Metamagic',
          level: 2,
          choices: { type: 'metamagic', count: 2, options: [{ name: 'Quickened Spell', cost: 2, description: 'Bonus action.' }] },
        },
      ]),
      level: 3,
      props: {
        optionalFeatures: [
          optFeature('Quickened Spell', ['MM'], { fence: { consumes: { name: 'Sorcery Point', amount: 4 } } }),
          optFeature('Seeking Spell', ['MM'], {
            fence: { consumes: { name: 'Sorcery Point', amount: 2 } },
            prose: '# Seeking Spell\n*MM*\n\nReroll a missed spell attack.',
          }),
        ],
      },
    })
    expect(offered('Metamagic 1')).toEqual(['Quickened Spell (2 SP)', 'Seeking Spell (2 SP)'])
    pick('Metamagic 1', 'Seeking Spell')
    expect(answer('sorcerer:2:metamagic')).toEqual({
      type: 'metamagic',
      metamagic: [{ name: 'Seeking Spell', description: 'Reroll a missed spell attack.', cost: 2 }],
    })
  })

  it('OptionalFeaturesPicker: merges matching notes by featureType, enforces requires, and stores imported text', () => {
    const MANEUVERS: SubclassFence = {
      name: 'Battle Master',
      class_name: 'Fighter',
      class_source: 'XPHB',
      source: 'XPHB',
      data: {},
      features: [
        {
          name: 'Combat Superiority',
          level: 3,
          choices: {
            type: 'optional_features',
            name: 'Maneuvers',
            featureType: ['MV:B'],
            progression: { 3: 2 },
            options: [{ name: 'Parry', description: 'Class parry.' }],
          },
        },
      ],
    }
    const { answer } = mount({
      id: 'fighter',
      fence: fence('Fighter', []),
      level: 3,
      sub: { id: 'fighter-battle-master', fence: MANEUVERS },
      props: {
        optionalFeatures: [
          optFeature('Brace', ['MV:B'], { prose: '# Brace\n*MV:B*\n\nStrike when a foe enters reach.' }),
          optFeature('Greater Brace', ['MV:B'], {
            fence: { prerequisites: [{ features: ['Brace'] }] },
            prose: '# Greater Brace\n*MV:B*\n\nStrike twice.',
          }),
          optFeature('Rune of Stone', ['RN']),
        ],
      },
    })
    expect(offered('Maneuver 1')).toEqual(['Parry', 'Brace', 'Greater Brace (needs Brace) (refused)'])
    pick('Maneuver 1', 'Brace')
    expect(answer('fighter-battle-master:3:combat-superiority')).toEqual({
      type: 'optional_features',
      label: 'Maneuvers',
      picks: [{ name: 'Brace', description: 'Strike when a foe enters reach.' }],
    })
  })

  it('Fighting style picker: merges FS:<class> notes beside feats, lets feats win on same name, and prevents Champion duplicates', () => {
    const CHAMPION: SubclassFence = {
      name: 'Champion',
      class_name: 'Fighter',
      class_source: 'XPHB',
      source: 'XPHB',
      data: {},
      features: [{ name: 'Additional Fighting Style', level: 7 }],
    }
    const { answer } = mount({
      id: 'fighter',
      fence: FIGHTER,
      level: 7,
      sub: { id: 'fighter-champion', fence: CHAMPION },
      draft: d =>
        withFeatureChoice(d, 'fighter:1:fighting-style', {
          type: 'optional_features',
          label: 'Fighting Style',
          picks: [{ name: 'Tunnel Fighter', description: 'Enter a defensive stance.' }],
        }),
      props: {
        feats: [feat('archery', 'Archery', 'fighting_style')],
        optionalFeatures: [
          optFeature('Archery', ['FS:F'], { prose: '# Archery\n*FS:F*\n\nImported archery.' }),
          optFeature('Tunnel Fighter', ['FS:F'], { prose: '# Tunnel Fighter\n*FS:F*\n\nEnter a defensive stance.' }),
          optFeature('Mariner', ['FS:F'], { prose: '# Mariner\n*FS:F*\n\nGain a swimming and climbing speed.' }),
          optFeature('Blessed Warrior', ['FS:P']),
        ],
      },
    })
    const selects = screen.getAllByRole('combobox', { name: 'Fighting style' })
    expect(selects).toHaveLength(2)
    // Second Fighting Style (Champion level 7) refuses Tunnel Fighter already held in slot 1, and omits FS:P.
    const secondOptions = within(selects[1])
      .getAllByRole('option')
      .slice(1)
      .map(o => `${o.textContent}${(o as HTMLOptionElement).disabled ? ' (refused)' : ''}`)
    expect(secondOptions).toEqual(['Archery', 'Mariner', 'Tunnel Fighter (refused)'])

    fireEvent.change(selects[1], { target: { value: `${OPTIONAL_STYLE_ID_PREFIX}mariner` } })
    expect(answer('fighter-champion:7:additional-fighting-style')).toEqual({
      type: 'optional_features',
      label: 'Fighting Style',
      picks: [{ name: 'Mariner', description: 'Gain a swimming and climbing speed.' }],
    })
  })
})
