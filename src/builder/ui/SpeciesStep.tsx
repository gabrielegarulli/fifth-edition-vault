// The Character Builder's Species step: the shelves of species, the confirm
// dialog, and the picked species' card with every question it asks (size,
// lineage, version, spellcasting ability, and since MYDND-243 its skill, tool,
// language and weapon picks, since MYDND-244 the feat a Human or a Custom
// Lineage chooses, and since MYDND-259 a Lotol's two adaptations).

import { useState } from 'react'
import {
  ABILITY_FULL,
  SIZE_FULL,
  abilityOptions,
  abilityQuestion,
  cantripChoiceFor,
  fixedProficiencies,
  lineageOptions,
  PROFICIENCY_KINDS,
  proficiencyChoices,
  proficiencyPicks,
  proficiencyProblem,
  sizeOptions,
  speciesFeatGrant,
  speciesFeatText,
  traitChoiceOffered,
  traitChoicePicks,
  traitChoiceProblem,
  traitChoices,
  traitChoiceSlots,
  ownVersionTraits,
  versionCantripChoice,
  versionCantripProblem,
  versionOptions,
  versionProblem,
  versionQuestion,
} from '@vault/derive/speciesChoices.js'
import { toolName } from '@vault/derive/tools.js'

import {
  pickableSpecies,
  SKILL_NAME,
  speciesProficiencyOptions,
  withRaceChoice,
  withSpecies,
  withSpeciesProficiencyPicks,
  withSpeciesTraitChoice,
  type BuilderDraft,
  type FeatData,
  type FeatOffers,
  type StepContext,
} from '../../choices'
import { useCompendium } from '../../compendium/host'
import { isLegacyEdition, languagesByName, sourceLabel, type FeatRow, type SpeciesRow, type SpellRow } from '../../compendium'
import { stripPreamble } from '../../platform'
import { ReadFailed, useCatalogRows, useDetail } from '../../platform/host'
import {
  Banner,
  Message,
  NoteProblems,
  OptionSelect,
  SlotSelects,
  SpeciesFeatPicker,
  TraitsPreview,
  withCurrent,
  type SetDraft,
} from '../../choices/host'
import { ConfirmDialog, firstParagraph, firstSentence } from './ConfirmDialog'
import { Initial, ShelfList } from './ShelfList'

export function SpeciesStep({
  draft,
  setDraft,
  rows,
  race,
  problems,
  weaponNames = [],
  feat,
}: {
  draft: BuilderDraft
  setDraft: SetDraft
  rows: readonly SpeciesRow[]
  race: StepContext['race']
  /** The step's warnings, placed under the controls that answer them. */
  problems: readonly string[]
  /** Every weapon note, by name: what a species' weapon choice offers. */
  weaponNames?: readonly string[]
  /** What the species' feat pick needs (MYDND-244); absent, it is not asked. */
  feat?: SpeciesFeatSources
}) {
  const compendium = useCompendium()
  const [changing, setChanging] = useState(false)
  const [legacy, setLegacy] = useState(false)
  const [pending, setPending] = useState<{ row: SpeciesRow; from: HTMLElement } | null>(null)
  const { detail, error } = useDetail(compendium.species, pending?.row.id ?? null)
  const picked = rows.find(r => r.id === draft.race?.id) ?? null
  const listing = !draft.race || changing

  const traitNames = (detail?.fence?.traits ?? []).map(t => t.name).filter((n): n is string => Boolean(n))
  const creatureType = (detail?.fence?.traits ?? []).find(t => /creature type/i.test(t.name ?? ''))?.text

  return (
    <>
      {listing ? (
        <>
          <h2 className="bst-cb-h1">Choose a species</h2>
          <p className="bst-cb-lede">Grouped by where each species comes from. Picking one shows it before it is chosen.</p>
          {!draft.race ? <Banner kind="error">A species is needed before the character can be saved.</Banner> : null}
          {changing && draft.race ? (
            <p className="bst-cb-back">
              <button type="button" className="bst-plain bst-cb-link" onClick={() => setChanging(false)}>
                ‹ Keep {draft.race.name}
              </button>
            </p>
          ) : null}
          <ShelfList
            noun="species"
            rows={pickableSpecies(rows, draft.race?.id ?? null)}
            keep={[draft.race?.id]}
            onOpen={(row, from) => setPending({ row, from })}
            hideShelf={s => !legacy && s.kind === 'legacy'}
            tools={
              <button type="button" role="switch" aria-checked={legacy} className="bst-plain bst-cb-switch" onClick={() => setLegacy(l => !l)}>
                <span aria-hidden="true" className={legacy ? 'bst-cb-switch-track bst-cb-switch-track--on' : 'bst-cb-switch-track'}>
                  <span className="bst-cb-switch-dot" />
                </span>
                Show legacy content (5e)
              </button>
            }
          />
        </>
      ) : (
        <SpeciesCard
          draft={draft}
          setDraft={setDraft}
          row={picked}
          race={race}
          problems={problems}
          weaponNames={weaponNames}
          feat={feat}
          onChange={() => setChanging(true)}
        />
      )}

      {pending ? (
        <ConfirmDialog
          title="Choose species"
          name={pending.row.name}
          book={pending.row.source ? sourceLabel(pending.row.source) : 'No book named'}
          pitch={detail ? firstSentence(stripPreamble(detail.prose)) : null}
          facts={[
            ...(pending.row.size ? [{ label: 'Size', value: pending.row.size }] : []),
            ...(pending.row.speed != null ? [{ label: 'Speed', value: `${pending.row.speed} feet` }] : []),
            ...(creatureType ? [{ label: 'Creature type', value: firstParagraph(creatureType).replace(/\.$/, '') }] : []),
          ]}
          listTitle="Traits"
          confirmText="Choose species"
          onConfirm={() => {
            setDraft(d => withSpecies(d, pending.row))
            setChanging(false)
            setPending(null)
          }}
          onClose={() => setPending(null)}
          returnTo={pending.from}
        >
          {isLegacyEdition(pending.row.edition) ? <p className="bst-cb-note">{LEGACY_INCREASE_NOTE}</p> : null}
          {error ? (
            <ReadFailed error={error} canvas />
          ) : detail === null ? (
            <p className="bst-cb-note">Reading the note…</p>
          ) : traitNames.length > 0 ? (
            <div className="bst-cb-tags">
              {traitNames.map(n => (
                <span key={n} className="bst-cb-tag">
                  {n}
                </span>
              ))}
            </div>
          ) : (
            <p className="bst-cb-note">The note names no traits.</p>
          )}
        </ConfirmDialog>
      ) : null}
    </>
  )
}

