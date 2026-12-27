// The Encounter page's Party check: how the encounter's monsters fare against
// this party's own sheets. The numbers are `gm/model/partyCheck.ts`'s; this is
// the fences it needs, read, and the answer, drawn.

import { useEffect, useMemo, useState } from 'react'

import { useCompendium } from '../../compendium/host'
import { crToString, isScalableCr, scaleStatblock, type MonsterRow, type StatblockFence } from '../../compendium'
import type { RosterEntry } from '../../characterModel'
import { checkParty, monsterFromFence, pcFromSheet, type CheckMonster, type CheckPc } from '../model/partyCheck'
import type { ResolvedCombatantStatus } from '../model/encounterStatus'
import type { Combatant } from '../store/encounter'

/** "Resources left" for the with-healing verdict: how much of the day's slots and uses the party still has. */
const RESOURCES: ReadonlyArray<[number, string]> = [
  [1, 'Full (first fight)'],
  [0.75, 'Most'],
  [0.5, 'Half'],
  [0.25, 'Little'],
  [0, 'None'],
]

/**
 * A fold under the turn order, closed by default, whose summary line is the
 * answer: the verdict, the rounds, the share of the party's HP it costs.
 *
 * **Who fights.** The monsters are the encounter's, at the HP and AC the
 * tracker holds (so a wounded one counts as wounded, a rescaled one at its new
 * CR); a downed one is left out. The party is the characters in the encounter,
 * or the whole roster when none has been added yet, so the check works while
 * the GM is still planning the fight. A name typed in by hand has no stat
 * block and is left out, and the panel says so. So is a monster whose block
 * gives no hit points to rate, a kaiju's Finishing Blow or a summon's formula
 * (MYDND-473): by name, since its damage goes uncounted too.
 *
 * `monsterRows` is the page's own `useCatalogRows` read of the bestiary, for a
 * rescaled monster's listed CR: a reader is never called in a render
 * (`docs/lessons/content-layer.md`).
 */
