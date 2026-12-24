import { featAbilityChoice } from '@vault/derive/featAbilities.js'
import { isFightingStyleFeat } from '@vault/derive/fightingStyles.js'
import { blankChoices, originFeatSpec } from '@vault/derive/originFeatChoices.js'

import type { FeatRow } from '../../../compendium'
import { EPIC_BOON_LEVEL, isAsiFeat, spellListsTaken, type FeatData, featContext } from '../../model/choices'
import { ABILITY_KEYS } from '../../model/draft'
import { featOption, UnmetPrerequisite } from '../featOptions'
import { OptionSelect, withCurrent } from '../fields'
import { OriginFeatChoices } from '../OriginFeatChoices'
import { FeatPreview } from '../Previews'

import type { PickerProps } from './types'
import { ABILITY, Prose } from './shared'

// An Ability Score Improvement or a feat in its place, and Epic Boons.
// One file of the Features step (MYDND-197); index.ts says what the step is.

/** A feat's own ability increase, when it asks which — `AbilityBonusPicker`. */
export function AbilityBonus({
  feat,
  value,
  scores,
  onChange,
}: {
  feat: FeatData | undefined
  value: string | null
  scores: Record<string, number>
  onChange: (ability: string | null) => void
}) {
  const choice = feat ? featAbilityChoice(feat) : null
  if (!choice) return null
  if (choice.options.length === 1) {
    return <Prose text={`+${choice.amount} to ${ABILITY[choice.options[0]] ?? choice.options[0]}`} />
  }
  const atCap = (a: string) => choice.max != null && (scores[a] ?? 0) - (value === a ? choice.amount : 0) >= choice.max
  return (
    <OptionSelect
      label={`Ability to raise by ${choice.amount}`}
      value={value && choice.options.includes(value) ? value : ''}
      options={choice.options.map(a => ({
        value: a,
        label: `${ABILITY[a] ?? a}${atCap(a) ? ` (at ${choice.max})` : ''}`,
        disabled: atCap(a),
      }))}
      onChange={v => onChange(v || null)}
    />
  )
}

/** The answer before a feat is picked, at an Ability Score Improvement. */
const NO_FEAT = { type: 'feat', featId: null, featName: null, featSource: null }

/**
 * An Ability Score Improvement, or the Epic Boon feature at 19: two +1s, or a
 * feat. **One picker, since MYDND-402**: the 2024 Epic Boon feature gives "an
 * Epic Boon feat or another feat of your choice for which you qualify", and the
 * Ability Score Improvement is such a feat. And a character of level 19 may take
 * a boon at any improvement, so the two differ only in what they list first.
 *
 * A boon taken at the boon feature is stored as `boon`, as it always was. Any
 * other pick, there or here, is a `feat`: the bake and the spell lists read a
 * feat's own choices off that type alone.
 */
