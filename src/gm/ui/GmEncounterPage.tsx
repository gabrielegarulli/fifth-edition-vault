// The GM's Encounter page, at /gm/encounter: the initiative order and the
// active monster's stat block.

import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Notice } from 'obsidian'
import { makeCombatant } from '@vault/derive/combatant.js'

import { budgets, encounterGroups, spentXp } from '../../catalogs'
import {
  concentrationDc,
  endConcentration,
  heal,
  setConcentration,
  takeDamage,
  toggleCondition,
} from '../../characterModel'
import { useRoster } from '../../characters/host'
import {
  conditionsByName,
  isScalableCr,
  monsterInitiative,
  scaledMonsterName,
  scaleStatblock,
  STANDARD_CONDITIONS,
  statblockAc,
  statblockHp,
} from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { conditionLabel } from '../../dice'
import { RollLog } from '../../dice/host'
import { OPEN_ROW_PARAM, reasonOf, reported, sheetPath } from '../../platform'
import { Icon, ReadFailed, useCatalogRows, useElementWidth, useRouteLink } from '../../platform/host'
import { legendaryOf } from '../model/legendary'
import { monsterConSaveMod, resolveCombatantStatus, setPcVitalsHp } from '../model/encounterStatus'
import {
  addTimer,
  addToEncounter,
  advanceTurn,
  changeLegendary,
  damageCombatant,
  dropTimers,
  endEncounter,
  healCombatant,
  removeFromEncounter,
  rescaleCombatant,
  rewindTurn,
  setCombatantConcentration,
  setCombatantHp,
  setInitiative,
  setSurprised,
  startEncounter,
  swapInitiative,
  toggleCombatantCondition,
  type Combatant,
  type EncounterTimer,
} from '../store/encounter'
import {
  loadPresetIntoEncounter,
  presetCombatantsFromEncounter,
  type EncounterPreset,
} from '../store/encounterPresets'
import { ConcentrationPrompt, type ConcentrationCheck } from './ConcentrationPrompt'
import { EncounterAdders } from './EncounterAdders'
import { EncounterAside } from './EncounterAside'
import { EncounterPresets } from './EncounterPresets'
import { EncounterRow } from './EncounterRow'
import { TimersUp } from './EncounterTimers'
import { useAddMonster } from './hooks/useAddMonster'
import { useEncounter, useEncounterPresets, useEncounterVitals } from './hooks/useGm'
import { useInitiativeRoll } from './hooks/useInitiativeRoll'
import { NoCampaign } from './NoCampaign'
import { PartyCheckPanel } from './PartyCheckPanel'
import { useCampaignHost } from '../../campaign/host'

/**
 * The initiative tracker, at `/gm/encounter` — the "Encounter · turn order and
 * the active statblock" board of the all-sections canvas, as drawn (MYDND-91),
 * extended with combatant conditions, concentration + save prompts, live PC
 * `vault-vitals` sync, and saved presets (MYDND-309).
 *
 * **One note per campaign, overwritten.** An encounter is working state: a
 * pointer into a turn order, meaningless once the fight ends. Saved presets
 * live beside it in `encounters/presets/<campaign>.md` so prepped fights load
 * into the tracker without turning the working note into a folder of stale
 * initiative lists.
 */

