import { blankChoices, originFeatSpec } from '@vault/derive/originFeatChoices.js'

import { nameKey } from '../../../platform'
import { withFeatureChoice } from '../../model/draft'
import {
  featureTitle,
  itemComplete,
  mergeFightingStyleOptions,
  OPTIONAL_STYLE_ID_PREFIX,
  optionalFeaturePicks,
  type LevelItem,
} from '../../model/choices'
import { OptionSelect, Section } from '../fields'
import { OriginFeatChoices } from '../OriginFeatChoices'
import { FeatPreview } from '../Previews'
import { LanguageGrantPicks } from '../LanguageGrantPicks'

import type { FeaturesStepProps } from './types'
import { NoteText } from './shared'
import { SkillPicker, ExpertisePicker } from './skills'
import { AsiPicker, BoonPicker } from './feats'
import { InvocationPicker } from './invocations'
import { MetamagicPicker } from './metamagic'
import { OptionalFeaturesPicker } from './optionalFeatures'
import { SpellChoicePicker, AdditionalSpellsPicker } from './spells'
import { FamiliarPicker } from './familiar'
import { MasteryPicker } from './masteries'

// The step: a section per question, and the picker each one gets.
// One file of the Features step (MYDND-197); index.ts says what the step is.

export function FeaturesStep(props: FeaturesStepProps) {
  const { items, draft } = props
  if (draft.classes.every(c => !c.id)) return <p className="bst-note">Choose a class first.</p>
  if (items.length === 0) {
    return <p className="bst-note">Nothing to choose at these levels — on to the background.</p>
  }
  return (
    <>
      {items.map(item => (
        <FeatureSection key={item.feature.id} item={item} {...props} />
      ))}
    </>
  )
}

function FeatureSection(props: FeaturesStepProps & { item: LevelItem }) {
  const { item, draft, featData, masteryCount, invocationCount } = props
  const complete = itemComplete(item, draft, {
    feats: featData,
    masteryCount,
    invocationCount: invocationCount(item.classIndex),
  })
  const many = draft.classes.filter(c => c.id).length > 1
  const title = (
    <>
      <span className="bst-note--faint">
        {many ? `${item.className} ` : ''}Level {item.level}.
      </span>{' '}
      {featureTitle(item, draft)}
      {item.isSubclass ? ' (subclass)' : ''}
      {complete ? null : <span className="bst-note bst-note--faint"> — to choose</span>}
    </>
  )
  return (
    <Section title={title} open={!complete}>
      <FeatureQuestion {...props} />
    </Section>
  )
}

/**
 * One feature's question: the picker its kind gets. The builder's Class step
 * draws it under the feature, inside the class's card (MYDND-216); the
 * level-up panel draws it through `FeaturesStep`.
 */
