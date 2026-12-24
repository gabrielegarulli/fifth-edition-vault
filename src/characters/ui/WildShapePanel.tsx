import { useRef, useState } from 'react'

import { formatCrCap } from '@vault/derive/wildShape.js'

import { useCompendium } from '../../compendium/host'
import type { MonsterRow, StatblockFence } from '../../compendium'
import type { KnownForm, Sheet, VaultCharacterJson, Vitals, WildShapeForm } from '../../characterModel'
import { useCatalogRows, openNote, useObsidian } from '../../platform/host'
import { beastForms, formFromStatblock, knownFormsOf, statblockFlies, wildShapeRules } from '../../characterModel'
import { Block } from './CharacterSheet'
import { useCharacters } from './context'
import { reasonOf, reported } from '../../platform'

/**
 * Wild Shape (MYDND-51) — the web sheet's `WildShapePanel`, in the Features tab
 * where the web app mounts it.
 *
 * A Druid of level 2 or more picks a beast at or under the CR cap
 * (`wildShapeCrCap`: ¼, then ½ at 4, then 1 at 8) and takes it in one write:
 * the form, Druid-level temporary hit points, and a use of Wild Shape when the
 * sheet counts them. While it lasts the strip shows the form's AC and walking
 * speed in place of the character's, the web sheet's `applyWildShape` rule.
 * Everything else — the form's attacks, its senses — is its note, a click away.
 *
 * **A Circle of the Moon Druid takes Circle Forms** (MYDND-284) from level 3:
 * the cap is Druid level ÷ 3, the temp HP three times the Druid level, and the
 * form's AC is raised to 13 + WIS when that is higher. The raised AC is stored
 * on the form, so the strip's override shows it with no other change.
 *
 * **No form with a Fly Speed before Druid 8** (MYDND-400), Circle of the Moon
 * included. The list goes by the note's `moves`, and Shape looks again at the
 * stat block it reads anyway: a homebrew note may fly without saying so in
 * `moves`, and is refused there with the reason.
 *
 * **A Vault character shapes only into a form it knows** (MYDND-408): 4, then 6
 * at Druid 4, then 8 at 8, kept in its own choices. The search below them learns
 * one while there is room; a full Druid forgets one first. The rules let one be
 * replaced each Long Rest, which is said and not counted. A character with no
 * choices of its own (a D&D Beyond sheet never converted) has nowhere to keep
 * them, so it still shapes straight from the search.
 */

const LIMIT = 30

const ROW = 'flex items-center gap-2 border-b border-background-modifier-border px-2.5 py-1.5 last:border-b-0'

interface WildShapeProps {
  sheet: Sheet
  vitals: Vitals
  busy: boolean
  /** A Vault character's choices, `json` null while unread; null for a character that has none. */
  choices: { json: VaultCharacterJson | null; notePath: string } | null
  onShape: (form: WildShapeForm, tempHp: number, uses: number | null) => void
  onRevert: () => void
}

export function WildShapePanel(props: WildShapeProps) {
  const { cap } = wildShapeRules(props.sheet)
  return cap === null ? null : <DruidForms {...props} cap={cap} />
}

/**
 * The panel, for a character that has Wild Shape. Its own component so that a
 * sheet without it never reads the bestiary, and so the read below names no CR:
 * `useCatalogRows` keeps its first answer until the vault changes, so a read
 * that closed over the cap left a Druid opened after a Fighter with no beasts at
 * all, and one who levelled up with the old cap (MYDND-408).
 */
