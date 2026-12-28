// Level up: the next level's choices, using the builder's pieces, and the
// write that applies them.

import { isLevelUpReady } from '@vault/derive/xpTable.js'
import { Notice } from 'obsidian'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { itemComplete, draftFromJson, languageGrantComplete, type BuilderDraft } from '../../choices'
import { subclassesOf, type ClassFence, type SubclassFence } from '../../compendium'
import { useCompendium, useSpellIndex } from '../../compendium/host'
import {
  dueAnswers,
  featLanguageGrantsDue,
  featuresGained,
  levelItemsDue,
  levelUpProblems,
  levelUpVaultJson,
  nextClassLevel,
  nextTotalLevel,
  pendingChoices,
  speciesChoicesDue,
  speciesTraitsGained,
  spellsShort,
  versionCantripDue,
  withVersionCantrip,
  subclassDue,
  withSpeciesAnswers,
} from '../model/levelUp'
import { FeaturesStep, LanguageGrantPicks, useBuilderSources } from '../../choices/host'
import { ReadFailed, useGo } from '../../platform/host'
import { builderSpellsPath, reasonOf, reported } from '../../platform'
import { isLocalId, buildVaultSheet, type VaultCharacterJson } from '../../characterModel'
import { useCharacters } from './context'

/**
 * Levelling up, under the XP bar (MYDND-25).
 *
 * **Only a Vault character levels here.** Its choices are its own
 * ` ```vault-character ` fence, so a level written into it is re-projected into
 * the sheet and stays. A D&D Beyond character's sheet is replaced on every
 * re-sync, so a level gained here would be undone; for those the panel says
 * where to level instead, once XP says a level is due, and offers nothing.
 *
 * A Vault character is offered the button whether or not XP is tracked —
 * plenty of tables level by milestone, and `xp === null` is how that looks.
 *
 * Inline rather than a modal: the sheet is a long scroll already, and the
 * player wants the numbers above it while deciding.
 *
 * **The level's questions are answered here** (MYDND-127): an ASI or feat,
 * expertise, a fighting style, invocations, Elemental Affinity — with the
 * builder's own Features-step pickers over a builder draft of the character,
 * saved with the level in one `saveVaultCharacter`. Before, each was named and
 * left for Edit, and levelling 1 → 20 was an Edit round trip at almost every
 * level. New spells still go to the builder's Spells step.
 *
 * **So are the species' later choices** (MYDND-246): the Opteran's
 * Metamorphosis at 5, the Tatsumi's at 7, each a select beside the subclass's.
 */
export function LevelUp({
  notePath,
  ddbId,
  xp,
  level,
}: {
  notePath: string
  ddbId: string
  xp: number | null
  level: number
}) {
  const [open, setOpen] = useState(false)

  if (!isLocalId(ddbId)) {
    if (xp === null || !(isLevelUpReady(xp, level))) return null
    return (
      <p className="text-smaller text-muted">
        This character levels on D&amp;D Beyond — level up there, then Re-sync. The sheet here mirrors it, so a level
        gained here would be undone by the next re-sync.
      </p>
    )
  }

  if (!open) {
    return (
      <div>
        <button type="button" className="btn-ui-primary" onClick={() => setOpen(true)}>
          Level up
        </button>
      </div>
    )
  }
  // Mounted only while open, so every field starts from the note as it is now.
  return <LevelUpLoader notePath={notePath} onClose={() => setOpen(false)} />
}

