// Shared Class step helpers and pick controls: `ordinal`, `visibleFeatures`,
// `FeatureSection`, `ToolPicks`, and `SkillPicks`.

import { useState, type ReactNode } from 'react'

import {
  SKILL_NAME,
  classSkillChoices,
  classToolChoiceLabel,
  classToolChoicesOf,
  classToolOptions,
  classToolSlotsOf,
  doubledClassSkills,
  doubledClassTools,
  doubledSkillText,
  doubledToolText,
  multiclassSkillChoices,
  multiclassSkillKey,
  withClassToolPick,
  withFeatureChoice,
  type BuilderDraft,
  type FeatureRow,
} from '../../choices'
import type { ClassFence } from '../../compendium'
import { Message, OptionSelect, SlotSelects, WarningIcon, type SetDraft } from '../../choices/host'
import { Chevron } from './ShelfList'

/** The background as a class tool pick sees it: its name and the tools it fixes. */
export type ToolHolder = { name?: string | null; tools?: readonly string[] }

/** "1st", "2nd", "11th". */
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** A class's own features up to `level`, once each, without the options of another feature. */
export function visibleFeatures(rows: readonly FeatureRow[], level: number): FeatureRow[] {
  const seen = new Set<string>()
  return rows.filter(f => {
    if (f.level > level || f.data?.optionOf) return false
    const key = `${f.level}:${f.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export interface ClassSection {
  id: string
  name: string
  level: number
  /** An open question: the warning icon, an amber border, open by default. */
  needs: boolean
  /** Whether it asks anything at all, answered or not. */
  asks: boolean
  sub?: string
  body: ReactNode
}

/** One feature: a heading button that opens it, the text and the question inside. */
export function FeatureSection({ section }: { section: ClassSection }) {
  const [open, setOpen] = useState<boolean | null>(null)
  // Open while it has needed an answer, until the player closes it: a section
  // that shut on the last pick would hide the answer just given. Sticky rather
  // than set once, because a class's fence (and so its questions) lands a
  // render after the card.
  const [asked, setAsked] = useState(section.needs)
  if (section.needs && !asked) setAsked(true)
  const isOpen = open ?? asked
  const sub =
    section.sub ??
    (section.needs ? `To choose · ${ordinal(section.level)} level` : section.asks ? `Answered · ${ordinal(section.level)} level` : `${ordinal(section.level)} level`)
  return (
    <div className={section.needs ? 'bst-cb-acc bst-cb-acc--need' : 'bst-cb-acc'}>
      <h4 className="bst-cb-acc-hh">
        <button type="button" aria-expanded={isOpen} className="bst-plain bst-cb-acc-h" onClick={() => setOpen(!isOpen)}>
          {section.needs ? <WarningIcon /> : null}
          <span className="bst-cb-acc-names">
            <span className="bst-cb-acc-name">
              {section.name}
              {section.needs ? <span className="bst-cb-sr">, warning: still to choose</span> : null}
            </span>
            <span className="bst-cb-acc-sub">
              <span className="bst-cb-sr">, </span>
              {sub}
            </span>
          </span>
          <Chevron open={isOpen} />
        </button>
      </h4>
      {isOpen ? <div className="bst-cb-acc-b">{section.body}</div> : null}
    </div>
  )
}

/**
 * A class's tool choices (MYDND-280): one select per pick, each over the kinds
 * its line allows, grouped when there are two. A tool held from elsewhere is
 * offered as taken, as a skill is.
 */
export function ToolPicks({
  draft,
  setDraft,
  index,
  fence,
  held,
}: {
  draft: BuilderDraft
  setDraft: SetDraft
  index: number
  fence: ClassFence | null
  held: Readonly<Record<string, string>>
}) {
  const choices = classToolChoicesOf(fence, index)
  const slots = classToolSlotsOf(draft, fence, index)
  const picks = slots.map(s => s.pick)
  const total = slots.length
  return (
    <fieldset className="bst-cb-picks">
      <legend>
        {index === 0 ? 'Tool proficiencies' : 'Multiclass tools'} · choose {total}
      </legend>
      {slots.map((slot, i) => {
        const choice = choices[slot.choice]
        if (!choice) return null
        const name = classToolChoiceLabel(choice)
        const label = choice.count > 1 ? `${name} ${slots.slice(0, i + 1).filter(s => s.choice === slot.choice).length}` : name
        return (
          <OptionSelect
            key={i}
            label={label}
            value={slot.pick}
            placeholder="— Choose a tool"
            options={classToolOptions(choice, held, slot.pick).map(o => ({
              ...o,
              disabled: o.value !== slot.pick && (o.disabled || picks.some((p, j) => j !== i && p === o.value)),
            }))}
            onChange={v => setDraft(d => withClassToolPick(d, fence, index, i, v))}
          />
        )
      })}
      {doubledClassTools(held, picks.filter(Boolean)).map(d => (
        <Message key={d.slug} kind="warning">
          {doubledToolText(d)}
        </Message>
      ))}
    </fieldset>
  )
}

export function asList(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]) : []
}

export function SkillPicks({
  draft,
  setDraft,
  index,
  fence,
  held,
}: {
  draft: BuilderDraft
  setDraft: SetDraft
  index: number
  fence: ClassFence | null
  /** Skills the character has from elsewhere, and from where (MYDND-275). */
  held: Readonly<Record<string, string>>
}) {
  const primary = index === 0
  const choices = primary ? classSkillChoices(fence) : multiclassSkillChoices(fence)
  if (!choices) return null
  const key = multiclassSkillKey(draft.classes[index]?.id ?? '')
  const picks = primary ? draft.skillProficiencies : asList(draft.featureChoices[key])
  return (
    <fieldset className="bst-cb-picks">
      <legend>
        {primary ? 'Skill proficiencies' : 'Multiclass skill'} · choose {choices.count}
      </legend>
      <SlotSelects
        count={choices.count}
        label={i => `Skill ${i + 1}`}
        picks={picks}
        // A skill held from elsewhere is offered as taken (the 2024 Proficiency
        // Overlap rule lets the player pick another instead), but one already
        // picked stays selectable, so the select shows it and its warning.
        options={choices.options.map(s => ({
          value: s,
          label: held[s] ? `${SKILL_NAME[s] ?? s} (${held[s]})` : (SKILL_NAME[s] ?? s),
          disabled: Boolean(held[s]) && !picks.includes(s),
        }))}
        placeholder="— Choose a skill"
        onChange={next => setDraft(d => (primary ? { ...d, skillProficiencies: next } : withFeatureChoice(d, key, next)))}
      />
      {doubledClassSkills(picks, held).map(d => (
        <Message key={d.slug} kind="warning">
          {doubledSkillText(d)}
        </Message>
      ))}
    </fieldset>
  )
}