export function FeatureQuestion(props: FeaturesStepProps & { item: LevelItem }) {
  const { item, draft, setDraft } = props
  const id = item.feature.id
  const answer = draft.featureChoices[id]
  const set = (choice: unknown) => setDraft(d => withFeatureChoice(d, id, choice))
  const choices: Record<string, unknown> = item.feature.choices ?? {}

  switch (item.kind) {
    case 'skill':
      return <SkillPicker {...props} answer={answer} set={set} />
    case 'expertise':
      return <ExpertisePicker {...props} answer={answer} set={set} />
    case 'asi':
      return <AsiPicker {...props} answer={answer} set={set} />
    case 'boon':
      return <BoonPicker {...props} answer={answer} set={set} />
    case 'fighting_style': {
      const level = draft.classes[item.classIndex]?.level ?? 1
      const options = mergeFightingStyleOptions(item, props.feats, props.optionalFeatures, level)
      const style = answer as
        | { type?: string; featId?: string; featName?: string; choices?: unknown; picks?: Array<{ name?: string; description?: string }> }
        | undefined
      const savedOptionalName = style?.type === 'optional_features' ? (optionalFeaturePicks(style)[0] ?? '') : ''
      const savedOptionalMatch = savedOptionalName
        ? options.find(o => o.kind === 'optional' && nameKey(o.name) === nameKey(savedOptionalName))
        : undefined
      const current =
        style?.type === 'optional_features'
          ? (savedOptionalMatch?.id ?? (savedOptionalName ? `${OPTIONAL_STYLE_ID_PREFIX}${savedOptionalName}` : ''))
          : (style?.featId ?? '')
      const selectOptions =
        savedOptionalName && !savedOptionalMatch
          ? [
              ...options,
              {
                kind: 'optional' as const,
                id: `${OPTIONAL_STYLE_ID_PREFIX}${savedOptionalName}`,
                name: savedOptionalName,
                description: style?.picks?.[0]?.description,
              },
            ]
          : options
      // A Champion's second style can't be the first one again (MYDND-171).
      const takenFeatIds = new Set<string>()
      const takenNames = new Set<string>()
      for (const [key, a] of Object.entries(draft.featureChoices)) {
        if (key === id || !a || typeof a !== 'object') continue
        const other = a as { type?: string; featId?: string; featName?: string; picks?: Array<{ name?: string }> }
        if (other.featId) takenFeatIds.add(other.featId)
        if (other.featName) takenNames.add(nameKey(other.featName))
        if (other.type === 'optional_features') {
          for (const n of optionalFeaturePicks(other)) takenNames.add(nameKey(n))
        }
      }
      const selected = selectOptions.find(o => o.id === current)
      return (
        <>
          <OptionSelect
            label="Fighting style"
            value={current}
            placeholder={selectOptions.length === 0 ? 'No fighting style feats exported' : '— Choose one'}
            options={selectOptions.map(o => ({
              value: o.id,
              label: o.name,
              disabled: o.id !== current && ((o.kind === 'feat' && takenFeatIds.has(o.id)) || takenNames.has(nameKey(o.name))),
            }))}
            onChange={v => {
              const o = selectOptions.find(x => x.id === v)
              if (!o) {
                set(null)
              } else if (o.kind === 'feat') {
                // Blessed and Druidic Warrior ask two cantrips (MYDND-182).
                set({
                  type: 'feat',
                  featId: o.feat.id,
                  featName: o.feat.name,
                  featSource: o.feat.source ?? null,
                  choices: blankChoices(originFeatSpec(o.feat.name)),
                })
              } else {
                set({
                  type: 'optional_features',
                  label: 'Fighting Style',
                  picks: [{ name: o.name, ...(o.description !== undefined ? { description: o.description } : {}) }],
                })
              }
            }}
          />
          {selected?.kind === 'feat' ? (
            <>
              <FeatPreview feat={selected.feat} />
              <OriginFeatChoices
                feat={{ id: selected.id, name: String(style?.featName ?? selected.name), source: null, choices: style?.choices ?? null }}
                spellsFor={props.spellsFor}
                onChange={choices => set({ ...style, choices })}
              />
            </>
          ) : selected?.kind === 'optional' && selected.description ? (
            <NoteText text={selected.description} />
          ) : null}
        </>
      )
    }
    case 'feature_option': {
      const current = (answer as { optionId?: string } | undefined)?.optionId ?? ''
      const picked = item.options.find(o => o.id === current)
      return (
        <>
          <OptionSelect
            label={`Choose ${item.feature.name}`}
            value={current}
            placeholder="— Choose one"
            options={item.options.map(o => ({ value: o.id, label: o.name }))}
            onChange={v => {
              const o = item.options.find(x => x.id === v)
              set(
                o
                  ? {
                      type: 'feature_option',
                      label: item.feature.name,
                      optionId: o.id,
                      optionName: o.name,
                      optionDescription: o.description ?? null,
                    }
                  : null,
              )
            }}
          />
          {picked?.description ? <NoteText text={picked.description} /> : null}
        </>
      )
    }
    case 'invocations':
      return <InvocationPicker {...props} answer={answer} set={set} />
    case 'metamagic':
      return <MetamagicPicker {...props} answer={answer} set={set} />
    case 'optional_features':
      return <OptionalFeaturesPicker {...props} answer={answer} set={set} />
    case 'spell_choice':
      return <SpellChoicePicker {...props} answer={answer} set={set} levels={(choices.spellLevels as number[]) ?? []} />
    case 'familiar':
      return <FamiliarPicker {...props} answer={answer} />
    case 'mastery':
      return <MasteryPicker {...props} />
    case 'additional_spells':
      return <AdditionalSpellsPicker {...props} answer={answer} set={set} />
    case 'languages':
      return item.language ? (
        <LanguageGrantPicks
          grant={item.language}
          draft={draft}
          setDraft={props.setDraft}
          notes={props.languageNotes ?? []}
          held={props.languagesHeld?.(item.language.key) ?? {}}
        />
      ) : null
  }
}
