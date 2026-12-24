// Review subcomponents, preview hook, and source loader for
// `CharacterConvertPage.tsx`: match pickers, new-note checkboxes, hole banners,
// before/after stat comparison, and carried-across summary.

import { useEffect, useState } from 'react'

import type { ClassRow, Compendium, SubclassRow } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import {
  planIsConvertible,
  planToVaultJson,
  type ConversionPlan,
  type Hole,
  type Match,
  type PlanSources,
} from '../../choices'
import { buildVaultSheet, type Sheet } from '../../characterModel'
import { Field, Section, SourceSelect } from '../../choices/host'
import { ReadFailed, useVaultGeneration } from '../../platform/host'
import { reasonOf, reported, RECONVERT_KEEPS } from '../../platform'
import { newNoteKey, type NewNote, type NoteOutcome } from '../model/missing'

/** A pick the GM made, marked as theirs rather than as a guess. */
export function picked<R>(match: Match<R>, row: R | null): Match<R> {
  return { ...match, chosen: row, how: row ? 'exact' : null }
}

export function describeTarget(target: string | null, reconvert: boolean): string {
  if (reconvert) {
    return `Replaces the choices in ${target}, except ${RECONVERT_KEEPS}. Its hit points, inventory and notes stay as they are.`
  }
  if (target) return `Converts ${target} where it sits. What the player wrote in the note is kept.`
  return 'Written as a new note in your characters folder when you convert.'
}

const HOW_LABEL: Record<string, string> = {
  exact: 'found',
  suffix: 'guessed: book removed from the name',
  alias: 'found under another name',
}

function HowChip({ match }: { match: Match<unknown> }) {
  if (!match.chosen) return <span className="bst-chip bst-chip--curse">not in the catalog</span>
  return (
    <span className={match.how === 'exact' ? 'bst-chip' : 'bst-chip bst-chip--accent'}>{HOW_LABEL[match.how ?? 'exact']}</span>
  )
}

export function MatchPicker<R extends { id: string; name: string; source: string | null; path: string }>({
  label,
  match,
  rows,
  onPick,
}: {
  label: string
  match: Match<R>
  rows: readonly R[]
  onPick: (row: R | null) => void
}) {
  return (
    <div className="bst-col">
      <SourceSelect label={label} rows={rows} value={match.chosen?.id ?? ''} onChange={onPick} empty="No notes" />
      <HowChip match={match} />
    </div>
  )
}

export function ClassPicker({
  cls,
  classes,
  subclasses,
  onClass,
  onSubclass,
}: {
  cls: ConversionPlan['classes'][number]
  classes: readonly ClassRow[]
  subclasses: readonly SubclassRow[]
  onClass: (row: ClassRow | null) => void
  onSubclass: (row: SubclassRow | null) => void
}) {
  const options = cls.chosen
    ? subclasses.filter(s => (s.className ?? '').toLowerCase() === cls.chosen!.name.toLowerCase())
    : []
  return (
    <>
      <MatchPicker label={`Class, level ${cls.level} — D&D Beyond: ${cls.ddbName}`} match={cls} rows={classes} onPick={onClass} />
      {cls.subclass ? (
        <MatchPicker
          label={`Subclass — D&D Beyond: ${cls.subclass.ddbName}`}
          match={cls.subclass}
          rows={options}
          onPick={onSubclass}
        />
      ) : null}
    </>
  )
}

const NEW_NOTE_LABEL: Record<NewNote['kind'], string> = {
  feat: 'feat',
  spell: 'spell',
  item: 'item',
  'magic-item': 'magic item',
  species: 'species',
  background: 'background',
  subclass: 'subclass',
}

/** Where the notes a conversion creates land (MYDND-273): `homebrew`'s `IMPORTED_SUBFOLDER`, restated (ADR 0014). */
const IMPORTED_SUBFOLDER = 'Imported from D&D Beyond'

/**
 * Each feat, spell and item with no note, ticked to be created when the GM
 * converts (MYDND-273): an empty shell each, with what D&D Beyond said of it
 * filled in, in the homebrew folder's `Imported from D&D Beyond`. Untick to
 * convert without one. Drawn only where the host can write them: the plugin,
 * both editions.
 */
