// The GM's Encounter page, at /gm/encounter: the initiative order and the
// active monster's stat block.

import { useMemo, useState } from 'react'
import { makeCombatant } from '@vault/derive/combatant.js'
import { fmtMod } from '@vault/derive/dnd5e.js'

import { budgets, encounterGroups, initiativeMod, spentXp } from '../../catalogs'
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
  scaledMonsterName,
  scaleStatblock,
  STANDARD_CONDITIONS,
} from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { Rollable, RollLog, useRoll } from '../../dice/host'
import { sheetPath } from '../../platform'
import { Icon, useCatalogRows, useElementWidth, usePlatform, useRouteLink } from '../../platform/host'
import { monsterConSaveMod, resolveCombatantStatus, setPcVitalsHp } from '../model/encounterStatus'
import {
  addToEncounter,
  advanceTurn,
  damageCombatant,
  endEncounter,
  healCombatant,
  removeFromEncounter,
  rescaleCombatant,
  rewindTurn,
  setCombatantConcentration,
  setCombatantHp,
  setInitiative,
  startEncounter,
  toggleCombatantCondition,
  type Combatant,
} from '../store/encounter'
import {
  loadPresetIntoEncounter,
  presetCombatantsFromEncounter,
  type EncounterPreset,
} from '../store/encounterPresets'
import { EncounterAside } from './EncounterAside'
import { EncounterPresets } from './EncounterPresets'
import { EncounterRow } from './EncounterRow'
import { useAddMonster } from './hooks/useAddMonster'
import { useEncounter, useEncounterPresets, useEncounterVitals } from './hooks/useGm'
import { NoCampaign } from './NoCampaign'
import { PartyCheckPanel } from './PartyCheckPanel'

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

interface ConcentrationCheck {
  combatantId: string
  name: string
  spell: string
  dc: number
  conSaveMod: number | null
  notePath: string | null
}

