// Everything the Features step and its feat lists read from the vault for a draft:
// one hook, shared by the Character Builder and the level-up panel.

import { useMemo } from 'react'
import { Notice } from 'obsidian'
import { familiarFromMonster, skillSourceMap } from '@vault/derive/builderDraft.js'
import { speciesProficiencies } from '@vault/derive/speciesChoices.js'

import {
  WEAPON_ITEM_TYPES,
  affinityPicks,
  casters as castersOf,
  classLanguageGrants,
  featLanguageGrantsOf,
  featOffers as featOffersOf,
  heldFeats,
  languagesHeldBesides,
  uncappedScores,
  featureRows,
  invocationCountAt,
  levelItems,
  masteryCountFor,
  neededOptionalFeatureIds,
  offeredByAffinity,
  type ClassContext,
  type FeatData,
  type OptionalFeatureEntry,
} from '../model/choices'
import { freePicks, improvementDefs } from '../model/companion'
import {
  classData,
  raceData,
  withFamiliarChoiceCleared,
  withFamiliarUpserted,
  withFeatureChoice,
  type BuilderDraft,
  type ClassSource,
} from '../model/draft'
import { baseClassName, booksInPlay, type ClassFence, type SubclassFence, backgroundToolsOf, languagesByName } from '../../compendium'
import type { MonsterRow, StatblockFence } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { reasonOf, reported } from '../../platform'
import { useDetail, useDetails, useCatalogRows } from '../../platform/host'
import { useCompanions } from './useCompanions'
import { useMasteryWeapons } from './useMasteryWeapons'
import type { SetDraft } from './fields'
import { useSourcesOff } from '../../campaign/host'

/**
 * Everything the builder reads for a draft — its catalogs, its classes' and
 * feats' fences — and what the Features step's pickers are handed from it.
 *
 * Out of `CharacterBuilderPage` (MYDND-127) so the level-up panel can render the
 * same pickers over the same answers: two copies of `skillSources` or
 * `spellsFor` would disagree on what a picker offers, and only the builder's
 * would be tested. The page uses every field; the panel, the pickers' share.
 */
