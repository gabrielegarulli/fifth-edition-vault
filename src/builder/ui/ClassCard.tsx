// One picked class card inside the Character Builder's Class step: level
// selector, core traits, subclass picker, and per-level feature accordions.

import { ABILITY_FULL } from '@vault/derive/speciesChoices.js'

import {
  classSkillChoices,
  classToolSlotsOf,
  doubledClassSkills,
  doubledClassTools,
  featureRows,
  featureTitle,
  itemComplete,
  multiclassSkillChoices,
  multiclassSkillKey,
  multiclassProblems,
  subclassLevel,
  toolsHeldBesides,
  totalLevelOf,
  withClass,
  withFlexibleAbility,
  withLevel,
  withSubclass,
  withoutClass,
  type BuilderDraft,
  type ClassContext,
  type FeatData,
  type LevelItem,
} from '../../choices'
import { booksInPlay, sourceLabel, subclassesOf, type ClassFence, type ClassRow, type SubclassRow } from '../../compendium'
import { Markdown } from '../../platform/host'
import {
  FeatureQuestion,
  Message,
  OptionSelect,
  type FeaturesStepProps,
  type SetDraft,
} from '../../choices/host'
import { Initial } from './ShelfList'
import {
  FeatureSection,
  SkillPicks,
  ToolPicks,
  asList,
  visibleFeatures,
  type ClassSection,
  type ToolHolder,
} from './ClassPicks'
import { useSourcesOff } from '../../campaign/host'

