// The convert page: review a D&D Beyond import's conversion plan, fill its
// holes, and write the Vault character. From a fetch, or from a saved file
// (MYDND-257).

import { Notice } from 'obsidian'
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useCompendium } from '../../compendium/host'
import {
  buildConversionPlan,
  planIsConvertible,
  type ConversionCatalog,
  type ConversionPlan,
} from '../../choices'
import type { DdbPayload } from '../../characterModel'
import { useElementWidth, useCatalogRows, useVaultGeneration, useGo } from '../../platform/host'
import { parseConvertPath, reasonOf, reported, sheetPath } from '../../platform'
import { useCharacters } from '../../characters/host'
import { Section } from '../../choices/host'
import {
  convertibleWithStubs,
  holesAfterStubs,
  newNoteKey,
  notesToCreate,
  withCreatedNotes,
  type NoteOutcome,
} from '../model/missing'
import { useDdbConvert } from './context'
import { FilePicker } from './FilePicker'
import {
  CarriedAcross,
  ClassPicker,
  Holes,
  MatchPicker,
  NewNotes,
  Numbers,
  describeTarget,
  loadSources,
  outcomeNotices,
  picked,
  usePreview,
} from './ConvertSections'

/**
 * The review a D&D Beyond import goes through before it is written (MYDND-105).
 *
 * `the-vault`'s `ConvertToVaultDialog`, as a page: the plan proposes a catalog
 * note for every class, subclass, species, background and feat, says how it
 * found each one, and lets the GM correct any of them. **Nothing reaches the
 * vault until Convert.** A missing class or species blocks it; everything else
 * converts with a gap the builder can fill.
 *
 * One route serves three journeys, told apart by what the vault already holds
 * for the id: a new import, a note imported the old way converted in place, and
 * a converted character re-converted from its source.
 *
 * The preview re-bakes on every pick, against a throwaway id, through the same
 * `buildVaultSheet` the write uses — so the numbers shown are the numbers saved.
 *
 * **The payload comes from a fetch or from a file** (MYDND-257). A file the
 * roster picked is held by the provider; with none, and no fetch, the page asks
 * for one. A held file for another character is not this one's, so the id in
 * the route decides. Where the host saves no portrait, the plan keeps no
 * portrait address, so the sheet never asks D&D Beyond's image host for one:
 * the SRD edition fetches the character (MYDND-295) and requests nothing else.
 */
export default function CharacterConvertPage() {
  const { pathname } = useLocation()
  const route = parseConvertPath(pathname)
  if (!route) return <p className="bst-note bst-note--warn">Not a D&D Beyond id.</p>
  return <Convert key={pathname} ddbId={route.ddbId} notePath={route.notePath} />
}

type Loaded = { payload: DdbPayload; error: null } | { payload: null; error: string }

/**
 * The GM's edited plan, with any feat, spell or item it still lacks taken from
 * the plan proposed now. That is proposed again on every vault change, so a
 * note made in a builder is matched even after the GM corrected something.
 * Both come from the same payload, so their lists line up index for index.
 */
function withNewMatches(edited: ConversionPlan, proposed: ConversionPlan | null): ConversionPlan {
  if (!proposed) return edited
  return {
    ...edited,
    feats: edited.feats.map((f, i) => (f.chosen ? f : (proposed.feats[i] ?? f))),
    spells: edited.spells.map((sp, i) => (sp.chosen ? sp : (proposed.spells[i] ?? sp))),
    items: edited.items.map((it, i) => (it.item || it.magicItem ? it : (proposed.items[i] ?? it))),
  }
}