export function NewNotes({
  notes,
  homebrew,
  skipped,
  onToggle,
}: {
  notes: NewNote[]
  homebrew: string
  skipped: ReadonlySet<string>
  onToggle: (key: string, on: boolean) => void
}) {
  if (notes.length === 0) return null
  const ticked = notes.filter(n => !skipped.has(newNoteKey(n.kind, n.name))).length
  const folder = `${homebrew}/${IMPORTED_SUBFOLDER}`
  return (
    <Section title={`Notes to create (${ticked} of ${notes.length})`} open>
      <p className="bst-note bst-note--faint">
        Converting creates each ticked note in {folder}, and the character uses it. Each is an empty shell: fill it in from
        its catalog page with Edit. Moving one to another folder inside {homebrew} is fine; moved out of it, it stops
        listing.
      </p>
      <ul className="bst-new-notes">
        {notes.map(n => {
          const key = newNoteKey(n.kind, n.name)
          return (
            <li key={key}>
              <label className="bst-check">
                <input
                  type="checkbox"
                  className="bst-checkbox"
                  checked={!skipped.has(key)}
                  onChange={e => onToggle(key, e.target.checked)}
                />
                <span className="bst-check-label">
                  {n.name} ({NEW_NOTE_LABEL[n.kind]})
                </span>
              </label>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** What the save says of its notes: one Notice for what it wrote, one for what it matched, one for what it refused. */
export function outcomeNotices(outcomes: readonly NoteOutcome[]): string[] {
  const out: string[] = []
  const created = outcomes.flatMap(o => (o.outcome === 'created' ? [o] : []))
  const matched = outcomes.filter(o => o.outcome === 'matched')
  const refused = outcomes.flatMap(o => (o.outcome === 'refused' ? [o] : []))
  if (created.length > 0) {
    const n = created.length
    const folder = created[0].path.slice(0, created[0].path.lastIndexOf('/'))
    out.push(
      n === 1
        ? `Created 1 note in ${folder}; fill it in from its catalog page with Edit.`
        : `Created ${n} notes in ${folder}; fill them in from their catalog page with Edit.`,
    )
  }
  if (matched.length > 0) {
    out.push(`Already in the catalog, so matched rather than created: ${matched.map(o => o.name).join(', ')}.`)
  }
  if (refused.length > 0) {
    out.push(
      `Not created, so the character converts without ${refused.length === 1 ? 'it' : 'them'}: ${refused.map(o => `${o.name} (${o.reason})`).join('; ')}`,
    )
  }
  return out
}

export function Holes({ holes }: { holes: Hole[] }) {
  if (holes.length === 0) return <p className="bst-note">Everything D&D Beyond names was found in the catalog.</p>
  const blocking = holes.filter(h => h.blocking)
  const rest = holes.filter(h => !h.blocking)
  return (
    <>
      {blocking.length > 0 ? (
        <p role="alert" className="bst-note bst-note--warn">
          Cannot convert: no note for the {blocking.map(h => `${h.kind} ${h.name}`).join(', ')}. Pick one below, or export
          it into the vault first.
        </p>
      ) : null}
      {rest.length > 0 ? (
        <p className="bst-note bst-note--faint">
          Converts without: {rest.map(h => `${h.name} (${h.kind})`).join(', ')}. Add them in the builder later.
        </p>
      ) : null}
    </>
  )
}

/** The sheet D&D Beyond showed beside the one the Vault will derive. */
export function Numbers({ plan, preview, error }: { plan: ConversionPlan; preview: Sheet | null; error: string | null }) {
  const before = plan.ddbSheet
  const rows: Array<[string, string, string]> = [
    ['Hit points', String(before.hp.max), preview ? String(preview.hp.max) : '…'],
    ['Armour class', String(before.ac), preview ? String(preview.ac) : '…'],
    ...before.abilities.map(a => {
      const after = preview?.abilities.find(x => x.label === a.label)
      return [a.label, String(a.score), after ? String(after.score) : '…'] as [string, string, string]
    }),
  ]
  return (
    <Section title="Before and after">
      {error ? <ReadFailed error={error} canvas /> : null}
      <table className="w-full">
        <thead>
          <tr>
            <th className="text-left" />
            <th className="text-left">D&D Beyond</th>
            <th className="text-left">Vault</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{a}</td>
              <td className={a !== b && b !== '…' ? 'font-semibold' : undefined}>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="bst-note bst-note--faint">
        The Vault works out maximum hit points from hit dice and Constitution, so rolled hit points change.
        {plan.ddbBonusHp > 0 ? ` D&D Beyond's ${plan.ddbBonusHp} bonus hit points are kept.` : ''} Armour class counts
        only what is equipped here, and items arrive carried, not worn.
      </p>
      {plan.itemRaisedScores.length > 0 ? (
        <p className="bst-note bst-note--warn">
          Raised by an item on D&D Beyond, and without it here until it is equipped:{' '}
          {plan.itemRaisedScores.map(s => `${s.ability.toUpperCase()} ${s.withItems} → ${s.without}`).join(', ')}.
        </p>
      ) : null}
    </Section>
  )
}

export function CarriedAcross({ plan, reconvert }: { plan: ConversionPlan; reconvert: boolean }) {
  const spellsFound = plan.spells.filter(s => s.chosen).length
  const worn = plan.items.filter(i => i.equipped).map(i => i.ddbName)
  const unmatched = plan.items.filter(i => !i.item && !i.magicItem).length
  const c = plan.currency
  return (
    <Section title="What else comes across">
      <Field label="Spells">
        <span>
          {spellsFound} of {plan.spells.length} found in the catalog.
        </span>
      </Field>
      {reconvert ? (
        <p className="bst-note bst-note--faint">
          A re-conversion leaves hit points, inventory and coins as they are in the vault. It also keeps{' '}
          {RECONVERT_KEEPS}, and the portrait unless D&D Beyond&apos;s is saved.
        </p>
      ) : (
        <>
          <Field label="Inventory">
            <span>
              {plan.items.length} items{unmatched > 0 ? `, ${unmatched} with no catalog note (kept by name)` : ''}.
              {worn.length > 0 ? ` Worn on D&D Beyond, to equip again: ${worn.join(', ')}.` : ''}
            </span>
          </Field>
          <Field label="Coins">
            <span>
              {c.pp} pp, {c.gp} gp, {c.sp} sp, {c.cp} cp (electrum as silver), added to the purse.
            </span>
          </Field>
          <Field label="Hit points">
            <span>
              {plan.ddbSheet.hp.max - plan.ddbSheet.hp.current} damage and {plan.ddbSheet.hp.temp} temporary, as on D&D
              Beyond.
            </span>
          </Field>
        </>
      )}
    </Section>
  )
}

/** Each matched class's fence and the species' fence — what `planToVaultJson` needs and the plan does not hold. */
export async function loadSources(compendium: Compendium, plan: ConversionPlan): Promise<PlanSources> {
  const classSources = await Promise.all(
    plan.classes
      .filter(c => c.chosen)
      .map(async c => ({ row: c.chosen!, fence: (await compendium.classes.detail(c.chosen!.id))?.fence ?? null })),
  )
  // An Eldritch Knight casts off its subclass's ability (MYDND-182).
  const subclassFences = await Promise.all(
    plan.classes
      .filter(c => c.chosen)
      .map(async c => (c.subclass?.chosen ? ((await compendium.subclasses.detail(c.subclass.chosen.id))?.fence ?? null) : null)),
  )
  const speciesFence = plan.race.chosen ? ((await compendium.species.detail(plan.race.chosen.id))?.fence ?? null) : null
  return { classSources, subclassFences, speciesFence }
}

/**
 * The sheet the Vault will derive, for the plan as it stands. Keyed on the
 * picks rather than the plan object, which is rebuilt on every change. A note
 * that cannot be read is `error`, and is read again when the vault changes.
 */
export function usePreview(plan: ConversionPlan | null): { sheet: Sheet | null; error: string | null } {
  const compendium = useCompendium()
  const [preview, setPreview] = useState<{ sheet: Sheet | null; error: string | null }>({ sheet: null, error: null })
  const generation = useVaultGeneration({ match: () => preview.error !== null })
  const key = plan
    ? JSON.stringify([
        plan.race.chosen?.id,
        plan.classes.map(c => [c.chosen?.id, c.subclass?.chosen?.id]),
        plan.background?.chosen?.id,
        plan.feats.map(f => f.chosen?.id),
      ])
    : ''
  useEffect(() => {
    if (!plan || !planIsConvertible(plan)) return
    let live = true
    void (async () => {
      try {
        const json = planToVaultJson(plan, await loadSources(compendium, plan))
        const { sheet } = await buildVaultSheet(json, compendium, 'local:preview')
        if (live) setPreview({ sheet, error: null })
      } catch (err) {
        if (live) setPreview({ sheet: null, error: reported('28Z3KE', `Could not work out the sheet: ${reasonOf(err)}`, err) })
      }
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the plan's picks; see above
  }, [key, compendium, generation])
  return plan && planIsConvertible(plan) ? preview : { sheet: null, error: null }
}
