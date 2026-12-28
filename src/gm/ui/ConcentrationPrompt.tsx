// The save a concentrating combatant owes after taking damage, asked above the
// turn order (MYDND-309).

import { fmtMod } from '@vault/derive/dnd5e.js'

import { Rollable } from '../../dice/host'

export interface ConcentrationCheck {
  combatantId: string
  name: string
  spell: string
  dc: number
  conSaveMod: number | null
  notePath: string | null
}

export function ConcentrationPrompt({ check, busy, onKept, onLost }: { check: ConcentrationCheck; busy: boolean; onKept: () => void; onLost: () => void }) {
  return (
    <div role="alert" className="bst-enc-conc-alert">
      <span className="bst-enc-conc-alert-text">
        <strong>{check.name}</strong> — keep concentrating on <strong>{check.spell}</strong>: Constitution save, DC{' '}
        <span className="bst-mono">{check.dc}</span>
      </span>
      {check.conSaveMod !== null && (
        <Rollable
          value={fmtMod(check.conSaveMod)}
          label={`${check.name} — Concentration save`}
          character={{ name: check.name, notePath: check.notePath ?? undefined }}
          rollType="save"
          target={{ kind: 'save', ability: 'CON', concentration: true }}
          what="this concentration save"
          className="bst-roll"
        />
      )}
      <span className="bst-enc-conc-alert-acts">
        <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm" onClick={onKept}>
          Kept it
        </button>
        <button type="button" className="bst-plain bst-btn-danger bst-btn-sm" disabled={busy} onClick={onLost}>
          Lost it
        </button>
      </span>
    </div>
  )
}