function Convert({ ddbId, notePath }: { ddbId: string; notePath: string | null }) {
  const compendium = useCompendium()
  const { characters: charactersStore } = useCharacters()
  const { fetchDdbPayload, convertDdbCharacter, createNotes, savesPortrait, file, holdFile } = useDdbConvert()
  const fromFile = file?.ddbId === ddbId ? file.payload : null
  const [wrongFile, setWrongFile] = useState<string | null>(null)
  const go = useGo()
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < 640

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [edited, setPlan] = useState<ConversionPlan | null>(null)
  const [busy, setBusy] = useState(false)
  // The notes to create the GM unticked, by `newNoteKey`: all are ticked until then.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const generation = useVaultGeneration()

  const classes = useCatalogRows(() => compendium.classes.list(), compendium.classes)
  const subclasses = useCatalogRows(() => compendium.subclasses.list(), compendium.subclasses)
  const species = useCatalogRows(() => compendium.species.list(), compendium.species)
  const backgrounds = useCatalogRows(() => compendium.backgrounds.list(), compendium.backgrounds)
  const feats = useCatalogRows(() => compendium.feats.list(), compendium.feats)
  const spells = useCatalogRows(() => compendium.spells.list(), compendium.spells)
  const items = useCatalogRows(() => compendium.items.list(), compendium.items)
  const magicItems = useCatalogRows(() => compendium.magicItems.list(), compendium.magicItems)
  const catalog = useMemo<ConversionCatalog>(
    () => ({ classes, subclasses, species, backgrounds, feats, spells, items, magicItems }),
    [classes, subclasses, species, backgrounds, feats, spells, items, magicItems],
  )

  useEffect(() => {
    if (!fetchDdbPayload || fromFile) return
    let live = true
    fetchDdbPayload(ddbId).then(
      payload => live && setLoaded({ payload, error: null }),
      (err: unknown) => live && setLoaded({ payload: null, error: reported('F7TQ6P', reasonOf(err), err) }),
    )
    return () => {
      live = false
    }
  }, [ddbId, fetchDdbPayload, fromFile])
  const source = useMemo<Loaded | null>(() => (fromFile ? { payload: fromFile, error: null } : loaded), [fromFile, loaded])

  // Proposed from the payload and the catalogs, and re-proposed when either
  // changes, until the GM picks something: from then on it is theirs, and a
  // vault change underneath must not undo a pick they made.
  const proposed = useMemo(
    () => {
      if (!source?.payload) return null
      const proposal = buildConversionPlan(source.payload, ddbId, catalog)
      // No portrait saved, no portrait address kept (see above).
      return savesPortrait ? proposal : { ...proposal, avatarUrl: null }
    },
    [source, ddbId, catalog, savesPortrait],
  )
  const plan = edited ? withNewMatches(edited, proposed) : proposed
  const toCreate = useMemo(() => (plan && source?.payload ? notesToCreate(plan, source.payload) : []), [plan, source])

  // Each lookup walks every note in the vault, so not on every render.
  const { target, reconvert } = useMemo(() => {
    const converted = charactersStore.findByDdbSource(ddbId)
    const at = notePath ?? converted ?? charactersStore.findByDdbId(ddbId)
    return { target: at, reconvert: at !== null && at === converted }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `generation` stands for the vault's notes, which the lookups read
  }, [charactersStore, ddbId, notePath, generation])

  const preview = usePreview(plan)

  if (!convertDdbCharacter) {
    return (
      <div className="my-dnd-vault__scroll p-4">
        <p className="bst-note">Importing from D&D Beyond runs in the Obsidian plugin, not here.</p>
      </div>
    )
  }

  // A file for another character must not replace this one's review.
  const pick = (chosen: { ddbId: string; payload: DdbPayload }): void => {
    if (chosen.ddbId !== ddbId) {
      setWrongFile(
        `That file is ${chosen.payload.name ?? 'another character'} (D&D Beyond id ${chosen.ddbId}), not character ${ddbId}.`,
      )
      return
    }
    setWrongFile(null)
    setPlan(null)
    holdFile(chosen)
  }

  // A ticked species stub (MYDND-308) is a species the save will write, so it no longer blocks.
  const tickedNotes = createNotes ? toCreate.filter(n => !skipped.has(newNoteKey(n.kind, n.name))) : []
  const holes = plan ? holesAfterStubs(plan, tickedNotes) : []
  const convertible = plan ? convertibleWithStubs(plan, tickedNotes) : false

  // The notes first, then the character, so its choices point at them in this
  // one save (MYDND-273). A note refused is named, and converts without it.
  const convert = async (): Promise<void> => {
    if (!plan) return
    setBusy(true)
    let path: string | null = null
    try {
      let final = plan
      const ticked = tickedNotes
      if (createNotes && ticked.length > 0) {
        let outcomes: NoteOutcome[] = []
        try {
          outcomes = await createNotes(ticked, catalog)
        } catch (err) {
          new Notice(reported('E9VSVA', `Could not create the notes: ${reasonOf(err)}`, err))
        }
        final = withCreatedNotes(plan, outcomes, catalog)
        for (const message of outcomeNotices(outcomes)) new Notice(message)
      }
      // A species stub that was refused leaves the character without one: never converted so.
      if (!planIsConvertible(final)) {
        new Notice('Not converted: the species note could not be created. Pick a species, or fix what the notice above says.')
        return
      }
      const sources = await loadSources(compendium, final)
      path = await convertDdbCharacter({ plan: final, sources, targetPath: target })
    } catch (err) {
      new Notice(reported('T9SW66', `Could not convert ${plan.name}: ${reasonOf(err)}`, err))
    } finally {
      setBusy(false)
    }
    if (path) go(sheetPath(path))
  }

  const title = !plan
    ? 'Import from D&D Beyond'
    : reconvert
      ? `Re-convert ${plan.name}`
      : target
        ? `Convert ${plan.name}`
        : `Import ${plan.name}`

  return (
    <div ref={ref} className="bst">
      <header className={narrow ? 'bst-header bst-header--narrow' : 'bst-header bst-header--stack'}>
        <div className="bst-header-row bst-header-row--wrap">
          <h1 className="bst-title">{title}</h1>
          <span className="bst-spacer" />
          <button type="button" className="bst-plain bst-btn-ghost" disabled={busy} onClick={evt => go('/characters', evt)}>
            Cancel
          </button>
          <button
            type="button"
            className="bst-plain bst-btn-primary"
            disabled={busy || !convertible}
            onClick={() => void convert()}
          >
            {busy ? 'Converting…' : reconvert ? 'Re-convert' : 'Convert to a Vault character'}
          </button>
        </div>
        <p className="bst-count">{describeTarget(target, reconvert)}</p>
      </header>

      <div className="my-dnd-vault__scroll bst-bmain">
        {!source && fetchDdbPayload ? (
          <p className="bst-note bst-note--faint">Fetching character {ddbId} from D&D Beyond…</p>
        ) : null}
        {source?.error ? (
          <p role="alert" className="bst-note bst-note--warn">
            Could not fetch the character: {source.error}
          </p>
        ) : null}
        {!fromFile ? (
          <div className="bst-col">
            <p className="bst-note">
              {fetchDdbPayload
                ? 'Or convert from the character’s file, saved from D&D Beyond.'
                : `Pick the file saved from D&D Beyond for character ${ddbId}.`}
            </p>
            <FilePicker label="Pick the file" onFile={pick} />
            {wrongFile ? (
              <p role="alert" className="bst-note bst-note--warn">
                {wrongFile}
              </p>
            ) : null}
          </div>
        ) : null}

        {plan ? (
          <>
            <Holes holes={holes} />
            {createNotes ? (
              <NewNotes
                notes={toCreate}
                homebrew={compendium.homebrewFolder()}
                skipped={skipped}
                onToggle={(key, on) =>
                  setSkipped(prev => {
                    const next = new Set(prev)
                    if (on) next.delete(key)
                    else next.add(key)
                    return next
                  })
                }
              />
            ) : null}
            <Section title="Species, class and background" open>
              <MatchPicker
                label={`Species — D&D Beyond: ${plan.race.ddbName ?? 'none'}`}
                match={plan.race}
                rows={species}
                onPick={row => setPlan({ ...plan, race: picked(plan.race, row) })}
              />
              {plan.classes.map((c, i) => (
                <ClassPicker
                  key={i}
                  cls={c}
                  classes={classes}
                  subclasses={subclasses}
                  onClass={row =>
                    setPlan({
                      ...plan,
                      classes: plan.classes.map((x, j) =>
                        j === i
                          ? { ...picked(x, row), level: x.level, subclass: x.subclass && { ...x.subclass, chosen: null, how: null } }
                          : x,
                      ),
                    })
                  }
                  onSubclass={row =>
                    setPlan({
                      ...plan,
                      classes: plan.classes.map((x, j) =>
                        j === i && x.subclass ? { ...x, subclass: picked(x.subclass, row) } : x,
                      ),
                    })
                  }
                />
              ))}
              {plan.background ? (
                <MatchPicker
                  label={`Background — D&D Beyond: ${plan.background.ddbName}`}
                  match={plan.background}
                  rows={backgrounds}
                  onPick={row => setPlan({ ...plan, background: picked(plan.background!, row) })}
                />
              ) : null}
            </Section>

            {plan.feats.length > 0 ? (
              <Section title={`Feats (${plan.feats.filter(f => f.chosen).length} of ${plan.feats.length} found)`}>
                {plan.feats.map((f, i) => (
                  <MatchPicker
                    key={i}
                    label={f.ddbName ?? ''}
                    match={f}
                    rows={feats}
                    onPick={row => setPlan({ ...plan, feats: plan.feats.map((x, j) => (j === i ? picked(x, row) : x)) })}
                  />
                ))}
              </Section>
            ) : null}

            <Numbers plan={plan} preview={preview.sheet} error={preview.error} />
            <CarriedAcross plan={plan} reconvert={reconvert} />
          </>
        ) : null}
      </div>
    </div>
  )
}