function LevelUpLoader({ notePath, onClose }: { notePath: string; onClose: () => void }) {
  const { characters } = useCharacters()
  const [loaded, setLoaded] = useState<{ json: VaultCharacterJson | null; error: string | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    async function run() {
      try {
        const json = await characters.readVaultCharacter(notePath)
        if (!cancelled) setLoaded({ json, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ json: null, error: reported('GD8GUW', reasonOf(err), err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [characters, notePath])

  if (loaded === null) return <Shell onClose={onClose}>Reading the note…</Shell>
  if (loaded.json === null) {
    return (
      <Shell onClose={onClose}>
        <span className="text-error">Could not read the character: {loaded.error}</span>
      </Shell>
    )
  }
  const problems = levelUpProblems(loaded.json)
  if (problems.length > 0) return <Shell onClose={onClose}>{problems.join(' · ')}</Shell>
  return <LevelUpForm notePath={notePath} json={loaded.json} onClose={onClose} />
}

function Shell({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-obs-m border border-background-modifier-border p-3">
      <div className="text-smaller text-muted">{children}</div>
      <div>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

type Built = { key: string; before: number; after: number; error: null } | { key: string; error: string }

function LevelUpForm({ notePath, json, onClose }: { notePath: string; json: VaultCharacterJson; onClose: () => void }) {
  const compendium = useCompendium()
  const { saveVaultCharacter, armourMasteries } = useCharacters()
  const go = useGo()
  const classes = json.classes ?? []

  const [index, setIndex] = useState(0)
  // A subclass picked here belongs to the class it was picked for, so it is
  // tagged with that index and simply stops applying when the index changes —
  // a reset that falls out of rendering rather than out of an effect.
  const [picked, setPicked] = useState<{ index: number; id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // The character as the builder sees it, and the draft the pickers answer
  // into. Answers are never reset: `dueAnswers` writes only the due ones.
  const [before] = useState(() => draftFromJson(json))
  const [answers, setAnswers] = useState<BuilderDraft>(before)
  // The species' level choices, by key. Only the due ones are written.
  const [speciesPicks, setSpeciesPicks] = useState<Record<string, string>>({})
  // The species version's cantrip, once the level makes it due (MYDND-260).
  const [cantripId, setCantripId] = useState('')

  const cls = classes[index]
  const pick = picked?.index === index && !cls?.subclass ? picked : null
  // The draft one level up — what the pickers read their counts and levels off.
  const levelled: BuilderDraft = {
    ...answers,
    classes: answers.classes.map((c, i) =>
      i === index ? { ...c, level: c.level + 1, subclass: c.subclass ?? (pick ? { id: pick.id, name: pick.name } : null) } : c,
    ),
  }
  const sources = useBuilderSources(levelled, setAnswers)

  const classFence: ClassFence | null = sources.fences[index] ?? null
  const classRow = sources.classes.find(c => c.id === cls?.id) ?? null
  const subclassOptions = classRow ? subclassesOf(sources.subclasses, classRow, sources.classes) : []
  const subclassId = levelled.classes[index]?.subclass?.id ?? null
  const subclassFence: SubclassFence | null = sources.contexts[index]?.subclassFence ?? null
  const due = subclassDue(json, index, classFence)

  const gained = cls?.id
    ? featuresGained(json, index, { classId: cls.id, classFence, subclassId, subclassFence })
    : []
  const items = levelItemsDue(before, levelled, sources.contexts, index, sources.featData)
  // A feat taken at this level's ASI that asks a language (MYDND-411): the
  // builder asks it on the Background step, which this panel does not render.
  const featGrants = featLanguageGrantsDue(before, answers, items, sources.featData, sources.languageNotes.map(n => n.name))
  const speciesDue = speciesChoicesDue(json, sources.race)
  const speciesGained = speciesTraitsGained(json, sources.race)
  const answered = withSpeciesAnswers(
    levelUpVaultJson(json, index, {
      subclass: pick ? { id: pick.id, name: pick.name } : null,
      subclassFence: pick ? subclassFence : null,
      answers: dueAnswers(before, answers, items, featGrants),
    }),
    sources.race,
    speciesDue,
    speciesPicks,
  )
  // A Tatsumi that becomes a Ryujin here is asked its colour's cantrip.
  const cantripAsk = versionCantripDue(answered, sources.race)
  const cantripRows = cantripAsk ? sources.spellsFor(cantripAsk.spellList).filter(s => s.level === cantripAsk.level) : []
  const cantrip = cantripRows.find(s => s.id === cantripId) ?? null
  const next = withVersionCantrip(
    answered,
    sources.race,
    cantrip ? { id: cantrip.id, name: cantrip.name, source: cantrip.source, level: cantrip.level } : null,
  )
  // Still open once the pickers are answered: a picker left blank, and any
  // gained feature asking something no picker models. Said, never a gate.
  const open = [
    ...items
      .filter(
        i =>
          !itemComplete(i, levelled, {
            feats: sources.featData,
            masteryCount: sources.masteryCount,
            invocationCount: sources.invocationCount(i.classIndex),
          }),
      )
      .map(i => i.feature.name),
    ...featGrants.filter(g => !languageGrantComplete(levelled, g)).map(g => `${g.source} languages`),
    ...pendingChoices(json, gained)
      .filter(f => !items.some(i => i.feature.id === f.id))
      .map(f => f.name),
    ...speciesDue.filter(c => !speciesPicks[c.key]).map(c => c.question),
    ...(cantripAsk && !cantrip ? [`${cantripAsk.spellList} cantrip`] : []),
  ]
  const spellIndex = useSpellIndex()
  const newSpells = spellsShort(
    before,
    levelled,
    sources.classSources,
    index,
    sources.contexts.map(c => c.subclassFence),
    s => spellIndex?.find('', s.id)?.classes,
  )

  // The preview bakes both the character as it is and as it would be, through
  // the same call the save makes, so the gain shown is the gain written. Keyed
  // on the serialised json: the object is rebuilt on every render.
  const key = JSON.stringify(next)
  // The character as it is does not change with an answer, so it is baked once (MYDND-465).
  const asItIs = useMemo(() => buildVaultSheet(json, compendium, 'local:preview'), [json, compendium])
  const [built, setBuilt] = useState<Built | null>(null)
  useEffect(() => {
    let cancelled = false
    async function run() {
      try {
        const [before, after] = await Promise.all([
          asItIs,
          buildVaultSheet(JSON.parse(key) as VaultCharacterJson, compendium, 'local:preview'),
        ])
        if (!cancelled) setBuilt({ key, before: before.sheet.hp.max, after: after.sheet.hp.max, error: null })
      } catch (err) {
        if (!cancelled) setBuilt({ key, error: reported('DA6PHT', reasonOf(err), err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [key, asItIs, compendium])
  const preview = built?.key === key ? built : null

  /** Save the level; `spells` then opens the builder's Spells step on the saved note. */
  const confirm = async ({ spells }: { spells: boolean }): Promise<void> => {
    setBusy(true)
    try {
      const path = await saveVaultCharacter(next, notePath, json)
      if (path === null) return
      new Notice(`${json.name} is level ${nextTotalLevel(json)}`)
      onClose()
      if (spells) go(builderSpellsPath(path))
    } finally {
      setBusy(false)
    }
  }

  const title = classFence?.data?.subclassTitle ? String(classFence.data.subclassTitle) : 'Subclass'
  const blocked = busy || sources.loading || (preview !== null && preview.error !== null)

  return (
    <section
      aria-label="Level up"
      className="flex flex-col gap-3 rounded-obs-m border border-background-modifier-border p-3"
    >
      <h2 className="m-0 text-ui-medium font-semibold text-normal">Level {nextTotalLevel(json)}</h2>

      {classes.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Class gaining the level">
          {classes.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === index}
              className={i === index ? 'btn-ui-primary-active' : 'btn-ui-primary'}
              onClick={() => setIndex(i)}
            >
              {c.name} {c.level} → {c.level + 1}
            </button>
          ))}
        </div>
      ) : (
        <p className="m-0 text-smaller text-normal">
          {cls?.name} {cls?.level} → {nextClassLevel(json, index)}
        </p>
      )}

      {due ? (
        <label className="flex flex-col gap-1 text-smaller text-muted">
          {title}
          <select
            className="dropdown w-full"
            aria-label={title}
            value={pick?.id ?? ''}
            onChange={e => {
              const row = subclassOptions.find(s => s.id === e.target.value)
              setPicked(row ? { index, id: row.id, name: row.name } : null)
            }}
          >
            <option value="">{subclassOptions.length === 0 ? 'No subclasses exported' : 'None yet'}</option>
            {subclassOptions.map(s => (
              <option key={s.id} value={s.id}>
                {s.source ? `${s.name} (${s.source})` : s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {/* A species question asked at this level, the way the subclass is: the
          species step is creation only (MYDND-246). */}
      {speciesDue.map(choice => (
        <label key={choice.key} className="flex flex-col gap-1 text-smaller text-muted">
          {choice.question}
          <select
            className="dropdown w-full"
            aria-label={choice.question}
            value={speciesPicks[choice.key] ?? ''}
            onChange={e => {
              const value = e.target.value
              setSpeciesPicks(p => {
                const rest = Object.fromEntries(Object.entries(p).filter(([k]) => k !== choice.key))
                return value ? { ...rest, [choice.key]: value } : rest
              })
            }}
          >
            <option value="">Not yet</option>
            {choice.options.map(o => (
              <option key={o.name} value={o.name}>
                {o.name}
              </option>
            ))}
          </select>
          {choice.automatic ? (
            <span>From level {choice.automatic.level} it is {choice.automatic.option}, chosen or not.</span>
          ) : null}
        </label>
      ))}

      {cantripAsk ? (
        <label className="flex flex-col gap-1 text-smaller text-muted">
          {cantripAsk.spellList} cantrip
          <select
            className="dropdown w-full"
            aria-label={`${cantripAsk.spellList} cantrip`}
            value={cantrip?.id ?? ''}
            onChange={e => setCantripId(e.target.value)}
          >
            <option value="">{cantripRows.length === 0 ? `No spell note lists ${cantripAsk.spellList}` : 'Not yet'}</option>
            {cantripRows.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {gained.length + speciesGained.length > 0 ? (
        <div className="text-smaller text-muted">
          You gain: <span className="text-normal">{[...gained.map(f => f.name), ...speciesGained].join(', ')}</span>
        </div>
      ) : null}

      {/* The builder's own Features-step pickers, in the builder's palette:
          `.bst-embed` takes `.bst`'s tokens without its full-height page frame. */}
      {items.length > 0 ? (
        <div className="bst bst-embed">
          <FeaturesStep
            draft={levelled}
            setDraft={setAnswers}
            items={items}
            feats={sources.feats}
            featData={sources.featData}
            scores={sources.scores}
            featOffers={sources.featOffers}
            skillSources={sources.skillSources}
            masteryCount={sources.masteryCount}
            masteryWeapons={sources.masteryWeapons}
            unread={sources.error !== null}
            invocationCount={sources.invocationCount}
            spellsFor={sources.spellsFor}
            spells={sources.spells}
            familiars={sources.familiars}
            onFamiliar={sources.onFamiliar}
            companions={sources.companions}
            weaponNames={sources.weaponNames}
            languageNotes={sources.languageNotes}
            languagesHeld={sources.languagesHeld}
            optionalFeatures={sources.optionalFeatures}
          />
          {/* A feat picked above that asks a language, offered as the
              Background step offers it (MYDND-411). */}
          {featGrants.map(g => (
            <fieldset key={g.key} className="bst-cb-kv bst-cb-picks">
              <legend className="bst-cb-kv-k">Languages · {g.source}</legend>
              <LanguageGrantPicks
                grant={g}
                draft={levelled}
                setDraft={setAnswers}
                notes={sources.languageNotes}
                held={sources.languagesHeld(g.key)}
              />
            </fieldset>
          ))}
        </div>
      ) : null}

      {/* Named rather than blocked: the level, its hit points and its subclass
          are right without these, and a missing +2 the player can see is
          better than a level they cannot take. */}
      {open.length > 0 ? (
        <p role="status" className="m-0 text-smaller text-warning">
          Still to choose: {open.join(', ')}. The level is gained without it; answer it later from Edit.
        </p>
      ) : null}

      {newSpells ? (
        <p className="m-0 text-smaller text-muted">
          This level brings spells to choose, on the builder's Spells step: gain the level, then choose them there.
        </p>
      ) : null}

      {armourMasteries ? (
        <armourMasteries.LevelUpReminder
          before={json}
          after={levelled}
          classFences={sources.fences}
          subclassFences={sources.contexts.map(c => c.subclassFence)}
        />
      ) : null}

      {sources.error ? <ReadFailed error={sources.error} /> : null}

      <div className="text-smaller text-muted">
        {preview === null ? (
          'Working out hit points…'
        ) : preview.error !== null ? (
          <span className="text-error">Could not work out the sheet: {preview.error}</span>
        ) : (
          <>
            Hit points{' '}
            <span className="tabular-nums text-normal">
              {preview.before} → {preview.after}
            </span>{' '}
            (+{preview.after - preview.before}, current rises with it)
          </>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        {newSpells ? (
          <button type="button" disabled={blocked} onClick={() => void confirm({ spells: true })}>
            Gain and choose spells
          </button>
        ) : null}
        <button type="button" className="mod-cta" disabled={blocked} onClick={() => void confirm({ spells: false })}>
          {busy ? 'Saving…' : `Gain level ${nextTotalLevel(json)}`}
        </button>
      </div>
    </section>
  )
}