function DruidForms({ sheet, vitals, busy, choices, onShape, onRevert, cap }: WildShapeProps & { cap: number }) {
  const compendium = useCompendium()
  const app = useObsidian()
  const { characters } = useCharacters()
  const { canFly, knownCount, tempHp, moon, take } = wildShapeRules(sheet)
  const rows = useCatalogRows(() => compendium.monsters.list(), compendium.monsters)
  const [query, setQuery] = useState('')
  const [reading, setReading] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  // The list as just written, until the note's own arrives: laid over that one
  // read, by identity, so the next read replaces it.
  const [written, setWritten] = useState<{ over: VaultCharacterJson; forms: KnownForm[] } | null>(null)
  const countRef = useRef<HTMLParagraphElement>(null)

  const json = choices?.json ?? null
  const known = json && written?.over === json ? written.forms : knownFormsOf(json)
  const knownIds = new Set(known.map(f => f.id))
  const room = knownCount - known.length

  const pool = (sheet.class_resources ?? []).find(r => r.key === 'wild_shape') ?? null
  const used = vitals.featureUsesUsed.wild_shape ?? 0
  const left = pool ? pool.uses - used : null
  const q = query.trim().toLowerCase()
  const eligible = beastForms(rows, cap, canFly)
  const forms = eligible.filter(m => !knownIds.has(m.id) && (!q || m.name.toLowerCase().includes(q)))
  const active = vitals.wildShape
  const activePath = active ? rows.find(r => r.id === active.id)?.path : undefined

  /** Read a form's stat block and act on it, unless it flies too early or the act fails: then say why. */
  const withForm = (row: MonsterRow, act: (fence: StatblockFence | null) => Promise<void> | void): void => {
    if (busy || reading) return
    setReading(true)
    setRefused(null)
    void (async () => {
      try {
        const fence = (await compendium.monsters.detail(row.id))?.fence ?? null
        if (!canFly && statblockFlies(fence)) {
          setRefused(`${row.name} has a Fly Speed. A Wild Shape form can have one from Druid level 8.`)
          return
        }
        await act(fence)
      } catch (cause) {
        setRefused(reported('7E5V8P', reasonOf(cause), cause))
      } finally {
        setReading(false)
      }
    })()
  }

  // The two numbers a form replaces are on its statblock fence.
  const shape = (row: MonsterRow): void =>
    withForm(row, fence => onShape(take(formFromStatblock(row, fence)), tempHp, pool ? pool.uses : null))

  /** Write one form learned or forgotten, then put the focus on the count: the button pressed is gone. */
  const setKnown = async (form: KnownForm, isKnown: boolean): Promise<void> => {
    if (!choices || !json) return
    await characters.setKnownForm(choices.notePath, form, isKnown)
    const rest = known.filter(f => f.id !== form.id)
    setWritten({ over: json, forms: isKnown ? [...rest, form] : rest })
    countRef.current?.focus()
  }

  const forget = (form: KnownForm): void => {
    if (busy || reading) return
    setReading(true)
    setRefused(null)
    void setKnown(form, false)
      .catch((cause: unknown) => setRefused(reported('VE563E', reasonOf(cause), cause)))
      .finally(() => setReading(false))
  }

  const spent = left !== null && left <= 0
  const searching = !choices || (json !== null && room > 0)

  return (
    <Block
      title="Wild Shape"
      hint={`${moon ? 'Circle Forms · ' : ''}beasts up to CR ${formatCrCap(cap)}${canFly ? '' : ', no Fly Speed'} · ${tempHp} temp HP${left === null ? '' : ` · ${left} left`}`}
    >
      {active ? (
        <div className="flex flex-wrap items-center gap-2 rounded-obs-m border border-obs-green/40 bg-obs-green/10 px-2.5 py-2">
          <span className="text-normal">
            In the form of{' '}
            {activePath ? (
              <button type="button" className="note-link font-semibold" onClick={() => openNote(app, activePath)}>
                {active.name}
              </button>
            ) : (
              <b>{active.name}</b>
            )}
          </span>
          <span className="text-smallest text-muted">
            {[
              active.ac !== null ? `AC ${active.ac}` : null,
              active.walkSpeed !== null ? `${active.walkSpeed} ft` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="flex-1" />
          <button type="button" disabled={busy} onClick={onRevert}>
            Revert
          </button>
        </div>
      ) : null}

      {choices && !json ? (
        <p className="m-0 text-smaller text-muted">This character&rsquo;s own choices are not read, so its known forms are not listed.</p>
      ) : null}
      {json ? (
        <p ref={countRef} tabIndex={-1} role="status" className="m-0 text-smaller text-muted">
          {known.length} of {knownCount} known forms.{' '}
          {room > 0
            ? `This Druid can learn ${room} more.`
            : `${room < 0 ? `${-room} over what this level knows. ` : ''}After a Long Rest you can replace one: forget it, then learn another.`}
        </p>
      ) : null}
      {known.length > 0 ? (
        <ul aria-label="Known forms" className="panel-container m-0 list-none bg-background-secondary p-0">
          {known.map(form => {
            const row = eligible.find(m => m.id === form.id)
            return (
              <li key={form.id} className={ROW}>
                {row ? (
                  <>
                    <button type="button" className="note-link min-w-0 flex-1 truncate" onClick={() => openNote(app, row.path)}>
                      {row.name}
                    </button>
                    <span className="text-smallest text-muted">CR {formatCrCap(row.cr)}</span>
                    <button
                      type="button"
                      disabled={busy || reading || spent}
                      aria-label={`Shape into ${row.name}`}
                      onClick={() => shape(row)}
                    >
                      Shape
                    </button>
                  </>
                ) : (
                  <span className="min-w-0 flex-1 text-muted">{form.name}: not a form this Druid can take</span>
                )}
                <button type="button" disabled={busy || reading} aria-label={`Forget ${form.name}`} onClick={() => forget(form)}>
                  Forget
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}

      {searching ? (
        <input
          type="search"
          value={query}
          placeholder={choices ? 'Search beasts to learn…' : 'Search beasts…'}
          aria-label="Search beast forms"
          onChange={e => {
            setQuery(e.target.value)
            setRefused(null)
          }}
        />
      ) : null}
      {refused ? (
        <p role="alert" className="m-0 text-smaller text-warning">
          {refused}
        </p>
      ) : null}
      {!searching ? null : forms.length === 0 ? (
        <span className="text-smaller text-faint">
          {rows.length === 0 ? 'No bestiary notes — run npm run export:lore.' : 'No beast matches.'}
        </span>
      ) : (
        <div className="panel-container bg-background-secondary">
          {forms.slice(0, LIMIT).map(m => (
            <div key={m.id} className={ROW}>
              <button type="button" className="note-link min-w-0 flex-1 truncate" onClick={() => openNote(app, m.path)}>
                {m.name}
              </button>
              <span className="text-smallest text-faint">CR {formatCrCap(m.cr)}</span>
              {choices ? (
                <button
                  type="button"
                  disabled={busy || reading}
                  aria-label={`Learn ${m.name}`}
                  onClick={() => withForm(m, () => setKnown({ id: m.id, name: m.name }, true))}
                >
                  Learn
                </button>
              ) : (
                <button type="button" disabled={busy || reading || spent} aria-label={`Shape into ${m.name}`} onClick={() => shape(m)}>
                  Shape
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {searching && forms.length > LIMIT ? (
        <span className="text-smallest text-faint">{forms.length - LIMIT} more — narrow the search.</span>
      ) : null}
    </Block>
  )
}
