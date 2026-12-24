// The Features tab: every class, subclass, species and feat feature the
// character has, with its text, the picks made under it and what each does.

import { useMemo } from 'react'
import { totalLevelOf } from '@vault/derive/levelUp.js'
import { speciesTraitsAt } from '@vault/derive/speciesChoices.js'

import { useCompendium } from '../../compendium/host'
import type { FenceFeature, LineageFence, SubclassRow } from '../../compendium'
import { byFeatName } from '../../compendium'
import type { Sheet, VaultCharacterJson } from '../../characterModel'
import { useDetails, useCatalogRows, Markdown, ReadFailed } from '../../platform/host'
import { additionalSpellsKey, featureSources, picksAt, featureId, followedChoices } from '../../characterModel'
import {
  additionalSpellsPlacement,
  choiceDetails,
  choicePicks,
  featureRows,
  type PickDetail,
} from '../../choices'
import { benefitStatusLabel, featLines, type BenefitLine } from '../model/featLines'
import { Block } from './CharacterSheet'
import { FeatEditor } from './FeatEditor'

/**
 * The Features tab's list (MYDND-50): every class, subclass, species and feat
 * feature the character has, with its text — the web sheet's `FeaturesTab`.
 *
 * Before this the pane said one line under the inventory: "Feat effects — N of
 * M are acted on". The text was in the vault all along, in the notes the plugin
 * already reads for the builder and the catalogs; `characterModel/model/sheet/features.ts` says
 * which notes, and this reads them.
 *
 * Each feature is a native `<details>`: closed by default, because a level-13
 * Bard has forty of them and the list is for finding one, not for reading all.
 */

const ROW =
  'border-b border-background-modifier-border px-2.5 py-1.5 last:border-b-0 [&_summary]:cursor-pointer [&_summary]:text-normal'

