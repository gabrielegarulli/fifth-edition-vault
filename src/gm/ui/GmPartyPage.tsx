// The GM's Party page, at /gm/party: every character's vitals at a glance.

import { useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'
import { xpForLevel, xpProgressForLevel } from '@vault/derive/xpTable.js'

import { budgets, encounterGroups, partyLabel, spentXp, type Difficulty } from '../../catalogs'
import { conditionsByName, type ConditionRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import type { RosterEntry } from '../../characterModel'
import {
  deathCauseLabel,
  projectVitals,
  type ProjectedVitals,
  fmtMod,
  restRecovery,
  shortRestPlan,
  addXp,
  longRest,
  setExhaustion,
  shortRest,
  type Vitals,
} from '../../characterModel'
import {
  useElementWidth,
  useCatalogRows,
  useVaultGeneration,
  openNote,
  useObsidian,
  useRouteLink,
  ReadFailed,
} from '../../platform/host'
import { catalogRowPath, nameKey, reasonOf, reported } from '../../platform'
import { PARTY_WIDE_WIDTH } from '../model/partyLayout'
import { readPartyVitals, useEncounter, without, type PartyVitals } from './hooks/useGm'
import { EMPTY_BOX, HpControls, type Apply, type HpBox, type HpBoxProps } from './PartyHpControls'
import { ExhaustionStepper, useRoster, useCharacters, PartyInitiativeButton } from '../../characters/host'
import { sheetPath } from '../../platform'
import { Rollable, RollLog } from '../../dice/host'

/**
 * The party at a glance, at `/gm/party` — the "Party · vitals board" of the
 * all-sections canvas, as drawn (MYDND-90).
 *
 * `useParty()` is the web app's "single answer to who is at the table", and the
 * equivalent here is `useRoster()` — every note carrying `vc_ddb_id`, because a
 * character is identified by frontmatter and not by a folder.
 *
 * **It reads every character's vitals, which the roster does not.** The roster
 * composes them onto `sheet.hp` for display; this page needs the hit dice, the
 * death saves, the conditions and the XP as well, so it reads the fences
 * itself — one read per character, which is affordable because a party is five
 * notes. **And it writes them**, since MYDND-90: damage, healing, temporary hit
 * points, the party's rests and an XP award go through the same `characters/store/vitals`
 * transforms the sheet's buttons do, one `mutate` (one file write) per
 * character, and the page shows what each write returned.
 *
 * Beside the rows, the encounter budget: the party's Low / Moderate / High from
 * `@vault/derive/encounterBudget.js` (VAULT-255), and what the encounter note
 * holds against it.
 *
 * **There are no secrets here.** `publicCombatant()` exists in
 * `@vault/derive/combatant.js` to strip a monster's hit points before players
 * see them; with one seat there is nobody to hide anything from, so the GM view
 * is the only view. That is the single-player decision, not an oversight.
 */

/**
 * Below this the rows stack and the budget moves under them (the narrow board).
 * It is the wide board's fixed grid summed, not a guess (MYDND-360).
 */
const WIDE_WIDTH = PARTY_WIDE_WIDTH
/** A rest or an award some of the party did not get, to be finished for them alone. */
interface Owed {
  /** `Long rest`, `300 XP each`: what the banner calls it. */
  what: string
  targets: RosterEntry[]
  transform: (v: Vitals, s: RosterEntry['sheet']) => Vitals
  reason: string
}
const namesOf = (targets: readonly RosterEntry[]): string => targets.map(e => e.name).join(', ')

const DIFFICULTY_LABEL: Record<Difficulty, string> = { low: 'Low', moderate: 'Moderate', high: 'High' }

export default function GmPartyPage() {
  const link = useRouteLink()
  const { vitals: vitalsStore } = useCharacters()
  const { entries, loading, error } = useRoster()
  const generation = useVaultGeneration({ match: path => entries.some(e => e.path === path) })
  const [vitals, setVitals] = useState<({ key: string } & PartyVitals) | null>(null)
  const [busy, setBusy] = useState(false)
  const [owed, setOwed] = useState<Owed | null>(null)
  // Held here, by note path, because the wide and the narrow board mount
  // different rows: a resize would drop a half-typed amount (MYDND-474).
  const [boxes, setBoxes] = useState<Record<string, HpBox>>({})
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH
  const compendium = useCompendium()
  const conditionRows = useCatalogRows(() => compendium.conditions.list(), compendium.conditions)
  // The same name → note answer as the sheet's chips, 2024 first (MYDND-321).
  const conditionNotes = useMemo(() => conditionsByName(conditionRows), [conditionRows])

  const paths = entries.map(e => e.path).join('|')
  const key = `${paths}:${generation}`

  useEffect(() => {
    if (entries.length === 0) return
    let cancelled = false
    async function run() {
      const read = await readPartyVitals(vitalsStore, entries)
      if (!cancelled) setVitals({ key, ...read })
    }
    void run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` covers `entries`
  }, [key, vitalsStore])

  const ready = entries.length === 0 || vitals?.key === key
  const players = entries.filter(e => e.sheet)
  // A rest or an award leaves out a character whose vitals could not be read, and says so.
  const awake = players.filter(e => !vitals?.errors[e.path])
  const leftOut = awake.length < players.length ? ` Not ${players.filter(e => !awake.includes(e)).map(e => e.name).join(' or ')}, who could not be read.` : ''
  const levels = players.map(e => e.sheet!.level).filter((l): l is number => typeof l === 'number' && l > 0)

  /**
   * One transform, one write per character, in turn; the page shows what came
   * back. A failure stops nobody else, and who it was is answered: pressing the
   * button again would give everyone else theirs twice (MYDND-507).
   */
  async function write(targets: RosterEntry[], transform: Owed['transform']): Promise<{ failed: RosterEntry[]; reason: string }> {
    const failed: RosterEntry[] = []
    let reason = ''
    setBusy(true)
    for (const entry of targets) {
      try {
        const next = await vitalsStore.mutate(entry.path, (v, s) => transform(v, s ?? entry.sheet))
        setVitals(prev => (prev ? { key: prev.key, byPath: { ...prev.byPath, [entry.path]: next }, errors: without(prev.errors, entry.path) } : prev))
      } catch (error) {
        // Surfaced, never swallowed — `parseNote` refuses frontmatter it would overwrite.
        failed.push(entry)
        reason ||= reasonOf(error)
        new Notice(reported('XKD5UA', `Could not update ${entry.name}: ${reasonOf(error)}`, error))
      }
    }
    setBusy(false)
    return { failed, reason }
  }

  /** One row's own button. Answers whether it was written. */
  const apply: Apply = async (targets, transform) => {
    if (busy || targets.length === 0) return false
    return (await write(targets, transform)).failed.length === 0
  }

  /** A rest or an award, for everyone or for whoever is still owed it. */
  async function give(what: string, targets: RosterEntry[], transform: Owed['transform'], done: string): Promise<void> {
    if (busy || targets.length === 0) return
    const { failed, reason } = await write(targets, transform)
    setOwed(failed.length > 0 ? { what, targets: failed, transform, reason } : null)
    if (failed.length === 0) new Notice(done)
  }

  const boxOf = (path: string): HpBoxProps => ({
    box: boxes[path] ?? EMPTY_BOX,
    onBox: change => setBoxes(prev => ({ ...prev, [path]: change(prev[path] ?? EMPTY_BOX) })),
  })

  const rows = players.map(entry => ({
    entry,
    projected: vitals?.byPath[entry.path] ? projectVitals(entry.sheet, vitals.byPath[entry.path]) : null,
    unread: vitals?.errors[entry.path] ?? null,
  }))
  const unreadable = entries.filter(e => !e.sheet)

  return (
    <div ref={paneRef} className="bst">
      <header className={narrow ? 'bst-header bst-header--narrow' : 'bst-header'}>
        <div className="bst-titles">
          <h1 className="bst-title">Party</h1>
          <span className="bst-count">{entries.length === 0 ? 'No characters' : partyLabel(levels)}</span>
        </div>
        {!narrow && <span className="bst-spacer" />}
        {players.length > 0 && (
          <div className={narrow ? 'bst-party-actions bst-party-actions--narrow' : 'bst-party-actions'}>
            <button
              type="button"
              className="bst-plain bst-btn-secondary"
              disabled={busy || owed !== null}
              onClick={() => void give('Short rest', awake, (v, s) => shortRest(v, shortRestPlan(s)), `Short rest taken by the party.${leftOut}`)}
            >
              Short rest
            </button>
            <ConfirmButton
              label="Long rest"
              confirm="Long rest everyone?"
              disabled={busy || owed !== null}
              onConfirm={() => void give('Long rest', awake, (v, s) => longRest(v, restRecovery(s, 'long_rest')), `Long rest taken by the party.${leftOut}`)}
            />
            <XpAwardButton
              disabled={busy || owed !== null}
              onAward={xp => void give(`${xp.toLocaleString('en-US')} XP`, awake, v => addXp(v, xp), `Awarded ${xp.toLocaleString('en-US')} XP each.${leftOut}`)}
            />
            <PartyInitiativeButton entries={entries} />
          </div>
        )}
        {!narrow && (
          <button type="button" className="bst-plain bst-link" {...link('/gm/encounter')}>
            Encounter →
          </button>
        )}
      </header>

      <div className="bst-body bst-party-body">
        <div className={narrow ? 'my-dnd-vault__scroll' : 'my-dnd-vault__scroll bst-party-main'}>
          {error ? <ReadFailed error={error} canvas /> : null}
          {owed && (
            <div role="alert" className="bst-party-actions">
              <p className="bst-note bst-note--warn">
                {owed.what} not written for {namesOf(owed.targets)}: {owed.reason}
              </p>
              <button
                type="button"
                className="bst-plain bst-btn-secondary"
                disabled={busy}
                onClick={() => void give(owed.what, owed.targets, owed.transform, `${owed.what} written for ${namesOf(owed.targets)}.`)}
              >
                Try again for {namesOf(owed.targets)}
              </button>
              <button type="button" className="bst-plain bst-link" disabled={busy} onClick={() => setOwed(null)}>
                Leave it
              </button>
            </div>
          )}
          {error && entries.length === 0 ? null : loading && entries.length === 0 ? (
            <p className="bst-empty">Reading the vault…</p>
          ) : entries.length === 0 ? (
            <p className="bst-empty">
              <strong>No characters</strong>
              No character notes in this vault. Import one from D&amp;D Beyond on the Characters page.
            </p>
          ) : (
            <>
              {rows.map(({ entry, projected, unread }) =>
                narrow ? (
                  <NarrowRow key={entry.path} entry={entry} projected={projected} unread={unread} busy={busy} apply={apply} hpBox={boxOf(entry.path)} />
                ) : (
                  <PartyRow
                    key={entry.path}
                    entry={entry}
                    projected={projected}
                    unread={unread}
                    ready={ready}
                    busy={busy}
                    apply={apply}
                    hpBox={boxOf(entry.path)}
                    conditionNotes={conditionNotes}
                  />
                ),
              )}
              {unreadable.map(entry => (
                // Listed rather than hidden, with the reason — the roster's own
                // rule. A character that needs fixing must not be invisible on
                // the page the GM runs the table from.
                <article key={entry.path} aria-label={entry.name} className="bst-prow bst-prow--broken">
                  <strong>{entry.name}</strong>
                  <span className="bst-note">no readable sheet ({entry.error})</span>
                </article>
              ))}
              {narrow && <Budget levels={levels} rows={rows} narrow />}
              <div className="bst-party-log">
                <RollLog />
              </div>
            </>
          )}
        </div>
        {!narrow && players.length > 0 && (
          <aside aria-label="Encounter budget" className="my-dnd-vault__scroll bst-party-aside">
            <Budget levels={levels} rows={rows} />
          </aside>
        )}
      </div>
    </div>
  )
}

/** The HP bar's tone — the roster's: teal at full, orange hurt, rose at half or below. */
const toneOf = (current: number, max: number | null): 'full' | 'hurt' | 'low' =>
  max === null || max <= 0 ? 'full' : current / max <= 0.5 ? 'low' : current < max ? 'hurt' : 'full'

function HpBar({ entry, projected }: { entry: RosterEntry; projected: ProjectedVitals }) {
  const { current, max, temp } = projected.hp
  const total = Math.max(1, (max ?? current) + temp)
  const tone = toneOf(current, max)
  return (
    <span role="img" aria-label={`${entry.name}: ${current} of ${max ?? '?'} hit points${temp > 0 ? `, ${temp} temporary` : ''}`} className="bst-hp-bar bst-hp-bar--tall">
      <span className={`bst-hp-fill bst-hp-fill--${tone}`} style={{ width: `${(current / total) * 100}%` }} />
      {temp > 0 && <span className="bst-hp-fill bst-hp-fill--temp" style={{ width: `${(temp / total) * 100}%` }} />}
    </span>
  )
}

/**
 * A character's downed state and conditions. A condition with a note opens
 * `/conditions` on it (MYDND-321), with Back to this page; one without, a
 * homebrew name nobody wrote up, stays a plain chip rather than a link to
 * nothing.
 */
function Chips({ projected, notes }: { projected: ProjectedVitals; notes: ReadonlyMap<string, ConditionRow> }) {
  const link = useRouteLink()
  return (
    <span className="bst-pchips">
      {projected.down && (
        <span className="bst-pchip bst-pchip--down">
          {projected.dead
            ? projected.deathCause
              ? `Dead (${deathCauseLabel(projected.deathCause)})`
              : 'Dead'
            : projected.stable
              ? 'Stable'
              : 'Dying'}{' '}
          · {projected.deathSaves.successes}✓ {projected.deathSaves.failures}✗
        </span>
      )}
      {projected.conditions.map(c => {
        const note = notes.get(nameKey(c))
        return note ? (
          <button
            key={c}
            type="button"
            className="bst-plain bst-pchip bst-pchip--link"
            aria-label={`${c}, open in Conditions`}
            title={`${c}: open in Conditions`}
            {...link(catalogRowPath('/conditions', note.id), { back: 'Party' })}
          >
            {c}
          </button>
        ) : (
          <span key={c} className="bst-pchip">
            {c}
          </span>
        )
      })}
    </span>
  )
}

function PartyRow({
  entry,
  projected,
  unread,
  ready,
  busy,
  apply,
  hpBox,
  conditionNotes,
}: {
  entry: RosterEntry
  projected: ProjectedVitals | null
  /** Why its vitals could not be read: no numbers and no controls then. */
  unread: string | null
  ready: boolean
  busy: boolean
  apply: Apply
  hpBox: HpBoxProps
  conditionNotes: ReadonlyMap<string, ConditionRow>
}) {
  const app = useObsidian()
  const link = useRouteLink()
  const sheet = entry.sheet!
  const character = { name: sheet.name, notePath: entry.path }
  const level = typeof sheet.level === 'number' ? sheet.level : 0
  const xp = projected?.xp ?? null
  const tone = projected ? toneOf(projected.hp.current, projected.hp.max) : 'full'

  return (
    <article aria-label={entry.name} className={tone === 'low' ? 'bst-prow bst-prow--low' : 'bst-prow'}>
      <div className="bst-prow-who">
        <span aria-hidden="true" className="bst-token bst-roster-token bst-token--lg44">
          {entry.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="bst-ccard-names">
          <button type="button" className="bst-plain bst-ccard-name" {...link(sheetPath(entry.path))}>
            {entry.name}
          </button>
          <span className="bst-ccard-line">{sheet.classes}</span>
        </span>
      </div>

      {projected ? (
        <>
          <div className="bst-prow-hp">
            <span className="bst-hp-head">
              <span>HIT POINTS</span>
              <span className={`bst-hp-value bst-hp-value--${tone} bst-prow-hpv`}>
                {`${projected.hp.current}${projected.hp.max === null ? '' : ` / ${projected.hp.max}`}${projected.hp.temp > 0 ? ` +${projected.hp.temp}` : ''}`}
              </span>
            </span>
            <HpBar entry={entry} projected={projected} />
            <HpControls entry={entry} busy={busy} apply={apply} hpBox={hpBox} dying={projected.down && !projected.dead} />
          </div>

          <dl className="bst-ptiles">
            <Tile label="PERC" value={sheet.passives?.perception} />
            <Tile label="INSIGHT" value={sheet.passives?.insight} />
            <Tile label="INVEST" value={sheet.passives?.investigation} />
          </dl>

          <div className="bst-prow-more">
            <span className="bst-prow-line">
              AC {typeof sheet.ac === 'number' ? sheet.ac : '—'} · HIT DICE{' '}
              {projected.hitDice.map(h => `${h.remaining}/${h.total}d${h.sides || '?'}`).join(' ') || '—'}
            </span>
            {xp !== null && level > 0 ? (
              <>
                <span className="bst-prow-line">
                  <span>XP</span>
                  <span>
                    {xp.toLocaleString('en-US')}
                    {level < 20 ? ` / ${(xpForLevel(level + 1)).toLocaleString('en-US')}` : ''}
                  </span>
                </span>
                <span className="bst-load-bar">
                  <span className="bst-load-fill bst-xp-fill" style={{ width: `${Math.round((xpProgressForLevel(xp, level)) * 100)}%` }} />
                </span>
              </>
            ) : (
              <span className="bst-prow-line">XP not tracked</span>
            )}
            <Chips projected={projected} notes={conditionNotes} />
            <span className="bst-pchips">
              <ExhaustionStepper
                canvas
                who={entry.name}
                level={projected.exhaustion}
                disabled={busy}
                onChange={n => void apply([entry], v => setExhaustion(v, n))}
              />
            </span>
          </div>

          <div className="bst-prow-acts">
            {typeof sheet.initiative === 'number' && (
              <span className="bst-croll">
                <span className="bst-croll-label">init</span>
                <Rollable value={fmtMod(sheet.initiative)} label={`${entry.name} — Initiative`} character={character} rollType="initiative" className="bst-roll" />
              </span>
            )}
            <button type="button" className="bst-plain bst-link" onClick={() => openNote(app, entry.path)}>
              Open note
            </button>
          </div>
        </>
      ) : (
        <div className="bst-prow-wait">
          {unread ? <ReadFailed error={unread} canvas /> : <p className="bst-note">{ready ? '' : 'Reading vitals…'}</p>}
        </div>
      )}
    </article>
  )
}

function NarrowRow({ entry, projected, unread, busy, apply, hpBox }: { entry: RosterEntry; projected: ProjectedVitals | null; unread: string | null; busy: boolean; apply: Apply; hpBox: HpBoxProps }) {
  const link = useRouteLink()
  const sheet = entry.sheet!
  const tone = projected ? toneOf(projected.hp.current, projected.hp.max) : 'full'
  return (
    <article aria-label={entry.name} className={tone === 'low' ? 'bst-nprow bst-nprow--low' : 'bst-nprow'}>
      <span className="bst-nprow-head">
        <button type="button" className="bst-plain bst-ccard-name bst-nprow-name" {...link(sheetPath(entry.path))}>
          {entry.name}
        </button>
        <span className="bst-row-kind">{sheet.classes}</span>
        <span className="bst-spacer" />
        <span className="bst-mono bst-muted">AC {sheet.ac ?? '—'}</span>
        {projected && <span className={`bst-hp-value bst-hp-value--${tone}`}>{`${projected.hp.current}/${projected.hp.max ?? '?'}`}</span>}
      </span>
      {projected ? (
        <>
          <HpBar entry={entry} projected={projected} />
          <HpControls entry={entry} busy={busy} apply={apply} hpBox={hpBox} dying={projected.down && !projected.dead} compact />
          <span className="bst-pchips">
            <ExhaustionStepper
              canvas
              who={entry.name}
              level={projected.exhaustion}
              disabled={busy}
              onChange={n => void apply([entry], v => setExhaustion(v, n))}
            />
          </span>
          <span className="bst-note">
            {[
              `Perc ${sheet.passives?.perception ?? '—'}`,
              `Insight ${sheet.passives?.insight ?? '—'}`,
              projected.hitDice.length > 0 ? `HD ${projected.hitDice.map(h => `${h.remaining}/${h.total}`).join(' ')}` : null,
              ...projected.conditions,
              projected.hp.temp > 0 ? `+${projected.hp.temp} temp` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </>
      ) : unread ? (
        <ReadFailed error={unread} canvas />
      ) : (
        <span className="bst-note">Reading vitals…</span>
      )}
    </article>
  )
}

/**
 * The aside: the party's budget for each difficulty, what the encounter note
 * holds against it, and the party at a glance.
 */
function Budget({
  levels,
  rows,
  narrow = false,
}: {
  levels: number[]
  rows: Array<{ entry: RosterEntry; projected: ProjectedVitals | null }>
  narrow?: boolean
}) {
  const link = useRouteLink()
  const compendium = useCompendium()
  const monsters = useCatalogRows(() => compendium.monsters.list(), compendium.monsters)
  const { encounter, error } = useEncounter()
  const b = budgets(levels)
  const groups = encounter ? encounterGroups(encounter.combatants, monsters) : []
  const spent = spentXp(groups)
  const standing =
    spent === 0
      ? null
      : spent > b.high
        ? 'Above High'
        : spent >= b.moderate
          ? spent >= b.high
            ? 'High'
            : 'Above Moderate, below High'
          : spent >= b.low
            ? 'Above Low, below Moderate'
            : 'Below Low'
  const projected = rows.map(r => r.projected).filter((p): p is ProjectedVitals => p !== null)
  const down = projected.filter(p => p.down).length
  const low = projected.filter(p => !p.down && p.hp.max !== null && p.hp.current / p.hp.max <= 0.5).length
  const dice = projected.flatMap(p => p.hitDice)
  const lowest = levels.length > 0 ? Math.min(...levels) : 0

  return (
    <div className={narrow ? 'bst-budget bst-budget--narrow' : 'bst-budget'}>
      <section aria-label="Budget" className="bst-col bst-col--gap">
        <h2 className="bst-shelf-title">Encounter budget</h2>
        <span className="bst-note">{partyLabel(levels)}</span>
        {(['low', 'moderate', 'high'] as const).map(d => (
          <div key={d} className="bst-budget-row">
            <span aria-hidden="true" className={`bst-dot bst-dot--${d === 'low' ? 'teal' : d === 'moderate' ? 'orange' : 'rose'}`} />
            <span className="bst-spacer">{DIFFICULTY_LABEL[d]}</span>
            <span className="bst-mono">{b[d].toLocaleString('en-US')} XP</span>
          </div>
        ))}
        {error ? <ReadFailed error={error} canvas /> : null}
        {groups.length > 0 && (
          <div className="bst-budget-now">
            <span className="bst-budget-now-label">Current encounter</span>
            <strong className="bst-mono bst-budget-now-xp">{spent.toLocaleString('en-US')} XP</strong>
            {standing && <span className="bst-note">{standing} · {groups.map(g => `${g.count} ${g.name}`).join(', ')}</span>}
            <button type="button" className="bst-plain bst-link" {...link('/gm/encounter')}>
              Open the tracker →
            </button>
          </div>
        )}
      </section>
      <section aria-label="Party at a glance" className="bst-col">
        <h2 className="bst-label">Party at a glance</h2>
        <Glance label="Down or dying" value={String(down)} />
        <Glance label="At half HP or below" value={String(low)} warn={low > 0} />
        {dice.length > 0 && (
          <Glance label="Hit dice left" value={`${dice.reduce((n, h) => n + h.remaining, 0)} / ${dice.reduce((n, h) => n + h.total, 0)}`} />
        )}
        {lowest > 0 && lowest < 20 && <Glance label={`Level ${lowest + 1} at`} value={`${(xpForLevel(lowest + 1)).toLocaleString('en-US')} XP`} />}
      </section>
    </div>
  )
}

function Glance({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <span className="bst-glance">
      <span>{label}</span>
      <span className={warn ? 'bst-mono bst-glance-warn' : 'bst-mono'}>{value}</span>
    </span>
  )
}

function Tile({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="bst-ctile">
      <dt>{label}</dt>
      <dd>{value ?? '—'}</dd>
    </div>
  )
}

/** A rest for everyone is two clicks: the first asks. */
function ConfirmButton({ label, confirm, disabled, onConfirm }: { label: string; confirm: string; disabled: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" className="bst-plain bst-btn-secondary" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  return (
    <span className="bst-confirm">
      <span className="bst-note">{confirm}</span>
      <button
        type="button"
        className="bst-plain bst-btn-primary bst-btn-sm"
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        Yes
      </button>
      <button type="button" className="bst-plain bst-btn-ghost" onClick={() => setAsking(false)}>
        No
      </button>
    </span>
  )
}

function XpAwardButton({ disabled, onAward }: { disabled: boolean; onAward: (xp: number) => void }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  if (!open) {
    return (
      <button type="button" className="bst-plain bst-btn-secondary" disabled={disabled} onClick={() => setOpen(true)}>
        Award XP…
      </button>
    )
  }
  const n = parseInt(value, 10)
  return (
    <span className="bst-confirm">
      <input
        type="number"
        min={1}
        autoFocus
        aria-label="XP for each character"
        placeholder="XP each"
        value={value}
        onChange={e => setValue(e.target.value)}
        className="bst-input bst-hpctl-input"
      />
      <button
        type="button"
        className="bst-plain bst-btn-primary bst-btn-sm"
        disabled={disabled || !(n > 0)}
        onClick={() => {
          setOpen(false)
          setValue('')
          onAward(n)
        }}
      >
        Award
      </button>
      <button type="button" className="bst-plain bst-btn-ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </span>
  )
}