export function PartyCheckPanel({
  combatants,
  entries,
  monsterRows,
  statusById,
}: {
  combatants: readonly Combatant[]
  /** The page's own roster: a second `useRoster` here read every character twice (MYDND-465). */
  entries: readonly RosterEntry[]
  monsterRows: readonly MonsterRow[]
  /** Live resolved status (incl. `vault-vitals` for PCs) so Party check reflects current HP/AC. */
  statusById?: ReadonlyMap<string, ResolvedCombatantStatus>
}) {
  const { monsters } = useCompendium()
  const [fences, setFences] = useState<Map<string, StatblockFence | null>>(new Map())
  const [resources, setResources] = useState(1)

  const monsterIds = useMemo(
    () => [...new Set(combatants.flatMap(c => (c.kind === 'monster' && c.monsterId ? [c.monsterId] : [])))].sort(),
    [combatants],
  )
  const idsKey = monsterIds.join('|')

  useEffect(() => {
    let live = true
    // A read that fails is a monster with no stat block, which the check
    // already counts as unstatted, not a rejection nobody handles (MYDND-376).
    const fenceOf = async (id: string) => {
      try {
        return (await monsters.detail(id))?.fence ?? null
      } catch {
        return null
      }
    }
    void Promise.all(monsterIds.map(async id => [id, await fenceOf(id)] as const)).then(read => {
      if (live) setFences(new Map(read))
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `idsKey` stands for `monsterIds`: re-read when the set changes, not every render
  }, [idsKey, monsters])

  const foes: CheckMonster[] = []
  const noHp: string[] = []
  let unstatted = 0
  for (const c of combatants) {
    if (c.kind === 'pc') continue
    if (c.maxHp > 0 && c.hp <= 0) continue
    const base = c.monsterId ? fences.get(c.monsterId) : null
    if (!base) {
      unstatted += 1
      continue
    }
    const listed = c.monsterId ? (monsterRows.find(row => row.id === c.monsterId)?.cr ?? null) : null
    const fence =
      c.scaledCr !== null && isScalableCr(listed) && isScalableCr(c.scaledCr) ? scaleStatblock(base, listed, c.scaledCr).fence : base
    const foe = monsterFromFence(fence, c.hp > 0 ? c.hp : null, c.ac)
    if (foe) foes.push({ ...foe, name: c.name })
    else noHp.push(c.name)
  }

  const inFight = combatants.filter(c => c.kind === 'pc')
  const party: CheckPc[] = []
  if (inFight.length > 0) {
    for (const c of inFight) {
      const sheet = entries.find(e => e.path === c.characterId)?.sheet
      const status = statusById?.get(c.id)
      const hp = status ? status.hp : c.hp
      const maxHp = status ? status.maxHp : c.maxHp
      const ac = status ? status.ac : c.ac
      // A PC whose note could not be read is left out: its hit points are unknown, not full.
      if (sheet && !status?.unread && !(maxHp > 0 && hp <= 0)) party.push(pcFromSheet(sheet, hp > 0 ? hp : null, ac))
    }
  } else {
    for (const e of entries) {
      // A character at 0 HP is down and left out, as in the encounter; no current HP on the sheet means full.
      const current = e.sheet?.hp?.current
      if (e.sheet && current !== 0) party.push(pcFromSheet(e.sheet, current ?? null))
    }
  }

  if (foes.length === 0 && noHp.length === 0) return null

  if (party.length === 0) {
    return (
      <section aria-label="Party check" className="bst-enc-check">
        <p className="bst-muted">Party check: add the party, or a character with a sheet, to rate this fight against them.</p>
      </section>
    )
  }

  const noHpNames = `${noHp.join(', ')} ${noHp.length === 1 ? 'has' : 'have'} no hit points the check can read`
  if (foes.length === 0) {
    return (
      <section aria-label="Party check" className="bst-enc-check">
        <p className="bst-muted">{`Party check: ${noHpNames}, so there is no fight to rate.`}</p>
      </section>
    )
  }

  const r = checkParty(foes, party, { resources })
  const h = r.healing
  const pct = Math.round(r.fraction * 100)
  const hot = (v: string): string => (v === 'Deadly' || v === 'Hard' ? ' bst-enc-check-verdict--hot' : '')
  const tone = hot(r.verdict)
  const round1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '–')

  return (
    <details className="bst-enc-check">
      <summary>
        <span className="bst-section-title">Party check</span>
        <span className={`bst-enc-check-verdict${tone}`}>{r.verdict}</span>
        <span className="bst-muted">{`about ${round1(r.rounds)} rounds · costs ${pct}% of the party's HP`}</span>
        <span className="bst-muted">with healing</span>
        <span className={`bst-enc-check-verdict${hot(h.verdict)}`}>{h.verdict}</span>
      </summary>

      <section aria-label="With healing" className="bst-enc-check-heal">
        <label className="bst-muted">
          Resources left{' '}
          <select className="bst-input" value={resources} onChange={e => setResources(Number(e.target.value))}>
            {RESOURCES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p>
          {`With healing: ${h.verdict}, ${Math.round(h.fraction * 100)}% of the party's HP and healing. `}
          {h.healed + h.temp + h.reduced > 0.5
            ? `${Math.round(h.healed)} HP healed, ${Math.round(h.temp)} temporary HP, ${Math.round(h.reduced)} damage reduced` +
              (h.extraRounds > 0.05 ? `; the turns spent healing add ${round1(h.extraRounds)} rounds.` : '.')
            : 'Nobody in the party has healing, temporary HP or damage reduction to spend here.'}
        </p>
        {h.used.length > 0 && (
          <ul className="bst-enc-check-uses">
            {h.used.map(u => (
              <li key={`${u.who}-${u.name}`}>{`${u.who}: ${u.name} × ${u.used} (about ${Math.round(u.hp)} HP)`}</li>
            ))}
          </ul>
        )}
        {h.notes.length > 0 && (
          <ul className="bst-enc-check-advice">
            {h.notes.map(note => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </section>

      <div className="bst-enc-check-scroll" tabIndex={0} role="region" aria-label="The monsters">
        <table className="bst-enc-check-table">
          <caption className="bst-muted">The monsters</caption>
          <thead>
            <tr>
              <th scope="col">Monster</th>
              <th scope="col">Damage / round</th>
              <th scope="col">Party's damage to it</th>
              <th scope="col">Rounds</th>
              <th scope="col">CR (from its numbers)</th>
            </tr>
          </thead>
          <tbody>
            {r.monsters.map((m, i) => (
              <tr key={`${m.name}-${i}`}>
                <th scope="row">
                  {m.name}
                  {m.best && <span className="bst-muted"> · {m.best}</span>}
                </th>
                <td className="bst-mono">{round1(m.dpr)}</td>
                <td className="bst-mono">{round1(m.partyDpr)}</td>
                <td className="bst-mono">{round1(m.rounds)}</td>
                <td className="bst-mono">
                  {crToString(m.estimate.cr)}
                  {m.crDrift && m.listedCr !== null && <span className="bst-muted">{` (listed ${crToString(m.listedCr)})`}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bst-enc-check-scroll" tabIndex={0} role="region" aria-label="The party">
        <table className="bst-enc-check-table">
          <caption className="bst-muted">The party</caption>
          <thead>
            <tr>
              <th scope="col">Character</th>
              <th scope="col">Damage / round</th>
              <th scope="col">Taken if focused</th>
              <th scope="col">Drops in</th>
            </tr>
          </thead>
          <tbody>
            {r.pcs.map((p, i) => (
              <tr key={`${p.name}-${i}`} className={p.oneTurn ? 'bst-glance-warn' : undefined}>
                <th scope="row">
                  {p.name}
                  {p.best && <span className="bst-muted"> · {p.best}</span>}
                </th>
                <td className="bst-mono">{round1(p.dpr)}</td>
                <td className="bst-mono">{round1(p.focused)}</td>
                <td className="bst-mono">{Number.isFinite(p.roundsToDrop) ? `${round1(p.roundsToDrop)} rounds` : 'never'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(r.warnings.length > 0 || unstatted > 0 || noHp.length > 0) && (
        <ul className="bst-enc-check-notes">
          {unstatted > 0 && <li>{`${unstatted} combatant${unstatted === 1 ? '' : 's'} added by name ha${unstatted === 1 ? 's' : 've'} no stat block and ${unstatted === 1 ? 'is' : 'are'} left out.`}</li>}
          {noHp.length > 0 && (
            <li>{`${noHpNames} and ${noHp.length === 1 ? 'is' : 'are'} left out, damage included: the fight is harder than this.`}</li>
          )}
          {r.warnings.map(w => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <p className="bst-muted bst-enc-check-foot">
        Expected values from the sheets and stat blocks, not a simulation; the CR from a monster's numbers is a rough
        estimate, and its listed CR shows only when the two are two steps or more apart. The party takes the weakest monster down first.
        Not counted: leveled spells, Sneak Attack, Smites and other riders that aren't on the sheet as attacks. The first
        verdict counts no healing; the second counts SRD healing spells, class features and species traits on the sheets
        (not potions), with half the slots left going on healing.
      </p>
    </details>
  )
}