function FeatureRow({
  title,
  meta,
  picks = [],
  details = [],
  benefits = [],
  markdown,
  sourcePath,
}: {
  title: string
  meta?: string
  /**
   * What the player picked here (MYDND-53). On the summary line, so it reads
   * with the row closed: the note's text only says "choose".
   */
  picks?: readonly string[]
  /**
   * What each pick does (MYDND-279): the chosen option's or maneuver's own
   * text, above the feature's, which only says "choose".
   */
  details?: readonly PickDetail[]
  /**
   * A feat's benefits and what each does on this sheet (MYDND-274): computed,
   * switched on in Combat, or ruled at the table. Above the prose, which is
   * the book's and cannot say which of its sentences the sheet acts on.
   */
  benefits?: readonly BenefitLine[]
  markdown: string
  sourcePath: string
}) {
  return (
    <details className={ROW}>
      <summary>
        <span className="font-medium">{title}</span>
        {meta ? <span className="text-smallest text-faint"> · {meta}</span> : null}
        {picks.length > 0 ? (
          <span className="text-smaller text-accent" title="Chosen for this character">
            {' '}
            — {picks.join(', ')}
          </span>
        ) : null}
      </summary>
      <div className="pt-1.5 text-muted">
        {benefits.length > 0 ? (
          <ul className="m-0 mb-1.5 flex list-none flex-col gap-0.5 p-0 text-smaller" aria-label="On this sheet">
            {benefits.map(b => (
              <li key={b.key}>
                <span className="text-normal">{b.name}</span>
                <span className={b.status === 'reminder' ? 'text-faint' : 'text-accent'}> · {benefitStatusLabel(b.status)}</span>
                {b.lines.length > 0 ? <span> — {b.lines.join('; ')}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {details.length > 0 ? (
          <ul className="m-0 mb-1.5 flex list-none flex-col gap-1 p-0" aria-label="Chosen">
            {details.map((d, i) => (
              <li key={`${d.name}-${i}`}>
                <span className="font-medium text-normal">{d.name}</span>
                <Markdown markdown={d.description} sourcePath={sourcePath} />
              </li>
            ))}
          </ul>
        ) : null}
        {markdown.trim() ? (
          <Markdown markdown={markdown} sourcePath={sourcePath} />
        ) : details.length === 0 && picks.length === 0 ? (
          <span className="text-faint">No text in the note.</span>
        ) : null}
      </div>
    </details>
  )
}

/** Every answer one class or subclass note's features hold, followers included. */
function vaultAnswers(
  ownerId: string,
  fence: { features?: FenceFeature[] } | null,
  json: VaultCharacterJson,
): Record<string, unknown> {
  const rows = (fence?.features ?? []).map(f => ({ ...f, id: featureId(ownerId, f) }))
  return { ...followedChoices(rows, json.featureChoices), ...(json.featureChoices ?? {}) }
}

/**
 * A species note's traits as a Vault character has them at its level: rewritten
 * by its version, with its homebrew lineage's and its level choices' added,
 * less any it has not reached (MYDND-246) — no Celestial Revelation before 3.
 * A D&D Beyond character has no `json` here and shows the note's own.
 */
function speciesTraitsFor(fence: LineageFence | null, json: VaultCharacterJson | null) {
  if (!json) return fence?.traits ?? []
  return speciesTraitsAt({ data: fence }, json.race ?? null, totalLevelOf(json))
}

/** One empty list, so the default does not change identity on every render. */
const NO_FEATS: readonly string[] = []

export function FeatureList({
  sheet,
  extraFeats = NO_FEATS,
  vault = null,
}: {
  sheet: Sheet
  extraFeats?: readonly string[]
  /** A Vault character's choices and note — feats can be added and removed (MYDND-58). */
  vault?: { json: VaultCharacterJson; notePath: string } | null
}) {
  const compendium = useCompendium()
  const classRows = useCatalogRows(() => compendium.classes.list(), compendium.classes)
  const subclassRows = useCatalogRows(() => compendium.subclasses.list(), compendium.subclasses)
  const speciesRows = useCatalogRows(() => compendium.species.list(), compendium.species)
  const featRows = useCatalogRows(() => compendium.feats.list(), compendium.feats)

  const sources = useMemo(
    () =>
      featureSources(
        sheet,
        {
          classes: classRows,
          subclasses: subclassRows,
          species: speciesRows,
          // The catalog's own name rule (title, alias, filename), over the rows
          // in hand — `compendium.feats.byName` would walk the folder per name.
          feats: { byName: name => byFeatName(featRows, name) },
        },
        extraFeats,
      ),
    [sheet, classRows, subclassRows, speciesRows, featRows, extraFeats],
  )

  const classIds = sources.classes.filter(s => s.kind === 'class').map(s => s.id)
  const subclassIds = sources.classes.filter(s => s.kind === 'subclass').map(s => s.id)
  const { details: classDetails, error: classError } = useDetails(compendium.classes, classIds)
  const { details: subclassDetails, error: subclassError } = useDetails(compendium.subclasses, subclassIds)
  const { details: speciesDetails, error: speciesError } = useDetails(compendium.species, sources.species ? [sources.species.id] : [])
  const { details: featDetails, error: featError } = useDetails(
    compendium.feats,
    sources.feats.map(f => f.id),
  )

  const unread = [classError, subclassError, speciesError, featError].filter((e): e is string => e !== null)

  const feats = featLines(
    sheet,
    vault?.json ?? null,
    sources.feats.map(f => ({ id: f.id, name: f.name, kind: f.kind, fence: featDetails.get(f.id)?.fence })),
  )

  // Whether the class keeps a spellbook: a Savant's picks are written into it,
  // so its additional-spells question reads them as spells, never cantrips.
  const spellbookFor = (src: (typeof sources.classes)[number], row: object | undefined): boolean => {
    const classId =
      src.kind === 'class' ? src.id : classRows.find(r => r.name === (row as SubclassRow | undefined)?.className)?.id
    const data = (classId ? classDetails.get(classId)?.fence : null) as { data?: { spellbook?: unknown } } | null | undefined
    return Boolean(data?.data?.spellbook)
  }

  const nothing = sources.classes.length === 0 && !sources.species && sources.feats.length === 0
  if (nothing && sources.missing.length === 0) return null

  return (
    <>
      {unread.map(e => (
        <ReadFailed key={e} error={e} />
      ))}
      {sources.classes.map(src => {
        const detail = src.kind === 'class' ? classDetails.get(src.id) : subclassDetails.get(src.id)
        const row =
          src.kind === 'class' ? classRows.find(r => r.id === src.id) : subclassRows.find(r => r.id === src.id)
        const features = ((detail?.fence as { features?: FenceFeature[] } | null)?.features ?? [])
          // An option of another feature (an invocation, a fighting style) is
          // a choice the character made or did not; it is not a feature they have.
          .filter(f => !f.data?.optionOf && f.level <= src.level)
          .sort((a, b) => a.level - b.level)
        // D&D Beyond files a subclass's picks under its class (MYDND-53).
        const owner = src.kind === 'class' ? src.name : ((row as SubclassRow | undefined)?.className ?? '')
        // A Vault character's picks are its own answers, keyed as the builder keys
        // them, with the ones that follow another pick resolved as the bake does
        // (MYDND-181). Before this the list showed none of them.
        const fence = detail?.fence as { name?: string; features?: FenceFeature[]; data?: Record<string, unknown> } | null
        const answers = vault ? vaultAnswers(src.id, fence, vault.json) : null
        // The rows the bake keys answers by, options included: a pick saved
        // without its text finds it on its option row (MYDND-279).
        const allRows = featureRows(src.id, fence?.features)
        // Spells a pick names, kept under `<owner>:additional-spells` (MYDND-279):
        // shown on the feature the builder asked them under.
        const extra = vault
          ? additionalSpellsPlacement(
              src.id,
              fence?.name ?? src.name,
              fence?.data,
              allRows,
              src.level,
              vault.json.featureChoices?.[additionalSpellsKey(src.id)],
              spellbookFor(src, row),
            )
          : null
        const extraOn = extra ? features.find(f => f.name === extra.name) : undefined
        return (
          <Block key={`${src.kind}-${src.id}`} title={src.kind === 'class' ? `${src.name} ${src.level}` : src.name}>
            <div className="panel-container bg-background-secondary">
              {features.length === 0 ? (
                <div className="px-2.5 py-1.5 text-faint">
                  {detail !== undefined
                    ? 'No features in the note.'
                    : (src.kind === 'class' ? classError : subclassError)
                      ? 'The note could not be read.'
                      : 'Reading…'}
                </div>
              ) : (
                features.map((f, i) => {
                  const answer = answers?.[featureId(src.id, f)]
                  const picks = answers ? choicePicks(answer) : picksAt(sheet, owner, f.name, f.level)
                  return (
                    <FeatureRow
                      key={`${f.name}-${f.level}-${i}`}
                      title={f.name}
                      meta={`level ${f.level}`}
                      picks={f === extraOn && extra ? [...picks, ...extra.picks] : picks}
                      details={answers ? choiceDetails(answer, allRows) : []}
                      markdown={f.description ?? ''}
                      sourcePath={row?.path ?? ''}
                    />
                  )
                })
              )}
              {/* No feature of that name (the builder's `<owner> spells`): a row of its own. */}
              {extra && !extraOn ? (
                <FeatureRow title={extra.name} picks={extra.picks} markdown="" sourcePath={row?.path ?? ''} />
              ) : null}
            </div>
          </Block>
        )
      })}

      {sources.species ? (
        <Block title={sources.species.name}>
          <div className="panel-container bg-background-secondary">
            {/* The traits as the chosen version has them: a Red Dragonborn's
                Breath Weapon deals Fire damage (MYDND-242); and at the
                character's level, an adult Opteran's Flight (MYDND-246). */}
            {speciesTraitsFor(speciesDetails.get(sources.species.id)?.fence ?? null, vault?.json ?? null).map((t, i) => (
              <FeatureRow
                key={`${t.name}-${i}`}
                title={t.name ?? 'Trait'}
                markdown={t.text ?? ''}
                sourcePath={sources.species?.path ?? ''}
              />
            ))}
          </div>
        </Block>
      ) : null}

      {sources.feats.length > 0 || vault ? (
        <Block title="Feats" hint={feats.summary ?? undefined}>
          {sources.feats.length > 0 ? (
            <div className="panel-container bg-background-secondary">
              {sources.feats.map(f => (
                <FeatureRow
                  key={f.id}
                  title={f.name}
                  picks={feats.byId.get(f.id)?.picks}
                  benefits={feats.byId.get(f.id)?.benefits}
                  markdown={featDetails.get(f.id)?.prose ?? ''}
                  sourcePath={f.path}
                />
              ))}
            </div>
          ) : null}
          {vault ? <FeatEditor json={vault.json} notePath={vault.notePath} sheet={sheet} /> : null}
        </Block>
      ) : null}

      {sources.missing.length > 0 ? (
        <p className="text-smaller text-warning">
          No note for {sources.missing.join(', ')} — run <code>npm run export:lore</code>, or correct the name.
        </p>
      ) : null}
    </>
  )
}
