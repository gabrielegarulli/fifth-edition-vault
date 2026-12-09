import {
  mergeOptionalFeatureOptions,
  optionalFeatureAnswer,
  optionalFeatureCount,
  optionalFeatureOffered,
  optionalFeaturePicks,
  requiredOptionalFeatures,
} from '../../model/choices'
import { SlotSelects } from '../fields'

import type { PickerProps } from './types'
import { NoteText } from './shared'

// Optional features: maneuvers, runes, arcane shots (MYDND-181).
// One file of the Features step (MYDND-197); index.ts says what the step is.

/**
 * A subclass's maneuvers, runes, arcane shots or disciplines (MYDND-181): one
 * slot per option the class level has the character know, the required ones
 * (Elemental Attunement) given, not asked. An option with a level prerequisite
 * waits for it; imported notes matching the choice's `featureType` merge in
 * behind the class note's own options (MYDND-331).
 */
export function OptionalFeaturesPicker({ item, answer, set, draft, optionalFeatures }: PickerProps) {
  const choices: Record<string, unknown> = item.feature.choices ?? {}
  const level = draft.classes[item.classIndex]?.level ?? 1
  const required = requiredOptionalFeatures(choices)
  const count = Math.max(0, optionalFeatureCount(choices, level) - required.length)
  const allOptions = mergeOptionalFeatureOptions(item, optionalFeatures, level)
  const options = allOptions.filter(o => !required.includes(o.name))
  const picks = optionalFeaturePicks(answer).filter(n => !required.includes(n))
  const label = typeof choices.name === 'string' ? choices.name : item.feature.name
  const one = label.replace(/s$/, '')
  return (
    <>
      {required.length > 0 ? <p className="bst-note">Known without choosing: {required.join(', ')}.</p> : null}
      <SlotSelects
        count={count}
        label={i => `${one} ${i + 1}`}
        picks={picks}
        options={options.map(o => {
          const meta = [o.minLevel ? `level ${o.minLevel}` : null, o.requires ? `needs ${o.requires}` : null]
            .filter(Boolean)
            .join(' · ')
          return { value: o.name, label: meta ? `${o.name} (${meta})` : o.name }
        })}
        disabled={(value, slot) => {
          const o = options.find(x => x.name === value)
          return o ? !optionalFeatureOffered(o, picks, required, slot) : false
        }}
        placeholder={options.length === 0 ? `No ${label.toLowerCase()} exported` : `— Choose ${one.toLowerCase()}`}
        onChange={next => set(optionalFeatureAnswer(item, next, allOptions))}
      />
      {picks.map(name => {
        const desc = options.find(o => o.name === name)?.description
        return desc ? <NoteText key={name} text={`**${name}.** ${desc}`} /> : null
      })}
    </>
  )
}
