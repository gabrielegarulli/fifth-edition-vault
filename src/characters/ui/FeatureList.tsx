// The Features tab: every class, subclass, species and feat feature the
// character has, with its text, the picks made under it and what each does.

import { useMemo } from 'react'

import { useCompendium } from '../../compendium/host'
import { byFeatName } from '../../compendium'
import type { Sheet, VaultCharacterJson } from '../../characterModel'
import { useDetails, useCatalogRows, Markdown, ReadFailed } from '../../platform/host'
import { featureSources } from '../../characterModel'
import type { PickDetail } from '../../choices'
import { benefitStatusLabel, featLines, type BenefitLine } from '../model/featLines'
import { classFeatureItems, keepsSpellbook, speciesTraitItems } from '../model/featureItems'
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
        const items = classFeatureItems(src, detail?.fence, {
          sheet,
          json: vault?.json ?? null,
          // D&D Beyond files a subclass's picks under its class (MYDND-53).
          owner: src.kind === 'class' ? src.name : (subclassRows.find(r => r.id === src.id)?.className ?? ''),
          spellbook: keepsSpellbook(src, classRows, subclassRows, id => classDetails.get(id)?.fence),
        })
        return (
          <Block key={`${src.kind}-${src.id}`} title={src.kind === 'class' ? `${src.name} ${src.level}` : src.name}>
            <div className="panel-container bg-background-secondary">
              {items.every(f => f.level === null) ? (
                <div className="px-2.5 py-1.5 text-faint">
                  {detail !== undefined
                    ? 'No features in the note.'
                    : (src.kind === 'class' ? classError : subclassError)
                      ? 'The note could not be read.'
                      : 'Reading…'}
                </div>
              ) : null}
              {items.map((f, i) => (
                <FeatureRow
                  key={`${f.name}-${f.level}-${i}`}
                  title={f.name}
                  meta={f.level === null ? undefined : `level ${f.level}`}
                  picks={f.picks}
                  details={f.details}
                  markdown={f.markdown}
                  sourcePath={row?.path ?? ''}
                />
              ))}
            </div>
          </Block>
        )
      })}

      {sources.species ? (
        <Block title={sources.species.name}>
          <div className="panel-container bg-background-secondary">
            {speciesTraitItems(speciesDetails.get(sources.species.id)?.fence, vault?.json ?? null).map((t, i) => (
              <FeatureRow
                key={`${t.name}-${i}`}
                title={t.name}
                markdown={t.markdown}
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