export function ClassCard({
  index,
  draft,
  setDraft,
  row,
  rows,
  subclasses,
  fence,
  fences,
  background,
  context,
  feats,
  features,
  removable,
}: {
  index: number
  draft: BuilderDraft
  setDraft: SetDraft
  row: ClassRow | null
  rows: readonly ClassRow[]
  subclasses: readonly SubclassRow[]
  fence: ClassFence | null
  fences: ReadonlyArray<ClassFence | null>
  background: ToolHolder | null
  context: ClassContext | null
  feats: readonly FeatData[]
  features: FeaturesStepProps
  removable: boolean
}) {
  const cls = draft.classes[index]
  const name = cls?.name ?? row?.name ?? 'Class'
  const level = cls?.level ?? 1
  const total = totalLevelOf(draft)
  const unlocks = subclassLevel(fence)
  // Not the books the campaign turned off (MYDND-223), except the subclass
  // already picked, which a character built before the change keeps.
  const sourcesOff = useSourcesOff()
  const subs = row ? booksInPlay(subclassesOf(subclasses, row, rows), sourcesOff, [cls?.subclass?.id]) : []
  const flexible = fence?.spellcasting_ability === 'flexible'
  const fixedAbility =
    !flexible && typeof fence?.spellcasting_ability === 'string' ? fence.spellcasting_ability.toLowerCase().slice(0, 3) : null
  const items = features.items.filter(i => i.classIndex === index)

  const classRows = row ? featureRows(row.id, fence?.features) : []
  const subRows = cls?.subclass && context?.subclassFence ? featureRows(cls.subclass.id, context.subclassFence.features) : []
  const shown = [...visibleFeatures(classRows, level), ...visibleFeatures(subRows, level)]
  const higher = new Set(classRows.filter(f => f.level > level && !f.data?.optionOf).map(f => `${f.level}:${f.name}`)).size

  const complete = (item: LevelItem) =>
    itemComplete(item, draft, {
      feats: features.featData,
      masteryCount: features.masteryCount,
      invocationCount: features.invocationCount(item.classIndex),
    })

  const skillChoices = index === 0 ? classSkillChoices(fence) : multiclassSkillChoices(fence)
  const skillPicks = index === 0 ? draft.skillProficiencies : asList(draft.featureChoices[multiclassSkillKey(cls?.id ?? '')])
  // Skills held from elsewhere (MYDND-275): for the first class, everything but
  // its own picks; for a multiclass pick, everything but this pick itself.
  const own = new Set(skillPicks)
  const held =
    index === 0
      ? (features.skillsHeld ?? {})
      : Object.fromEntries(Object.entries(features.skillSources).filter(([slug]) => !own.has(slug)))
  const doubled = skillChoices ? doubledClassSkills(skillPicks, held) : []
  const skillsOpen =
    (Boolean(skillChoices) && skillPicks.filter(Boolean).length < (skillChoices?.count ?? 0)) || doubled.length > 0
  const abilityOpen = flexible && !cls?.spellcastingAbility
  // The class's tool choices (MYDND-280).
  const toolSlots = classToolSlotsOf(draft, fence, index)
  const toolsHeld = toolsHeldBesides(draft, fences, index, background)
  const toolPicks = toolSlots.map(s => s.pick).filter(Boolean)
  const toolsDoubled = doubledClassTools(toolsHeld, toolPicks)
  const toolsOpen = toolPicks.length < toolSlots.length || toolsDoubled.length > 0

  const sections: ClassSection[] = [
    {
      id: `core:${cls?.id}`,
      name: `Core ${name} traits`,
      level: 1,
      needs: skillsOpen || abilityOpen || toolsOpen,
      asks: Boolean(skillChoices) || flexible || toolSlots.length > 0,
      sub: skillsOpen
        ? doubled.length > 0
          ? `Change ${doubled.length === 1 ? 'a doubled skill' : `${doubled.length} doubled skills`} · 1st level`
          : `Choose ${(skillChoices?.count ?? 0) - skillPicks.filter(Boolean).length} more · 1st level`
        : undefined,
      body: (
        <>
          <p className="bst-cb-note">
            {[
              fence?.hit_die ? `Hit Point Die d${fence.hit_die}` : row?.hitDie ? `Hit Point Die ${row.hitDie}` : null,
              index === 0 && row?.savingThrows.length ? `${row.savingThrows.join(' and ')} saves` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {skillChoices ? <SkillPicks draft={draft} setDraft={setDraft} index={index} fence={fence} held={held} /> : null}
          {toolSlots.length > 0 ? (
            <ToolPicks draft={draft} setDraft={setDraft} index={index} fence={fence} held={toolsHeld} />
          ) : null}
          {flexible ? (
            <OptionSelect
              label="Spellcasting ability"
              value={cls?.spellcastingAbility ?? ''}
              options={['int', 'wis', 'cha'].map(a => ({ value: a, label: ABILITY_FULL[a] }))}
              onChange={v => setDraft(d => withFlexibleAbility(d, v, index))}
            />
          ) : fixedAbility ? (
            <p className="bst-cb-note">Casts with {ABILITY_FULL[fixedAbility] ?? fixedAbility}, fixed by the class.</p>
          ) : null}
        </>
      ),
    },
    ...(level >= unlocks && subs.length > 0
      ? [
          {
            id: `subclass:${cls?.id}`,
            name: fence?.data?.subclassTitle ? String(fence.data.subclassTitle) : `${name} subclass`,
            level: unlocks,
            needs: !cls?.subclass,
            asks: true,
            body: (
              <OptionSelect
                label="Subclass"
                value={cls?.subclass?.id ?? ''}
                placeholder="— Choose one"
                options={subs.map(s => ({ value: s.id, label: s.source ? `${s.name} (${sourceLabel(s.source)})` : s.name }))}
                onChange={v => {
                  const sub = subs.find(s => s.id === v) ?? null
                  setDraft(d => withSubclass(d, sub, index))
                }}
              />
            ),
          },
        ]
      : []),
    ...shown.map((f): ClassSection => {
      const item = items.find(i => i.feature.id === f.id) ?? null
      return {
        id: f.id,
        name: item ? featureTitle(item, draft) : f.name,
        level: f.level,
        needs: item !== null && !complete(item),
        asks: item !== null,
        body: (
          <>
            {f.description ? <Markdown markdown={f.description} sourcePath={row?.path ?? ''} className="bst-cb-acc-text" /> : null}
            {item ? <FeatureQuestion {...features} item={item} /> : null}
          </>
        ),
      }
    }),
    // Questions with no feature row of their own, e.g. a subclass's extra spells.
    ...items
      .filter(i => !shown.some(f => f.id === i.feature.id))
      .map(
        (item): ClassSection => ({
          id: item.feature.id,
          name: featureTitle(item, draft),
          level: item.level,
          needs: !complete(item),
          asks: true,
          body: <FeatureQuestion {...features} item={item} />,
        }),
      ),
  ].sort((a, b) => a.level - b.level)

  const maxLevel = 20 - (total - level)

  return (
    <section aria-label={name} className="bst-cb-card bst-cb-classcard">
      <div className="bst-cb-card-h">
        <Initial name={name} />
        <div className="bst-cb-card-names">
          <h2 className="bst-cb-card-title">{name}</h2>
          <p className="bst-cb-card-sub">{row?.source ? sourceLabel(row.source) : ' '}</p>
        </div>
        <span className="bst-spacer" />
        <label className="bst-cb-lvl">
          Level
          <select
            className="bst-select bst-select--compact"
            aria-label={`${name} level`}
            value={level}
            onChange={e => {
              const next = parseInt(e.target.value, 10)
              if (Number.isFinite(next)) setDraft(d => withLevel(d, next, fence, index))
            }}
          >
            {Array.from({ length: Math.max(level, maxLevel) }, (_, i) => i + 1).map(n => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {removable ? (
          <button
            type="button"
            aria-label={`Remove ${name}`}
            className="bst-plain bst-cb-iconbtn"
            onClick={() => setDraft(d => (index === 0 ? withClass(d, null, 0) : withoutClass(d, index)))}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        ) : null}
      </div>
      {multiclassProblems(draft, feats)
        .filter(p => p.className === draft.classes[index]?.name)
        .map(p => (
          <Message key={p.className} kind="warning">
            {p.text}.
          </Message>
        ))}

      <h3 className="bst-cb-sub">Class features</h3>
      {sections.map(s => (
        <FeatureSection key={s.id} section={s} />
      ))}
      {higher > 0 ? (
        <p className="bst-cb-higher">
          Available at higher levels ({higher}) <span className="bst-cb-note">· raise the level to see them</span>
        </p>
      ) : null}
    </section>
  )
}
