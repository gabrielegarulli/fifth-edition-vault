import { useState } from 'react'

import { schoolLabel } from '../../compendium'
import { useCompendium, SpellFacts, SpellText } from '../../compendium/host'
import type { SpellRow } from '../../compendium'
import { useDetail, useVaultGeneration, openNote, ReadFailed, useObsidian } from '../../platform/host'
import { useRoster, useVaultCharacterJson, useCharacters, useOptionalCharacters } from '../../characters/host'
import { addSpell, castingClasses, characterSpells, isLocalId } from '../../characterModel'
import { describeAnimation, spellAnimation } from '../../spellEffects'
import { useSpellAnimations } from '../../spellEffects/host'
import { SchoolIcon } from './SpellCards'
import { EditNoteButton } from './EditNoteButton'

/**
 * One spell, opened from a shelf — design A's right-hand panel (MYDND-66).
 *
 * Header: the school's icon, the name, `Level 3 evocation · XPHB`; what it
 * rolls and who casts it as chips; Cast / Range / Duration tiles; the V S M
 * pips and what the M is. Body: the note's prose, its preamble stripped, then
 * what it rolls at each higher slot (or, for a cantrip, at each tier). Footer:
 * add it to a Vault character, or open the note.
 *
 * Drawn in the canvas's palette with the Bestiary's `.bst-*` classes, so it must
 * sit inside the page's `.bst` root. The sheet's spell hover and spell window
 * keep `SpellDetail`, which is drawn in Obsidian's theme like the sheet around
 * them.
 */
export function SpellCatalogDetail({ spell, onClose }: { spell: SpellRow; onClose: () => void }) {
  const app = useObsidian()
  const compendium = useCompendium()
  const host = useOptionalCharacters()
  const { detail, loading, error } = useDetail(compendium.spells, spell.id)
  const [adding, setAdding] = useState(false)
  const animates = useSpellAnimations()

  const school = schoolLabel(spell.school)
  const kind = spell.level === 0 ? `${school} cantrip` : spell.level > 0 ? `Level ${spell.level} ${school.toLowerCase()}` : school

  return (
    <>
      <div className="bst-detail-head">
        <div className="bst-detail-id">
          <SchoolIcon school={spell.school} size="lg" />
          <div className="bst-detail-names">
            <h2 className="bst-detail-name">{spell.name}</h2>
            <span className="bst-detail-sub">{[kind, spell.source].filter(Boolean).join(' · ')}</span>
          </div>
          <button type="button" aria-label="Close" className="bst-plain bst-close" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <SpellFacts spell={spell} />
        {detail && animates ? <AnimationLine spell={spell} prose={detail.prose} /> : null}
      </div>

      <div className="my-dnd-vault__scroll bst-detail-scroll">
        <SpellText spell={spell} detail={detail} loading={loading} error={error} />
      </div>

      <div className="bst-detail-foot">
        {adding && host ? <AddToCharacter spell={spell} onCancel={() => setAdding(false)} /> : null}
        <div className="bst-foot-row">
          {host && !adding ? (
            <button type="button" className="bst-plain bst-btn-primary" onClick={() => setAdding(true)}>
              Add to a character…
            </button>
          ) : null}
          <button
            type="button"
            className={host && !adding ? 'bst-plain bst-btn-secondary' : 'bst-plain bst-btn-secondary bst-grow'}
            onClick={() => openNote(app, spell.path)}
          >
            Open note
          </button>
          <EditNoteButton kind="spell" path={spell.path} label="spell" />
        </div>
      </div>
    </>
  )
}

/**
 * What the spell's animation would be, read from its note (MYDND-338): shape,
 * size, where it starts, and its type. A readout to check the reader against
 * real spells before anything plays it; nothing animates yet.
 */
function AnimationLine({ spell, prose }: { spell: SpellRow; prose: string }) {
  const animation = spellAnimation({
    name: spell.name,
    note: prose,
    range: spell.range,
    damageTypes: spell.damageTypes,
    healDice: spell.healDice,
    ...(spell.level > 0 ? { rank: spell.level } : {}),
  })
  return (
    <p className="bst-detail-sub">
      Animation: {animation ? describeAnimation(animation) : 'none, it deals no damage and heals no one'}
    </p>
  )
}