/** Below this the statblock leaves and the rows go compact (the narrow board). */
const WIDE_WIDTH = 900

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export default function GmEncounterPage() {
  const { activeCampaignId } = useCampaignHost()
  // `?open=<preset>`: the vault search's link to a saved encounter (MYDND-425).
  const location = useLocation()
  const askedPreset = new URLSearchParams(location.search).get(OPEN_ROW_PARAM)
  const { encounter, loading, error, busy: encBusy, update } = useEncounter()
  const {
    presets,
    loading: presetsLoading,
    error: presetsError,
    busy: presetsBusy,
    savePreset,
    removePreset,
  } = useEncounterPresets()
  const { entries, error: rosterError } = useRoster()
  const {
    byPath: pcVitals,
    errors: pcErrors,
    loading: vitalsLoading,
    busy: vitalsBusy,
    mutate: mutatePcVitals,
  } = useEncounterVitals(entries)
  const compendium = useCompendium()
  const link = useRouteLink()
  const rollInit = useInitiativeRoll()
  const monsters = useCatalogRows(() => compendium.monsters.list(), compendium.monsters)
  const conditionRows = useCatalogRows(() => compendium.conditions.list(), compendium.conditions)
  const conditionNotes = useMemo(() => conditionsByName(conditionRows), [conditionRows])
  const allConditions = useMemo(
    () => [...new Set([...STANDARD_CONDITIONS, ...conditionNotes.keys()])].sort(),
    [conditionNotes],
  )
  const [lookingAt, setLookingAt] = useState<string | null>(null)
  const [concCheck, setConcCheck] = useState<ConcentrationCheck | null>(null)
  const [loadingPreset, setLoadingPreset] = useState(false)
  const addMonster = useAddMonster(t => {
    void update(t)
  })
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH

  const busy = encBusy || presetsBusy || vitalsBusy || loadingPreset

  /** A roll reads a note first, so it can fail before any die is thrown. */
  const couldNotRoll = (who: string) => (error: unknown) => {
    new Notice(reported('M4XJ7D', `Could not roll initiative for ${who}: ${reasonOf(error)}`, error))
  }

  const entryByPath = useMemo(() => new Map(entries.map(e => [e.path, e])), [entries])
  const monsterById = useMemo(() => new Map(monsters.map(m => [m.id, m])), [monsters])

  const combatants = encounter.combatants
  const statusById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveCombatantStatus>>()
    for (const c of combatants) {
      const entry = c.characterId ? entryByPath.get(c.characterId) : null
      const v = entry ? pcVitals[entry.path] : null
      const unread = c.characterId ? (entry ? pcErrors[entry.path] : rosterError) : null
      map.set(c.id, resolveCombatantStatus(c, entry, v, unread ?? null))
    }
    return map
  }, [combatants, entryByPath, pcVitals, pcErrors, rosterError])

  if (!activeCampaignId) return <NoCampaign what="an encounter" />

  const addParty = async (surprised: boolean): Promise<void> => {
    // Only who is not in the fight yet: `addToEncounter` keeps one row each, so a
    // second roll for them was thrown away, dice and log line and all (MYDND-507).
    const here = new Set(combatants.map(c => c.characterId))
    const party = entries.filter(e => e.sheet && !here.has(e.path))
    if (party.length === 0) {
      new Notice('The whole party is already in the fight.')
      return
    }
    // Sequential, not `Promise.all`: each roll is one `rollDice` into the scene.
    const rolled: (number | null)[] = []
    for (const e of party) {
      rolled.push(
        await rollInit({
          name: e.name,
          modifier: e.sheet?.initiative ?? 0,
          notePath: e.path,
          character: e,
          surprised,
        }),
      )
    }

    void update(s =>
      addToEncounter(
        s,
        party.map((e, i) => ({
          characterId: e.path,
          name: e.name,
          kind: 'pc' as const,
          dexMod: e.sheet?.initiative ?? 0,
          hp: e.sheet?.hp?.current ?? 0,
          maxHp: e.sheet?.hp?.max ?? 0,
          tempHp: e.sheet?.hp?.temp ?? 0,
          ac: e.sheet?.ac ?? null,
          initiative: rolled[i],
          surprised,
        })),
      ),
    )
  }

  /** One row rolled again, with what is on it now: its conditions, its surprise, its sheet. */
  const rollAgain = async (c: Combatant): Promise<void> => {
    const entry = c.characterId ? entryByPath.get(c.characterId) : null
    const total = await rollInit({
      name: c.name,
      modifier: c.dexMod,
      notePath: c.characterId ?? undefined,
      character: entry ?? null,
      conditions: c.conditions,
      monsterId: c.monsterId,
      surprised: c.surprised,
    })
    if (total !== null) await update(s => setInitiative(s, c.id, total))
  }

  /** Prompt a concentration save when a concentrating combatant takes damage and stays standing. */
  const promptConcentrationSave = async (c: Combatant, spell: string, damage: number): Promise<void> => {
    if (damage <= 0) return
    const status = statusById.get(c.id)
    let conSaveMod = status?.conSaveMod ?? null
    let notePath: string | null = c.characterId

    if (c.kind === 'monster' && c.monsterId) {
      const row = monsterById.get(c.monsterId) ?? null
      notePath = row?.path ?? null
      const detail = await compendium.monsters.detail(c.monsterId)
      const baseFence = detail?.fence ?? null
      const fence =
        baseFence && row && c.scaledCr !== null && isScalableCr(row.cr) && isScalableCr(c.scaledCr) && c.scaledCr !== row.cr
          ? scaleStatblock(baseFence, row.cr, c.scaledCr).fence
          : baseFence
      conSaveMod = monsterConSaveMod(fence)
    }

    setConcCheck({
      combatantId: c.id,
      name: c.name,
      spell,
      dc: concentrationDc(damage),
      conSaveMod,
      notePath,
    })
  }

  const handleHpSet = (c: Combatant, targetHp: number) => {
    const status = statusById.get(c.id)
    const prevHp = status?.hp ?? c.hp
    const spell = status?.concentration ?? c.concentration
    const delta = prevHp - targetHp

    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        void mutatePcVitals(entry, (v, s) => setPcVitalsHp(v, s?.hp?.max ?? status?.maxHp ?? null, targetHp)).then(
          next => {
            if (next && spell && delta > 0 && targetHp > 0 && next.concentration === spell) {
              void promptConcentrationSave(c, spell, delta)
            }
          },
        )
        return
      }
    }

    void update(s => setCombatantHp(s, c.id, targetHp))
    if (spell && delta > 0 && targetHp > 0) {
      void promptConcentrationSave(c, spell, delta)
    }
  }

  const handleDamage = async (c: Combatant, amount: number, critical = false): Promise<boolean> => {
    const status = statusById.get(c.id)
    const spell = status?.concentration ?? c.concentration

    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, (v, s) =>
          takeDamage(v, s?.hp?.max ?? status?.maxHp ?? null, amount, { critical }),
        )
        if (!next) return false
        if (spell && next.concentration === spell) {
          await promptConcentrationSave(c, spell, amount)
        }
        return true
      }
    }

    const absorbed = Math.min(c.tempHp, amount)
    const remainingHp = Math.max(0, c.hp - (amount - absorbed))
    const ok = await update(s => damageCombatant(s, c.id, amount))
    if (!ok) return false
    if (spell && (c.maxHp <= 0 || remainingHp > 0)) {
      await promptConcentrationSave(c, spell, amount)
    }
    return true
  }

  const handleHeal = async (c: Combatant, amount: number): Promise<boolean> => {
    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, (v, s) => heal(v, s?.hp?.max ?? null, amount))
        return next !== null
      }
    }
    return update(s => healCombatant(s, c.id, amount))
  }

  /** A timer on something that has ended has nothing left to time. */
  const dropTimersOf = async (c: Combatant, what: string): Promise<void> => {
    if (c.timers.some(t => sameName(t.what, what))) await update(s => dropTimers(s, c.id, { what }))
  }

  const handleToggleCondition = async (c: Combatant, condition: string): Promise<void> => {
    const what = conditionLabel(condition.trim().toLowerCase())
    const ending = statusById.get(c.id)?.conditions.some(x => sameName(x, condition)) ?? false
    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, v => toggleCondition(v, condition))
        if (next && ending) await dropTimersOf(c, what)
        return
      }
    }
    await update(s => {
      const next = toggleCombatantCondition(s, c.id, condition)
      return ending ? dropTimers(next, c.id, { what }) : next
    })
  }

  const handleSetConcentration = async (c: Combatant, spell: string | null): Promise<boolean> => {
    const was = statusById.get(c.id)?.concentration ?? null
    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, (v, s) =>
          spell === null ? endConcentration(v) : setConcentration(v, spell, s?.hp?.max ?? null),
        )
        if (next && spell === null && was) await dropTimersOf(c, was)
        // Refused inside the write, the spell typed stays in its box.
        return next !== null && (spell === null || next.concentration === spell.trim())
      }
    }
    return update(s => {
      const next = setCombatantConcentration(s, c.id, spell)
      return spell === null && was ? dropTimers(next, c.id, { what: was }) : next
    })
  }

  /** Time is up and the GM says so: the condition or the spell ends, and its timer with it. */
  const endTimed = async (c: Combatant, timer: EncounterTimer): Promise<void> => {
    const status = statusById.get(c.id)
    const condition = status?.conditions.find(x => sameName(conditionLabel(x.trim().toLowerCase()), timer.what))
    if (condition) await handleToggleCondition(c, condition)
    else if (status?.concentration && sameName(status.concentration, timer.what)) await handleSetConcentration(c, null)
    else await update(s => dropTimers(s, c.id, { timer: timer.id }))
  }

  const handleLoadPreset = async (preset: EncounterPreset): Promise<void> => {
    if (busy) return
    setLoadingPreset(true)
    try {
      const incoming: Combatant[] = []
      for (const foe of preset.combatants) {
        const notePath = foe.monsterId ? monsterById.get(foe.monsterId)?.path : undefined
        // A preset holds the line-up only; what the monster can do is its note's.
        const detail = foe.monsterId ? await compendium.monsters.detail(foe.monsterId) : null
        const initiative = await rollInit({
          name: foe.name,
          modifier: foe.dexMod,
          notePath,
          monsterId: foe.monsterId,
        })
        incoming.push(
          makeCombatant({
            name: foe.name,
            kind: foe.kind,
            monsterId: foe.monsterId,
            scaledCr: foe.scaledCr,
            dexMod: foe.dexMod,
            hp: foe.maxHp,
            maxHp: foe.maxHp,
            ac: foe.ac,
            initiative,
            legendary: legendaryOf(detail?.fence ?? null),
          }),
        )
      }
      setConcCheck(null)
      await update(s => loadPresetIntoEncounter(s, incoming))
    } finally {
      setLoadingPreset(false)
    }
  }

  const acting = encounter.started ? (combatants[encounter.turnIndex] ?? null) : null
  const shown = combatants.find(c => c.id === lookingAt) ?? acting ?? combatants[0] ?? null
  const shownStatus = shown ? (statusById.get(shown.id) ?? resolveCombatantStatus(shown, null, null)) : null
  const standing = combatants.filter(c => !(statusById.get(c.id)?.down ?? (c.maxHp > 0 && c.hp <= 0))).length
  const levels = entries.map(e => e.sheet?.level).filter((l): l is number => typeof l === 'number' && l > 0)
  const xp = spentXp(encounterGroups(combatants, monsters))
  const b = budgets(levels)
  const priced =
    xp === 0 || levels.length === 0
      ? null
      : `${xp.toLocaleString('en-US')} XP · ${xp > b.high ? 'above High' : xp >= b.moderate ? 'Moderate–High' : xp >= b.low ? 'Low–Moderate' : 'below Low'}`
  const upNext = encounter.started
    ? [1, 2]
        .map(k => combatants[(encounter.turnIndex + k) % Math.max(1, combatants.length)])
        .filter((c, i, all) => c && c !== acting && all.indexOf(c) === i)
    : []
  const nextName =
    encounter.started && combatants.length > 1
      ? combatants[(encounter.turnIndex + 1) % combatants.length]?.name
      : null

  // Only show the concentration prompt while that combatant is still in the fight and still concentrating on that spell.
  const activeCheck =
    concCheck &&
    combatants.some(
      c => c.id === concCheck.combatantId && (statusById.get(c.id)?.concentration ?? c.concentration) === concCheck.spell,
    )
      ? concCheck
      : null
  const activeCheckCombatant = activeCheck ? (combatants.find(c => c.id === activeCheck.combatantId) ?? null) : null
  const savableFoes = presetCombatantsFromEncounter(combatants)

  const controls = encounter.started ? (
    <>
      <button
        type="button"
        className="bst-plain bst-btn-secondary"
        disabled={busy}
        onClick={() => {
          void update(rewindTurn)
        }}
      >
        <Icon name="chevron-left" /> Back
      </button>
      <button
        type="button"
        className="bst-plain bst-btn-primary bst-btn-primary--orange bst-enc-next"
        disabled={busy}
        onClick={() => {
          void update(advanceTurn)
        }}
      >
        Next turn{nextName && !narrow ? ` → ${nextName}` : ''} <Icon name="chevron-right" />
      </button>
      <button
        type="button"
        className="bst-plain bst-btn-danger"
        disabled={busy}
        onClick={() => {
          setConcCheck(null)
          void update(endEncounter)
        }}
      >
        End
      </button>
    </>
  ) : (
    <button
      type="button"
      className="bst-plain bst-btn-primary bst-btn-primary--orange"
      disabled={busy || combatants.length === 0}
      onClick={() => {
        void update(startEncounter)
      }}
    >
      <Icon name="swords" /> Roll for initiative
    </button>
  )

  const adders = (
    <EncounterAdders
      narrow={narrow}
      busy={busy}
      canAddParty={entries.length > 0}
      monsters={monsters}
      onParty={surprised => {
        addParty(surprised).catch(couldNotRoll('the party'))
      }}
      onName={(name, surprised) => {
        void update(s => addToEncounter(s, [{ name, kind: 'other', surprised }]))
      }}
      onMonster={(m, surprised) => {
        addMonster(m, null, surprised).catch(couldNotRoll(m.name))
      }}
    />
  )

  return (
    <div ref={paneRef} className="bst">
      <header className={narrow ? 'bst-header bst-header--narrow' : 'bst-header'}>
        <div className="bst-titles bst-titles--center">
          <h1 className="bst-title">Encounter</h1>
          {encounter.started && <span className="bst-roundpill">Round {encounter.round}</span>}
          {combatants.length > 0 && (
            <span className="bst-count">{`${standing} of ${combatants.length} standing${priced ? ` · ${priced}` : ''}`}</span>
          )}
        </div>
        {!narrow && <span className="bst-spacer" />}
        <div className={narrow ? 'bst-party-actions bst-party-actions--narrow' : 'bst-party-actions'}>{controls}</div>
      </header>

      <div className="bst-body">
        <div className={narrow ? 'my-dnd-vault__scroll bst-enc-main bst-enc-main--narrow' : 'my-dnd-vault__scroll bst-enc-main'}>
          <EncounterPresets
            presets={presets}
            loading={presetsLoading}
            error={presetsError}
            busy={busy}
            canSave={savableFoes.length > 0}
            encounterStarted={encounter.started}
            asked={askedPreset ? { id: askedPreset, visit: location.key } : null}
            onSave={presetName => savePreset(presetName, savableFoes)}
            onLoad={handleLoadPreset}
            onDelete={removePreset}
          />

          <TimersUp
            encounter={encounter}
            busy={busy}
            onEnd={(c, timer) => void endTimed(c, timer)}
            onKeep={(c, timer) => {
              void update(s => dropTimers(s, c.id, { timer: timer.id }))
            }}
          />

          {activeCheck && activeCheckCombatant && (
            <ConcentrationPrompt
              check={activeCheck}
              busy={busy}
              onKept={() => setConcCheck(null)}
              onLost={() => {
                setConcCheck(null)
                void handleSetConcentration(activeCheckCombatant, null)
              }}
            />
          )}

          {error ? <ReadFailed error={error} canvas /> : null}
          {rosterError ? <ReadFailed error={rosterError} canvas /> : null}
          {loading && error ? null : loading ? (
            <p className="bst-empty">Reading the encounter…</p>
          ) : combatants.length === 0 ? (
            <p className="bst-empty">
              <strong>Nothing in the encounter</strong>
              Add the party, search the bestiary, type a name, or load a preset.
            </p>
          ) : (
            <>
              {!narrow && (
                <div aria-hidden="true" className="bst-enc-cols">
                  <span>INIT</span>
                  <span>COMBATANT</span>
                  <span>AC</span>
                  <span>HIT POINTS</span>
                  <span />
                </div>
              )}
              <ol aria-label="Turn order" className="bst-enc-list">
                {combatants.map((c, i) => (
                  <EncounterRow
                    key={c.id}
                    c={c}
                    encounter={encounter}
                    status={statusById.get(c.id) ?? resolveCombatantStatus(c, null, null)}
                    acting={encounter.started && i === encounter.turnIndex}
                    looking={shown?.id === c.id}
                    narrow={narrow}
                    busy={busy}
                    vitalsLoading={vitalsLoading}
                    conditionNotes={conditionNotes}
                    allConditions={allConditions}
                    onLook={() => setLookingAt(c.id === lookingAt ? null : c.id)}
                    onInit={value => {
                      void update(s => setInitiative(s, c.id, value))
                    }}
                    onRoll={() => {
                      rollAgain(c).catch(couldNotRoll(c.name))
                    }}
                    onSwap={otherId => {
                      void update(s => swapInitiative(s, c.id, otherId))
                    }}
                    onSurprised={surprised => {
                      void update(s => setSurprised(s, c.id, surprised))
                    }}
                    onHpSet={hp => handleHpSet(c, hp)}
                    onDamage={(amount, critical) => handleDamage(c, amount, critical)}
                    onHeal={amount => handleHeal(c, amount)}
                    onToggleCondition={cond => void handleToggleCondition(c, cond)}
                    onSetConcentration={spell => handleSetConcentration(c, spell)}
                    onAddTimer={timer => update(s => addTimer(s, c.id, timer))}
                    onRemoveTimer={id => {
                      void update(s => dropTimers(s, c.id, { timer: id }))
                    }}
                    onLegendary={change => {
                      void update(s => changeLegendary(s, c.id, change))
                    }}
                    onRemove={() => {
                      void update(s => removeFromEncounter(s, c.id))
                    }}
                  />
                ))}
              </ol>
              <PartyCheckPanel combatants={combatants} entries={entries} monsterRows={monsters} statusById={statusById} />
            </>
          )}
          {!narrow && adders}
          <div className="bst-party-log">
            <RollLog />
          </div>
        </div>

        {!narrow && shown && shownStatus && (
          <aside aria-label={shown.name} className="bst-detail bst-enc-aside">
            <span className={shown === acting ? 'bst-enc-now bst-enc-now--acting' : 'bst-enc-now'}>
              {shown === acting ? 'ACTING NOW' : encounter.started ? 'LOOKING AT' : 'FIRST IN THE ORDER'}
            </span>
            <EncounterAside
              c={shown}
              status={shownStatus}
              onSheet={path => link(sheetPath(path))}
              onAddAnother={(monster, scaledCr) => addMonster(monster, scaledCr)}
              onRescale={(id, monster, scaledCr, scaledFence) => {
                const dexMod = monsterInitiative(scaledFence).mod
                void update(s =>
                  rescaleCombatant(s, id, {
                    scaledCr,
                    name: scaledCr !== null ? scaledMonsterName(monster.name, scaledCr) : monster.name,
                    maxHp: statblockHp(scaledFence?.hp),
                    ac: statblockAc(scaledFence?.ac),
                    dexMod,
                  }),
                )
              }}
              onClose={() => setLookingAt(null)}
              count={shown.monsterId ? combatants.filter(x => x.monsterId === shown.monsterId).length : 0}
              busy={busy}
            />
            {upNext.length > 0 && (
              <section aria-label="Up next" className="bst-enc-next-list">
                <h3 className="bst-section-title">Up next</h3>
                {upNext.map(c => {
                  const st = statusById.get(c.id)
                  const maxHp = st?.maxHp ?? c.maxHp
                  const hp = st?.hp ?? c.hp
                  return (
                    <span key={c.id} className="bst-glance bst-enc-upnext">
                      <span>{c.name}</span>
                      <span className="bst-mono bst-muted">{maxHp > 0 ? `${hp}/${maxHp}` : ''}</span>
                    </span>
                  )
                })}
              </section>
            )}
          </aside>
        )}
      </div>
      {narrow && <footer className="bst-bfoot">{adders}</footer>}
    </div>
  )
}