function ImprovementPicker({
  item, answer, set, feats, featData, scores, spellsFor, spells, draft, featOffers, boon,
}: PickerProps & { boon: boolean }) {
  const choice = (answer ?? null) as { type?: string; [k: string]: unknown } | null
  const mode = choice?.type === 'score' || (!boon && choice?.type !== 'feat') ? 'score' : 'feat'
  const offer = featOffers(item.feature.id)
  // A Fighting Style asks for the feature of that name, and a boon for level 19:
  // neither is offered without it. Nor is the ASI's own note, which would spend
  // the slot on nothing; a saved character holding one of these keeps it,
  // through `withCurrent` below.
  const groups = boon ? ['Epic Boons', 'Feats', 'Fighting Style feats'] : ['Feats', 'Fighting Style feats', 'Epic Boons']
  const groupOf = (f: FeatRow) =>
    f.kind === 'epic_boon' ? 'Epic Boons' : isFightingStyleFeat(f) ? 'Fighting Style feats' : 'Feats'
  const pool = feats
    .filter(f => !isAsiFeat(f) && offer.stylable(f) && (f.kind !== 'epic_boon' || boon || offer.level >= EPIC_BOON_LEVEL))
    .sort((a, b) => groups.indexOf(groupOf(a)) - groups.indexOf(groupOf(b)))
  const grouped = new Set(pool.map(groupOf)).size > 1
  const atCap = (slot: 'first' | 'second', k: string) => (scores[k] ?? 0) - (choice?.[slot] === k ? 1 : 0) >= 20
  const featId = (choice?.featId as string | undefined) ?? ''
  const picked = feats.find(f => f.id === featId)
  return (
    <>
      <div role="group" aria-label="Improvement" className="bst-wrap-row">
        {(boon ? (['feat', 'score'] as const) : (['score', 'feat'] as const)).map(m => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className="bst-plain bst-pill bst-pill--lg"
            onClick={() => m !== mode && set(m === 'score' ? { type: 'score', first: null, second: null } : boon ? null : NO_FEAT)}
          >
            {m === 'score' ? 'Ability scores' : boon ? 'Epic Boon or feat' : 'Feat'}
          </button>
        ))}
      </div>
      {mode === 'score' ? (
        (['first', 'second'] as const).map(slot => (
          <OptionSelect
            key={slot}
            label={slot === 'first' ? 'First +1' : 'Second +1'}
            value={(choice?.[slot] as string | undefined) ?? ''}
            options={ABILITY_KEYS.map(k => ({
              value: k,
              label: `${ABILITY[k]}${atCap(slot, k) ? ' (at 20)' : ''}`,
              disabled: atCap(slot, k),
            }))}
            onChange={v => set({ ...choice, type: 'score', [slot]: v || null })}
          />
        ))
      ) : (
        <>
          <OptionSelect
            label={boon ? 'Epic Boon or feat' : 'Feat'}
            value={featId}
            placeholder={pool.length === 0 ? 'No feats exported' : boon ? '— Choose a boon or a feat' : '— Choose a feat'}
            options={withCurrent(pool, featId ? { id: featId, name: String(choice?.featName ?? featId) } : null).map(f => {
              const row = pool.find(x => x.id === f.id)
              return featOption(f, offer, featId, grouped && row ? groupOf(row) : undefined)
            })}
            onChange={v => {
              const f = pool.find(x => x.id === v)
              if (!f) {
                set(boon ? null : NO_FEAT)
                return
              }
              const pick = { featId: f.id, featName: f.name, featSource: f.source }
              set(
                boon && f.kind === 'epic_boon'
                  ? { type: 'boon', ...pick }
                  : { type: 'feat', ...pick, choices: blankChoices(originFeatSpec(f.name), featContext(draft, item)) },
              )
            }}
          />
          <UnmetPrerequisite feat={picked} offer={offer} />
          <AbilityBonus
            feat={featData.find(f => f.id === featId)}
            value={(choice?.abilityBonus as string | undefined) ?? null}
            scores={scores}
            onChange={ability => set({ ...choice, abilityBonus: ability })}
          />
          <FeatPreview feat={picked} />
          {featId && choice?.type === 'feat' ? (
            <OriginFeatChoices
              feat={{ id: featId, name: String(choice?.featName ?? ''), source: null, choices: choice?.choices ?? null }}
              spellsFor={spellsFor}
              spells={spells}
              context={featContext(draft, item)}
              takenLists={spellListsTaken(draft, item.feature.id)}
              training={offer.training}
              mastered={draft.masteredWeapons}
              onChange={choices => set({ ...choice, choices })}
            />
          ) : null}
        </>
      )}
    </>
  )
}

/** Ability Score Improvement: two +1s, or a feat. */
export function AsiPicker(props: PickerProps) {
  return <ImprovementPicker {...props} boon={false} />
}

/** Epic Boon at 19: a boon first, or any other feat, or two +1s. */
export function BoonPicker(props: PickerProps) {
  return <ImprovementPicker {...props} boon />
}