/**
 * "Add to a character…" — the sheet's own add (MYDND-36), started from the
 * catalog instead of the sheet: a cantrip joins the cantrips, anything else the
 * known spells (a Wizard's spellbook, unprepared).
 *
 * **Vault characters only.** A D&D Beyond character's spells are D&D Beyond's:
 * a re-sync replaces them, so an add here would be silently undone. A spell off
 * the character's class lists is allowed and said so — the sheet's picker
 * offers only the lists, but a GM handing out a scroll's spell is a ruling.
 */
function AddToCharacter({ spell, onCancel }: { spell: SpellRow; onCancel: () => void }) {
  const { saveVaultCharacter } = useCharacters()
  const { entries, loading: rosterLoading, error: rosterError } = useRoster()
  const characters = entries.filter(e => isLocalId(e.ddbId)).sort((a, b) => a.name.localeCompare(b.name))
  const [path, setPath] = useState('')
  const generation = useVaultGeneration({ match: changed => changed === path })
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string | null>(null)

  const entry = characters.find(e => e.path === path) ?? null
  const json = useVaultCharacterJson(path, !!path, generation)
  const spells = json ? characterSpells(json) : null
  const has = !!spells && [...spells.cantrips, ...spells.known].some(s => s.id === spell.id)
  const lists = json
    ? [...castingClasses(json).map(c => c.name ?? ''), ...(entry?.sheet?.spell_list_classes ?? [])]
        .map(n => n.trim().toLowerCase())
        .filter(Boolean)
    : []
  const offList = !!json && lists.length > 0 && !spell.classes.some(c => lists.includes(c.trim().toLowerCase()))
  const ready = !!json && !has && spell.level >= 0

  async function add(): Promise<void> {
    if (!json || !entry) return
    setBusy(true)
    // The class whose list has it (MYDND-401). With none by that name (an
    // Eldritch Knight's list is the Wizard's) the pick names no class, and the
    // sheet works it out from the class notes it reads.
    const owner = castingClasses(json).find(c => spell.classes.some(l => l.trim().toLowerCase() === c.name?.trim().toLowerCase()))
    try {
      const saved = await saveVaultCharacter(
        addSpell(json, {
          id: spell.id,
          name: spell.name,
          source: spell.source,
          level: spell.level,
          ...(owner?.id ? { class: owner.id } : {}),
        }),
        path,
        json,
      )
      if (saved) setAdded(entry.name)
    } finally {
      setBusy(false)
    }
  }

  if (added) {
    return (
      <div className="bst-foot-row bst-foot-row--center">
        <span className="bst-grow">
          Added {spell.name} to {added}.
        </span>
        <button type="button" className="bst-plain bst-btn-secondary" onClick={onCancel}>
          Done
        </button>
      </div>
    )
  }

  return (
    <section aria-label={`Add ${spell.name} to a character`} className="bst-add">
      {rosterError ? <ReadFailed error={rosterError} canvas /> : null}
      {!rosterLoading && characters.length === 0 ? (
        <p className="bst-note">
          No Vault characters to add it to. A D&amp;D Beyond character&rsquo;s spells come from D&amp;D Beyond.
        </p>
      ) : (
        <label className="bst-field">
          Character
          <select className="bst-select" aria-label="Character" value={path} onChange={e => setPath(e.target.value)}>
            <option value="">{rosterLoading && !rosterError ? 'Reading the party…' : '— Choose a character'}</option>
            {characters.map(e => (
              <option key={e.path} value={e.path}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {has ? (
        <p className="bst-note">
          {entry?.name} already knows {spell.name}.
        </p>
      ) : offList ? (
        <p className="bst-note">
          {spell.name} is not on {entry?.name}&rsquo;s class lists. It can be added anyway.
        </p>
      ) : null}

      <div className="bst-foot-row">
        <button type="button" className="bst-plain bst-btn-secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="bst-plain bst-btn-primary" disabled={busy || !ready} onClick={() => void add()}>
          {busy ? 'Saving…' : entry ? `Add to ${entry.name}` : 'Add'}
        </button>
      </div>
    </section>
  )
}