export default function GmEncounterPage() {
  const { activeCampaignId } = usePlatform()
  const { encounter, loading, busy: encBusy, update } = useEncounter()
  const {
    presets,
    loading: presetsLoading,
    busy: presetsBusy,
    savePreset,
    removePreset,
  } = useEncounterPresets()
  const { entries } = useRoster()
  const {
    byPath: pcVitals,
    loading: vitalsLoading,
    busy: vitalsBusy,
    mutate: mutatePcVitals,
  } = useEncounterVitals(entries)
  const compendium = useCompendium()
  const link = useRouteLink()
  const roll = useRoll()
  const monsters = useCatalogRows(() => compendium.monsters.list())
  const conditionRows = useCatalogRows(() => compendium.conditions.list(), compendium.conditions)
  const conditionNotes = useMemo(() => conditionsByName(conditionRows), [conditionRows])
  const allConditions = useMemo(
    () => [...new Set([...STANDARD_CONDITIONS, ...conditionNotes.keys()])].sort(),
    [conditionNotes],
  )
  const [name, setName] = useState('')
  const [monsterQuery, setMonsterQuery] = useState('')
  const [lookingAt, setLookingAt] = useState<string | null>(null)
  const [concCheck, setConcCheck] = useState<ConcentrationCheck | null>(null)
  const [loadingPreset, setLoadingPreset] = useState(false)
  const addMonster = useAddMonster(t => {
    void update(t)
  })
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH

  const busy = encBusy || presetsBusy || vitalsBusy || loadingPreset

  /**
   * One combatant's initiative, rolled in the scene.
   *
   * Returns `null` when there is no host to roll with, and every caller treats
   * that as "leave it alone" rather than as a zero — an initiative of 0 is a
   * real value a GM might type, so writing one as a failure mode would be
   * indistinguishable from a decision.
   */
  const rollInit = async (who: string, modifier: number, notePath?: string): Promise<number | null> => {
    const outcome = await roll(
      fmtMod(modifier),
      `${who} — Initiative`,
      { name: who, notePath },
      undefined,
      'initiative',
    )
    return outcome ? outcome.total : null
  }

  const entryByPath = useMemo(() => new Map(entries.map(e => [e.path, e])), [entries])
  const monsterById = useMemo(() => new Map(monsters.map(m => [m.id, m])), [monsters])

  const combatants = encounter.combatants
  const statusById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveCombatantStatus>>()
    for (const c of combatants) {
      const entry = c.characterId ? entryByPath.get(c.characterId) : null
      const v = entry ? pcVitals[entry.path] : null
      map.set(c.id, resolveCombatantStatus(c, entry, v))
    }
    return map
  }, [combatants, entryByPath, pcVitals])

  if (!activeCampaignId) return <NoCampaign what="an encounter" />

  const matches =
    monsterQuery.trim().length < 2
      ? []
      : monsters.filter(m => m.name.toLowerCase().includes(monsterQuery.trim().toLowerCase())).slice(0, 8)

  const addParty = async (): Promise<void> => {
    const party = entries.filter(e => e.sheet)
    // Sequential, not `Promise.all`: each roll is one `rollDice` into the scene.
    const rolled: (number | null)[] = []
    for (const e of party) {
      rolled.push(await rollInit(e.name, e.sheet?.initiative ?? 0, e.path))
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
        })),
      ),
    )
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

  const handleDamage = async (c: Combatant, amount: number): Promise<boolean> => {
    const status = statusById.get(c.id)
    const spell = status?.concentration ?? c.concentration

    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, (v, s) => takeDamage(v, s?.hp?.max ?? status?.maxHp ?? null, amount))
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
        const next = await mutatePcVitals(entry, v => heal(v, amount))
        return next !== null
      }
    }
    return update(s => healCombatant(s, c.id, amount))
  }

  const handleToggleCondition = (c: Combatant, condition: string) => {
    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        void mutatePcVitals(entry, v => toggleCondition(v, condition))
        return
      }
    }
    void update(s => toggleCombatantCondition(s, c.id, condition))
  }

  const handleSetConcentration = async (c: Combatant, spell: string | null): Promise<boolean> => {
    if (c.kind === 'pc' && c.characterId) {
      const entry = entryByPath.get(c.characterId)
      if (entry?.sheet) {
        const next = await mutatePcVitals(entry, v =>
          spell === null ? endConcentration(v) : setConcentration(v, spell),
        )
        return next !== null
      }
    }
    return update(s => setCombatantConcentration(s, c.id, spell))
  }

  const handleLoadPreset = async (preset: EncounterPreset): Promise<void> => {
    if (busy) return
    setLoadingPreset(true)
    try {
      const incoming: Combatant[] = []
      for (const foe of preset.combatants) {
        const notePath = foe.monsterId ? monsterById.get(foe.monsterId)?.path : undefined
        const initiative = await rollInit(foe.name, foe.dexMod, notePath)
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
    <div className={narrow ? 'bst-enc-add bst-enc-add--narrow' : 'bst-enc-add'}>
      <button
        type="button"
        className="bst-plain bst-btn-secondary"
        disabled={busy || entries.length === 0}
        onClick={() => void addParty()}
      >
        + Party
      </button>
      <input
        type="text"
        value={name}
        placeholder="Add by name…"
        aria-label="Combatant name"
        className="bst-input"
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || name.trim() === '') return
          void update(s => addToEncounter(s, [{ name: name.trim(), kind: 'other' }]))
          setName('')
        }}
      />
      <input
        type="search"
        value={monsterQuery}
        placeholder="Add from the bestiary… (rolls in Atlas)"
        aria-label="Bestiary search"
        className="bst-input"
        onChange={e => setMonsterQuery(e.target.value)}
      />
      {matches.length > 0 && (
        <div className="bst-enc-matches">
          {matches.map(m => (
            <button
              key={m.id}
              type="button"
              className="bst-plain bst-pill"
              disabled={busy}
              onClick={() => {
                void addMonster(m)
                setMonsterQuery('')
              }}
            >
              + {m.name}
            </button>
          ))}
        </div>
      )}
    </div>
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
            busy={busy}
            canSave={savableFoes.length > 0}
            encounterStarted={encounter.started}
            onSave={presetName => savePreset(presetName, savableFoes)}
            onLoad={handleLoadPreset}
            onDelete={removePreset}
          />

          {activeCheck && activeCheckCombatant && (
            <div role="alert" className="bst-enc-conc-alert">
              <span className="bst-enc-conc-alert-text">
                <strong>{activeCheck.name}</strong> — keep concentrating on <strong>{activeCheck.spell}</strong>:
                Constitution save, DC <span className="bst-mono">{activeCheck.dc}</span>
              </span>
              {activeCheck.conSaveMod !== null && (
                <Rollable
                  value={fmtMod(activeCheck.conSaveMod)}
                  label={`${activeCheck.name} — Concentration save`}
                  character={{ name: activeCheck.name, notePath: activeCheck.notePath ?? undefined }}
                  rollType="save"
                  target={{ kind: 'save', ability: 'CON', concentration: true }}
                  what="this concentration save"
                  className="bst-roll"
                />
              )}
              <span className="bst-enc-conc-alert-acts">
                <button
                  type="button"
                  className="bst-plain bst-btn-secondary bst-btn-sm"
                  onClick={() => setConcCheck(null)}
                >
                  Kept it
                </button>
                <button
                  type="button"
                  className="bst-plain bst-btn-danger bst-btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setConcCheck(null)
                    void handleSetConcentration(activeCheckCombatant, null)
                  }}
                >
                  Lost it
                </button>
              </span>
            </div>
          )}

          {loading ? (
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
                    onRoll={() =>
                      void rollInit(c.name, c.dexMod, c.characterId ?? undefined).then(total => {
                        if (total !== null) void update(s => setInitiative(s, c.id, total))
                      })
                    }
                    onHpSet={hp => handleHpSet(c, hp)}
                    onDamage={amount => handleDamage(c, amount)}
                    onHeal={amount => handleHeal(c, amount)}
                    onToggleCondition={cond => handleToggleCondition(c, cond)}
                    onSetConcentration={spell => handleSetConcentration(c, spell)}
                    onRemove={() => {
                      void update(s => removeFromEncounter(s, c.id))
                    }}
                  />
                ))}
              </ol>
              <PartyCheckPanel combatants={combatants} monsterRows={monsters} statusById={statusById} />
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
                const hp = Number(scaledFence?.hp)
                const ac = Number(scaledFence?.ac)
                const dexMod = initiativeMod(scaledFence?.initiative)
                void update(s =>
                  rescaleCombatant(s, id, {
                    scaledCr,
                    name: scaledCr !== null ? scaledMonsterName(monster.name, scaledCr) : monster.name,
                    maxHp: Number.isFinite(hp) && hp > 0 ? hp : null,
                    ac: Number.isFinite(ac) ? ac : null,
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