export function useBuilderSources(draft: BuilderDraft, setDraft: SetDraft) {
  const compendium = useCompendium()

  const species = useCatalogRows(() => compendium.species.list(), compendium.species)
  const classes = useCatalogRows(() => compendium.classes.list(), compendium.classes)
  const subclasses = useCatalogRows(() => compendium.subclasses.list(), compendium.subclasses)
  const backgrounds = useCatalogRows(() => compendium.backgrounds.list(), compendium.backgrounds)
  const allFeats = useCatalogRows(() => compendium.feats.list(), compendium.feats)
  const allOptionalFeatures = useCatalogRows(() => compendium.optionalFeatures.list(), compendium.optionalFeatures)
  const items = useCatalogRows(() => compendium.items.list(), compendium.items)
  const allSpells = useCatalogRows(() => compendium.spells.list(), compendium.spells)

  // What the pickers offer leaves out the books the campaign turned off
  // (MYDND-223), except anything the draft already holds: a feat or spell
  // picked before the change stays listed, so it can still be seen and undone.
  // Every string in the draft's choices counts as a pick, which is broad on
  // purpose: an id kept by accident costs one row, a pick lost costs a choice.
  const sourcesOff = useSourcesOff()
  const held = sourcesOff.size === 0 ? [] : stringsIn([draft.featureChoices, draft.spells, draft.originFeat?.id])
  const heldSet = sourcesOff.size === 0 ? null : new Set(held)
  const feats = booksInPlay(allFeats, sourcesOff, held)
  const optionalFeatureRows = booksInPlay(
    allOptionalFeatures,
    sourcesOff,
    heldSet ? [...held, ...allOptionalFeatures.filter(o => heldSet.has(o.name)).map(o => o.id)] : held,
  )
  const spells = booksInPlay(allSpells, sourcesOff, held)
  const familiars = useCatalogRows(() => compendium.monsters.list().filter(m => m.isFamiliar), compendium.monsters)

  const speciesRow = species.find(s => s.id === draft.race?.id) ?? null
  const pickedBackground = backgrounds.find(b => b.id === draft.background?.id) ?? null
  const backgroundDetail = useDetail(compendium.backgrounds, pickedBackground?.id ?? null)
  // A background's tools and its starting kit (MYDND-174) are in its fence,
  // which a list row does not read.
  const backgroundFence = backgroundDetail.detail?.fence ?? null
  const backgroundRow = useMemo(
    () => (pickedBackground ? { ...pickedBackground, ...backgroundToolsOf(backgroundFence?.tool_proficiencies) } : null),
    [pickedBackground, backgroundFence],
  )
  const speciesDetail = useDetail(compendium.species, speciesRow?.id ?? null)
  const race = speciesRow ? raceData(speciesRow, speciesDetail.detail?.fence ?? null) : null

  // Every class's and subclass's fence, read together — the count changes as a
  // player multiclasses, which a hook per class could not follow.
  const classDetails = useDetails(compendium.classes, draft.classes.flatMap(c => (c.id ? [c.id] : [])))
  const subDetails = useDetails(compendium.subclasses, draft.classes.flatMap(c => (c.subclass?.id ? [c.subclass.id] : [])))
  const fences: Array<ClassFence | null> = draft.classes.map(c =>
    c.id ? (classDetails.details.get(c.id)?.fence ?? null) : null,
  )
  const classSources: Array<ClassSource | null> = draft.classes.map((c, i) => {
    const row = classes.find(r => r.id === c.id)
    return row ? { row, fence: fences[i] } : null
  })
  const contexts: ClassContext[] = draft.classes.map((c, i) => ({
    index: i,
    source: classSources[i],
    subclassId: c.subclass?.id ?? null,
    subclassFence: c.subclass?.id ? ((subDetails.details.get(c.subclass.id)?.fence as SubclassFence | null) ?? null) : null,
  }))
  const featureItems = levelItems(draft, contexts)

  // Imported `optional-features` notes (MYDND-331): read only those whose
  // `feature_type` matches an active class/subclass choice, so a class with no
  // optional-feature pickers costs zero file reads.
  const wantedOptionalIds = neededOptionalFeatureIds(featureItems, optionalFeatureRows)
  const optionalFeatureDetails = useDetails(compendium.optionalFeatures, wantedOptionalIds)
  const optionalFeatures: OptionalFeatureEntry[] = wantedOptionalIds.flatMap(id => {
    const row = optionalFeatureRows.find(r => r.id === id)
    if (!row) return []
    const detail = optionalFeatureDetails.details.get(id)
    return [{ row, fence: detail?.fence ?? null, prose: detail?.prose ?? '' }]
  })

  // The picked feats, with their fences — a half-feat's +1 is on the fence, and
  // both the ability panel and "is this answered?" need it.
  const pickedFeatIds = Object.values(draft.featureChoices).flatMap(c => {
    const id = (c as { type?: string; featId?: string } | null)?.featId
    const type = (c as { type?: string } | null)?.type
    return (type === 'feat' || type === 'boon') && id ? [id] : []
  })
  const featDetails = useDetails(compendium.feats, pickedFeatIds)
  const featData: FeatData[] = pickedFeatIds.flatMap(id => {
    const row = allFeats.find(f => f.id === id)
    return row ? [{ ...row, data: (featDetails.details.get(id)?.fence ?? {}) }] : []
  })
  // Every held feat, the origin feat and an invocation's included, with its
  // fence: whether it may be taken twice, and the armour it trains (MYDND-402).
  const heldFeatIds = heldFeats(draft).map(f => f.id)
  const heldFeatDetails = useDetails(compendium.feats, heldFeatIds)
  const heldFeatData: FeatData[] = [...new Set(heldFeatIds)].flatMap(id => {
    const row = allFeats.find(f => f.id === id)
    return row ? [{ ...row, data: (heldFeatDetails.details.get(id)?.fence ?? {}) }] : []
  })
  const featOffers = featOffersOf(
    draft,
    { contexts, race, feats: heldFeatData },
    { species: species.map(s => s.name), feats: allFeats.map(f => f.name) },
  )
  // What the increase pickers test their cap against, so uncapped (VAULT-262).
  const scores = uncappedScores(draft, featData)

  const masteryCount = masteryCountFor(draft, contexts)
  const masteries = useMasteryWeapons(items, featureItems.some(i => i.kind === 'mastery'))

  const casterList = castersOf(draft, classSources, contexts.map(c => c.subclassFence))
  const spellsFor = (className: string) => {
    const want = className.trim().toLowerCase()
    // A Bender is offered only its chosen elements' lists (MYDND-124).
    const i = draft.classes.findIndex(c => baseClassName(c.name ?? '').trim().toLowerCase() === want)
    const picks = i >= 0 ? affinityPicks(draft, draft.classes[i]?.id ?? null, fences[i] ?? null) : null
    return spells.filter(s => s.classes.some(c => c.trim().toLowerCase() === want) && offeredByAffinity(s, picks))
  }
  const invocationCount = (n: number) => invocationCountAt(classSources[n] ?? null, draft.classes[n]?.level ?? 1)

  const skillRows = {
    classData: classSources[0] ? classData(classSources[0]) : null,
    // The web app passes the `content_background` row; `skillSourceMap` reads
    // only its `data.skillProficiencies`, to mark those skills already held.
    backgroundData: backgroundRow ? { data: { skillProficiencies: backgroundRow.skillProficiencies } } : null,
    raceData: race,
    classFeatures: contexts.flatMap(c => (c.source ? featureRows(c.source.row.id, c.source.fence?.features) : [])),
    subclassFeatures: contexts.flatMap(c => (c.subclassId ? featureRows(c.subclassId, c.subclassFence?.features) : [])),
  }
  const skillSources = skillSourceMap(draft, skillRows)
  // The same, less the first class's own picks (MYDND-275): what the Class
  // step's skill picker refuses, and flags when a pick is held twice.
  const skillsHeld = skillSourceMap({ ...draft, skillProficiencies: [] }, skillRows)

  // Each picked companion's improvement tree (MYDND-126), a second fence on its
  // note; War Training names any weapon note.
  const familiarIds = Object.values(draft.featureChoices).flatMap(c => {
    const f = c as { type?: string; monsterId?: string } | null
    return f?.type === 'familiar' && f.monsterId ? [f.monsterId] : []
  })
  const companionTrees = useCompanions(compendium.monsters, familiarIds)
  const weaponNames = items.filter(i => WEAPON_ITEM_TYPES.includes(i.itemType ?? '')).map(w => w.name).sort((a, b) => a.localeCompare(b))

  // Languages (MYDND-332). The pickers offer the vault's notes beside the
  // SRD's tables; every grant is listed once here, so a picker can refuse
  // what the character knows from anywhere else, and say where from.
  const languageNotes = useCatalogRows(() => languagesByName(compendium.languages.list()), compendium.languages)
  const knownLanguages = languageNotes.map(n => n.name)
  const originFeatDetail = useDetail(compendium.feats, draft.originFeat?.id ?? null)
  const originFeatData: FeatData[] =
    draft.originFeat && originFeatDetail.detail
      ? [{ id: draft.originFeat.id, name: draft.originFeat.name, source: null, data: originFeatDetail.detail.fence ?? {} }]
      : []
  const featLanguageGrants = featLanguageGrantsOf([...originFeatData, ...featData], knownLanguages)
  const languageGrants = [...classLanguageGrants(draft, contexts, knownLanguages), ...featLanguageGrants]
  const speciesLanguages: string[] = race ? speciesProficiencies(race, draft.race, 'language') : []
  const languagesHeld = (exceptKey: string): Record<string, string> =>
    languagesHeldBesides(draft, { species: speciesLanguages, grants: languageGrants, background: backgroundRow?.name ?? null }, exceptKey)

  const onFamiliar = (featureId: string, monster: MonsterRow | null) => {
    if (!monster) {
      setDraft(d => withFamiliarChoiceCleared(d, featureId))
      return
    }
    const picked = { type: 'familiar', monsterId: monster.id, monsterName: monster.name, improvements: [] }
    setDraft(d => withFeatureChoice(d, featureId, picked))
    const stillPicked = (d: BuilderDraft) =>
      (d.featureChoices[featureId] as { monsterId?: string } | null | undefined)?.monsterId === monster.id
    // The familiar entry carries the creature's statblock, which is on its
    // fence — read now, as the web builder fetches the monster row on pick. Its
    // free improvements (MYDND-126) are granted with it: they cost no slot.
    // A pick whose note cannot be read is taken back: kept, it would be saved
    // as a companion with no statblock.
    async function run() {
      let fence: StatblockFence
      let defs: ReturnType<typeof improvementDefs>
      try {
        fence = (await compendium.monsters.detail(monster!.id))?.fence ?? {}
        defs = improvementDefs(await compendium.monsters.companion(monster!.id))
      } catch (err) {
        new Notice(reported('XDU8KZ', `Could not read ${monster!.name}, so it was not chosen: ${reasonOf(err)}`, err))
        setDraft(d => (stillPicked(d) ? withFamiliarChoiceCleared(d, featureId) : d))
        return
      }
      const choice = { ...picked, improvements: freePicks(defs) }
      const entry = familiarFromMonster(featureId, choice, {
        cr: monster!.cr,
        size: monster!.size,
        creature_type: monster!.creatureType,
        data: fence,
      })
      // Another companion picked (or this one cleared) while the note was read
      // is the answer now: this one, landing late, must not bring itself back.
      setDraft(d => (stillPicked(d) ? withFamiliarUpserted(withFeatureChoice(d, featureId, choice), entry) : d))
    }
    void run()
  }

  // Any note an answer rests on that could not be read. Save waits for it: a
  // class or feat read as "says nothing" would be written into the sheet as that.
  const error =
    classDetails.error ??
    subDetails.error ??
    speciesDetail.error ??
    backgroundDetail.error ??
    featDetails.error ??
    heldFeatDetails.error ??
    originFeatDetail.error ??
    optionalFeatureDetails.error ??
    masteries.error ??
    companionTrees.error

  return {
    species,
    classes,
    subclasses,
    backgrounds,
    feats,
    items,
    familiars,
    /** Every spell note: what Fey Touched and Ritual Caster choose from (MYDND-182). */
    spells,
    speciesRow,
    backgroundRow,
    backgroundFence,
    race,
    fences,
    classSources,
    contexts,
    featureItems,
    featData,
    /** What each feat question may offer, and the prerequisites not met (MYDND-402). */
    featOffers,
    scores,
    masteryCount,
    masteryWeapons: masteries.weapons,
    casterList,
    spellsFor,
    invocationCount,
    skillSources,
    skillsHeld,
    onFamiliar,
    /** Each picked familiar's improvement tree, by monster id; undefined while read. */
    companions: companionTrees.loading ? undefined : companionTrees.trees,
    weaponNames,
    /** The vault's language notes, once per name (MYDND-332). */
    languageNotes,
    /** Every grant a feat makes: the Background step asks their picks. */
    featLanguageGrants,
    languagesHeld,
    /** Matching `optional-features` notes for the active class pickers (MYDND-331). */
    optionalFeatures,
    /** Why a note could not be read; `loading` stays true with it. */
    error,
    loading:
      error !== null ||
      classDetails.loading ||
      subDetails.loading ||
      speciesDetail.loading ||
      // Its tools are in its fence, and a save writes them (`persist.ts`).
      backgroundDetail.loading ||
      featDetails.loading ||
      heldFeatDetails.loading ||
      originFeatDetail.loading ||
      // An imported pick saved before its note loads keeps no text and skips
      // its prerequisite: hold Save until the bodies are read (MYDND-331).
      optionalFeatureDetails.loading,
  }
}

/** Every string anywhere in a value: the ids a draft's choices hold, whatever their shape. */
function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) stringsIn(v, out)
  return out
}