function SpeciesCard({
  draft,
  setDraft,
  row,
  race,
  problems,
  weaponNames,
  feat,
  onChange,
}: {
  draft: BuilderDraft
  setDraft: SetDraft
  row: SpeciesRow | null
  race: StepContext['race']
  /** `stepProblems('species')`: each is shown under its own select. */
  problems: readonly string[]
  weaponNames: readonly string[]
  feat?: SpeciesFeatSources
  onChange: () => void
}) {
  const compendium = useCompendium()
  const { detail, loading } = useDetail(compendium.species, row?.id ?? null)
  // A homebrew language is offered to a species' language pick too (MYDND-332).
  const languageNotes = useCatalogRows(() => languagesByName(compendium.languages.list()), compendium.languages)
  // Versatile, Custom Lineage's Feat (MYDND-244).
  const grant = feat ? speciesFeatGrant(race, draft.race) : null
  const sizes = sizeOptions(race)
  const lineages = lineageOptions(race) as Array<{ name: string; benefit: string }>
  const abilities = abilityOptions(race)
  const abilityAsk = abilityQuestion(race)
  const benefit = lineages.find(l => l.name === draft.race?.subrace)?.benefit
  // Giant Ancestry, Draconic Ancestry (MYDND-242): the choices that are not a lineage.
  const versions = versionOptions(race)
  const question = versionQuestion(race)
  const versionAsk = versionProblem(race)
  const chosenVersion = versions.find(v => v.name === draft.race?.version) ?? null
  // A Red Ryujin's Innate Magic: a Sorcerer cantrip, asked of that lineage only
  // (MYDND-260). Its list is read off the spell notes, as a feat's cantrip is.
  const cantripAsk = versionCantripChoice(race, draft.race)
  const cantripRows = cantripAsk && feat ? feat.spellsFor(cantripAsk.spellList).filter(s => s.level === cantripAsk.level) : []
  const cantripProblem = versionCantripProblem(race, draft.race)
  // The High Elf's cantrip (MYDND-402): it knows Prestidigitation and may hold
  // another Wizard cantrip instead. Unanswered keeps it, so it is never "still
  // to choose".
  const swapAsk = cantripChoiceFor(race, draft.race?.subrace)
  const swapRows =
    swapAsk && feat
      ? feat.spellsFor(swapAsk.spellList).filter(s => s.level === swapAsk.level && s.name !== swapAsk.replaces)
      : []
  const swap = draft.race?.cantrip ?? null
  // Skills, tools, languages and weapons (MYDND-243): what is fixed is listed,
  // what is chosen is asked.
  const profChoices = proficiencyChoices(race, draft.race)
  // Two of N adaptations (MYDND-259): one select per slot, as a repeatable
  // option (Muscle Memory) may fill both.
  const pickN = traitChoices(race)
  const pickedTraits = pickN.flatMap(c => [...new Set(traitChoicePicks(draft.race, c))].flatMap(o => o.traits))
  const granted = PROFICIENCY_KINDS.flatMap(kind => fixedProficiencies(race, draft.race, kind).map(v => grantedLabel(kind, v)))
  const name = draft.race?.name ?? row?.name ?? 'Species'
  const asks =
    sizes.length > 1 || lineages.length > 0 || abilities.length > 0 || versions.length > 0 || pickN.length > 0 || profChoices.length > 0 || grant != null

  return (
    <section aria-label={name} className="bst-cb-card bst-cb-kvcard">
      <div className="bst-cb-card-h">
        <Initial name={name} large />
        <div className="bst-cb-card-names">
          <h2 className="bst-cb-card-title">{name}</h2>
          <p className="bst-cb-card-sub">
            {[row?.source ? sourceLabel(row.source) : null, row?.size, row?.speed != null ? `Speed ${row.speed} ft.` : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <span className="bst-spacer" />
        <button type="button" className="bst-plain bst-btn-secondary" onClick={onChange}>
          Change
        </button>
      </div>

      <NoteProblems kind="species" fence={detail?.fence ?? null} />

      <h3 className="bst-cb-sub">Traits</h3>
      <TraitsPreview catalog={compendium.species} row={row} />

      <h3 className="bst-cb-sub">Choices</h3>
      {asks ? (
        <div className="bst-cb-grid2">
          {sizes.length > 1 ? (
            <div>
              <OptionSelect
                label="Size"
                value={draft.race?.size ?? ''}
                placeholder="— Choose"
                options={sizes.map(s => ({ value: s, label: SIZE_FULL[s] ?? s }))}
                onChange={v => setDraft(d => withRaceChoice(d, { size: v || null }))}
              />
              {problems.includes('Choose a size') ? <Message kind="warning">Still to choose</Message> : null}
            </div>
          ) : null}
          {lineages.length > 0 ? (
            <div>
              <OptionSelect
                label="Lineage"
                value={draft.race?.subrace ?? ''}
                placeholder="— Choose"
                options={lineages.map(l => ({ value: l.name, label: l.name }))}
                onChange={v => setDraft(d => withRaceChoice(d, { subrace: v || null, cantrip: null }))}
              />
              {problems.includes('Choose a lineage') ? <Message kind="warning">Still to choose</Message> : null}
            </div>
          ) : null}
          {swapAsk && feat ? (
            <div>
              <OptionSelect
                label={`${swapAsk.spellList} cantrip`}
                value={swap?.id ?? ''}
                placeholder={swapAsk.replaces ? `Keep ${swapAsk.replaces}` : '— Choose'}
                options={withCurrent(swapRows, swap).map(s => ({ value: s.id, label: s.name }))}
                onChange={v => {
                  const s = swapRows.find(r => r.id === v)
                  setDraft(d =>
                    withRaceChoice(d, { cantrip: s ? { id: s.id, name: s.name, source: s.source, level: s.level } : null }),
                  )
                }}
              />
            </div>
          ) : null}
          {versions.length > 0 && question ? (
            <div>
              <OptionSelect
                label={question}
                value={chosenVersion?.name ?? ''}
                placeholder="— Choose"
                options={versions.map(v => ({ value: v.name, label: v.name }))}
                onChange={v => setDraft(d => withRaceChoice(d, { version: v || null, versionCantrip: null }))}
              />
              {versionAsk && problems.includes(versionAsk) ? <Message kind="warning">Still to choose</Message> : null}
            </div>
          ) : null}
          {cantripAsk && feat ? (
            <div>
              <OptionSelect
                label={`${cantripAsk.spellList} cantrip`}
                value={draft.race?.versionCantrip?.id ?? ''}
                placeholder={cantripRows.length === 0 ? `No spell note lists ${cantripAsk.spellList}` : '— Choose'}
                options={cantripRows.map(s => ({ value: s.id, label: s.name }))}
                onChange={v => {
                  const s = cantripRows.find(r => r.id === v)
                  setDraft(d =>
                    withRaceChoice(d, { versionCantrip: s ? { id: s.id, name: s.name, source: s.source, level: s.level } : null }),
                  )
                }}
              />
              {cantripProblem && problems.includes(cantripProblem) ? <Message kind="warning">Still to choose</Message> : null}
            </div>
          ) : null}
          {pickN.map(choice => {
            const slots = traitChoiceSlots(draft.race, choice)
            const noun = choice.question.replace(/s$/, '')
            const short = traitChoicePicks(draft.race, choice).length < choice.count
            return (
              <div key={choice.key}>
                {slots.map((current, i) => {
                  const offered = new Set(traitChoiceOffered(draft.race, choice, i).map(o => o.name))
                  return (
                    <OptionSelect
                      key={i}
                      label={choice.count === 1 ? noun : `${noun} ${i + 1}`}
                      value={current ?? ''}
                      placeholder="— Choose"
                      options={choice.options.map(o => ({ value: o.name, label: o.name, disabled: !offered.has(o.name) }))}
                      onChange={v => setDraft(d => withSpeciesTraitChoice(d, race, choice.key, i, v || null))}
                    />
                  )
                })}
                {short && problems.includes(traitChoiceProblem(choice)) ? <Message kind="warning">Still to choose</Message> : null}
              </div>
            )
          })}
          {abilities.length > 0 ? (
            <div>
              <OptionSelect
                label={abilityAsk.label}
                value={draft.race?.spellcastingAbility ?? ''}
                placeholder="— Choose"
                options={abilities.map(a => ({ value: a, label: ABILITY_FULL[a] ?? a }))}
                onChange={v => setDraft(d => withRaceChoice(d, { spellcastingAbility: v || null }))}
              />
              {problems.includes(abilityAsk.problem) ? <Message kind="warning">Still to choose</Message> : null}
            </div>
          ) : null}
          {profChoices.map(choice => {
            const kindLabel = KIND_LABEL[choice.kind]
            // A fixed one of the same kind is already had, so it is not offered again.
            const had = new Set(fixedProficiencies(race, draft.race, choice.kind))
            return (
              <div key={choice.key}>
                <SlotSelects
                  count={choice.count}
                  label={i => (choice.count === 1 ? kindLabel : `${kindLabel} ${i + 1}`)}
                  picks={proficiencyPicks(draft.race, choice)}
                  options={speciesProficiencyOptions(choice, { weaponNames, languageNotes })}
                  disabled={v => had.has(v)}
                  placeholder="— Choose"
                  onChange={picks => setDraft(d => withSpeciesProficiencyPicks(d, choice.key, picks))}
                />
                {problems.includes(proficiencyProblem(choice)) && proficiencyPicks(draft.race, choice).length < choice.count ? (
                  <Message kind="warning">Still to choose</Message>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        // The questions are in the note's fence: until it is read, none is not an answer.
        <p className="bst-cb-note">{loading ? 'Its choices show once the note is read.' : 'No choices to make.'}</p>
      )}
      {isLegacyEdition(row?.edition) ? <p className="bst-cb-note">{LEGACY_INCREASE_NOTE}</p> : null}
      {grant && feat ? (
        <>
          <h3 className="bst-cb-sub">{speciesFeatText(grant).label}</h3>
          <SpeciesFeatPicker grant={grant} draft={draft} setDraft={setDraft} problems={problems} {...feat} />
        </>
      ) : null}
      {granted.length > 0 ? <p className="bst-cb-note">Proficient with {granted.join(', ')}.</p> : null}
      {benefit ? <p className="bst-cb-note bst-cb-pre">{benefit}</p> : null}
      {pickedTraits.map(t => (
        <p key={t.key ?? t.name} className="bst-cb-note bst-cb-pre">
          <strong>{t.name}.</strong> {(t.text ?? '').replace(/\*\*/g, '')}
        </p>
      ))}
      {chosenVersion
        ? ownVersionTraits(race, draft.race).map(t => (
            <p key={t.key ?? t.name} className="bst-cb-note bst-cb-pre">
              <strong>{t.name}.</strong> {(t.text ?? '').replace(/\*\*/g, '')}
            </p>
          ))
        : null}
    </section>
  )
}

const LEGACY_INCREASE_NOTE =
  "Written for the 2014 rules. Under the 2024 rules a species grants no ability score increase: your background's increases take its place."

/** The feat rows, spells and scores the species' feat pick reads (MYDND-244). */
export interface SpeciesFeatSources {
  feats: readonly FeatRow[]
  featData: readonly FeatData[]
  featOffers: FeatOffers
  scores: Record<string, number>
  spellsFor: (list: string) => SpellRow[]
  spells: readonly SpellRow[]
}

const KIND_LABEL: Record<(typeof PROFICIENCY_KINDS)[number], string> = {
  skill: 'Skill',
  tool: 'Tool',
  language: 'Language',
  weapon: 'Weapon',
}

/** A fixed proficiency as the card names it: a skill or tool by its name, the rest as written. */
function grantedLabel(kind: (typeof PROFICIENCY_KINDS)[number], value: string): string {
  if (kind === 'skill') return SKILL_NAME[value] ?? value
  if (kind === 'tool') return toolName(value) ?? value
  return value
}
