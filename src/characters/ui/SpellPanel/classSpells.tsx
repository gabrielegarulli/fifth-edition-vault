import { useState, type ReactNode } from 'react'
import { expandedSpellAccess } from '@vault/derive/additionalSpells.js'
import { preparedIdSet } from '@vault/derive/spellbook.js'
import { LEVEL_LABEL } from '@vault/derive/spellUtils.js'

import { useSpellIndex } from '../../../compendium/host'
import type { SpellRow, SubclassFence } from '../../../compendium'
import {
  type VaultCharacterJson,
  additionalSpellsAnswer,
  additionalSpellsKey,
  addSpell,
  bookCapacity,
  type CasterCaps,
  characterSpells,
  classCasting,
  fmtMod,
  highestRank,
  MAX_RANK,
  removeSpell,
  setSpellPrepared,
  slotTable,
  type StoredSpell,
} from '../../../characterModel'

import type { SpellPanelProps, Picking, BookSpell } from './types'
import { ORDINAL, slotsLeft, LevelCard, CardNote } from './shared'
import { SpellLine, castFor } from './spellLine'
import { AddButton, RemoveButton, AddPicker } from './addPicker'

// One casting class's spells: its cantrips, its book or prepared list, its caps.
// One file of the sheet's spell panel (MYDND-197); index.ts says what the panel is.

interface Props extends SpellPanelProps {
  json: VaultCharacterJson
  /** One edit of the json, read fresh and saved. */
  edit: (change: (j: VaultCharacterJson) => VaultCharacterJson) => void
  /** The class, or null on a character with none that casts. */
  cls: NonNullable<VaultCharacterJson['classes']>[number] | null
  /** Its caps, or null when its note is missing: then nothing is capped. */
  caster: CasterCaps | null
  /** The list it adds from, or null with no class to take one from. */
  list: string | null
  subclassFence: SubclassFence | null
  loading: boolean
  /** What its features add: cantrips on top of the table, and other classes' lists. */
  extras: { bonusCantrips: number; lists: readonly string[] }
  /**
   * Which class a stored spell belongs to, when there is more than one
   * (MYDND-401). Null for a single caster, whose every spell is its own.
   */
  ownerOf: ((s: StoredSpell) => string | null) | null
}

export function ClassSpells(props: Props) {
  const { sheet, json, edit, busy, cls, caster, list, subclassFence, loading, extras, ownerOf } = props
  const index = useSpellIndex()
  const [picking, setPicking] = useState<Picking>(null)

  const name = cls?.name ?? cls?.id ?? ''
  const of = ownerOf ? name : undefined
  const lists = list ? [list] : []
  // What its subclass's expanded list adds (MYDND-285): a Fiend's Burning
  // Hands. Every rank: the picker asks one rank at a time anyway.
  const subId = cls?.subclass?.id
  const block = subId ? (additionalSpellsAnswer(json.featureChoices?.[additionalSpellsKey(subId)])?.block ?? null) : null
  const expanded = subclassFence
    ? [expandedSpellAccess(subclassFence.data?.additionalSpells, Number(cls?.level) || 0, MAX_RANK, block)]
    : []

  const mine = (s: StoredSpell): boolean => !ownerOf || ownerOf(s) === (cls?.id ?? '')
  const all = characterSpells(json)
  const spells = { cantrips: all.cantrips.filter(mine), known: all.known.filter(mine), prepared: all.prepared }

  // A class whose note is missing has no table to claim a cap from, so nothing
  // is capped rather than everything being blocked.
  const cantripCap = caster ? caster.cantripCap + extras.bonusCantrips : Infinity
  const spellsCap = caster ? caster.spellsCap : Infinity
  // A Paladin's table counts spells and has no Cantrips column, because it has
  // none (the builder's `casters` reads it the same way). Beside another class
  // it is left out; alone it shows the card it always has.
  const noCantrips = !!of && !Number.isFinite(cantripCap) && Number.isFinite(spellsCap) && spells.cantrips.length === 0

  const spellbook = caster?.spellbook ?? null
  const capacity = bookCapacity(spellbook ? caster : null)
  const preparedIds = preparedIdSet(spells, !!spellbook)

  // Alone, every rank with a slot. Beside another class, its own table's: the
  // slots are shared, what each class can prepare is not (MYDND-401).
  const max = slotTable(sheet)?.max ?? Array.from({ length: MAX_RANK }, () => 0)
  const maxRank = of && caster ? caster.maxRank : highestRank(max)

  const levelOf = (s: { id: string; name: string; level?: number }): number =>
    typeof s.level === 'number' ? s.level : (index?.find(s.name, s.id)?.level ?? 1)
  // Written into the book by a feature, not by a level (MYDND-183): a Savant's
  // free picks. Listed with the rest and prepared like them, never removed here —
  // the builder's answer is what holds them.
  const freeBook: BookSpell[] = (ownerOf && !spellbook ? [] : (sheet.granted_spells ?? []))
    .filter(g => g.mode === 'spellbook')
    .map(g => {
      const row = index?.find(g.name, g.id) ?? null
      return { id: g.id ?? row?.id ?? g.name, name: g.name, level: row?.level, freeFrom: g.source ?? 'a feature' }
    })
  const book: BookSpell[] = [...spells.known.map(s => ({ ...s, freeFrom: null })), ...freeBook]
  const preparedCount = book.filter(s => preparedIds.has(s.id)).length
  const preparedFull = Number.isFinite(spellsCap) && preparedCount >= spellsCap
  const knownByRank = new Map<number, BookSpell[]>()
  for (const s of book) {
    const lvl = Math.max(1, levelOf(s))
    knownByRank.set(lvl, [...(knownByRank.get(lvl) ?? []), s])
  }
  const top = Math.max(maxRank, ...knownByRank.keys())
  const canAddCantrip = spells.cantrips.length < cantripCap
  const canAddSpell = !!spellbook || spells.known.length < spellsCap

  const add = (row: SpellRow): void => {
    const spell = { id: row.id, name: row.name, source: row.source, level: row.level }
    edit(j => addSpell(j, { ...spell, ...(cls?.id ? { class: cls.id } : {}) }, mine))
    setPicking(null)
  }
  // Another class's entry of the same spell stays, and so does its place in the
  // Wizard's loadout unless the Wizard is the one dropping it.
  const remove = (bucket: 'cantrips' | 'known', id: string): void =>
    edit(j => removeSpell(j, bucket, id, { mine, unprepare: !ownerOf || !!spellbook }))

  const known = new Set([...spells.cantrips, ...book].map(s => s.id))
  const casting = ownerOf ? classCasting(sheet, cls?.id) : null

  const body: ReactNode = (
    <>
      {!loading && !caster && cls ? (
        <p className="text-smallest text-warning">No class note found for {name} — spell counts are not capped.</p>
      ) : null}

      {noCantrips ? null : (
        <LevelCard
          title="Cantrips"
          of={of}
          sub={Number.isFinite(cantripCap) ? `at will · ${spells.cantrips.length} of ${cantripCap} known` : 'at will'}
          action={
            canAddCantrip ? (
              <AddButton open={picking === 0} busy={busy} onToggle={() => setPicking(p => (p === 0 ? null : 0))} />
            ) : null
          }
        >
          {picking === 0 ? (
            <AddPicker level={0} classNames={lists} expanded={expanded} known={known} busy={busy} onAdd={add} />
          ) : null}
          {spells.cantrips.length === 0 ? <CardNote>None known.</CardNote> : null}
          {spells.cantrips.map(s => {
            const row = index?.find(s.name, s.id) ?? null
            return (
              <SpellLine
                key={s.id}
                name={s.name}
                row={row}
                {...castFor(props, s.name, row, 0, true, true, casting)}
                concentrating={props.vitals.concentration === s.name}
              >
                <RemoveButton name={s.name} busy={busy} onRemove={() => remove('cantrips', s.id)} />
              </SpellLine>
            )
          })}
        </LevelCard>
      )}

      {spellbook ? (
        <div className="flex flex-wrap items-center gap-2 rounded-obs-m bg-background-secondary px-2 py-1">
          <span className="text-smaller font-semibold text-normal">Spellbook</span>
          <span className="text-smallest text-muted">
            {book.length} written{capacity !== null ? ` · ${capacity} from levelling` : ''}
            {freeBook.length > 0 ? ` · ${freeBook.length} free` : ''}
          </span>
          <span className="flex-1" />
          <span className={`text-smallest ${preparedFull ? 'text-warning' : 'text-muted'}`}>
            Prepared {preparedCount}
            {Number.isFinite(spellsCap) ? `/${spellsCap}` : ''}
          </span>
        </div>
      ) : Number.isFinite(spellsCap) ? (
        <span className="text-smallest text-muted">
          Prepared spells {spells.known.length}/{spellsCap}
        </span>
      ) : null}

      {top === 0 ? <span className="text-smaller italic text-faint">No spell slots yet.</span> : null}

      {Array.from({ length: top }, (_, i) => i + 1).map(rank => {
        // Adding is offered up to the highest rank it prepares, which is the
        // web panel's rule: you learn spells you can cast.
        const addable = canAddSpell && rank <= maxRank
        const listed = knownByRank.get(rank) ?? []
        // Above what the class prepares at its level. Said, never removed: the
        // player may be mid-change, or the table's ruling may allow it.
        const above = !!of && !!caster && rank > maxRank
        if (above && listed.length === 0) return null
        return (
          <LevelCard
            key={rank}
            title={LEVEL_LABEL(rank)}
            of={of}
            sub={slotsLeft(props, rank)}
            action={
              addable ? (
                <AddButton
                  open={picking === rank}
                  busy={busy}
                  label={spellbook ? 'Add to book' : 'Add'}
                  onToggle={() => setPicking(p => (p === rank ? null : rank))}
                />
              ) : null
            }
          >
            {above ? (
              <p className="m-0 px-2.5 py-1.5 text-smaller text-warning">
                Too high for this class: {name} {caster.level} prepares up to {ORDINAL[maxRank]} level.
              </p>
            ) : null}
            {listed.length === 0 && picking !== rank ? <CardNote>None yet.</CardNote> : null}
            {picking === rank ? (
              <AddPicker
                level={rank}
                classNames={[...lists, ...extras.lists]}
                expanded={expanded}
                known={known}
                busy={busy}
                onAdd={add}
              />
            ) : null}
            {listed.map(s => {
              const row = index?.find(s.name, s.id) ?? null
              const prepared = preparedIds.has(s.id)
              // An unprepared spell in a book casts only as a ritual, and only
              // for a caster whose book allows that (Ritual Adept).
              const ready = !spellbook || prepared
              return (
                <SpellLine
                  key={s.id}
                  name={s.name}
                  row={row}
                  dim={!!spellbook && !prepared}
                  {...castFor(props, s.name, row, rank, ready, ready || !!spellbook?.ritualAdept, casting)}
                  concentrating={props.vitals.concentration === s.name}
                >
                  {s.freeFrom ? <span className="text-smallest text-muted">free · {s.freeFrom}</span> : null}
                  {spellbook ? (
                    <>
                      {!prepared && spellbook.ritualAdept && row?.ritual ? (
                        <span className="text-smallest text-faint">castable as a ritual</span>
                      ) : null}
                      <label className="flex items-center gap-1 text-smallest text-muted">
                        <input
                          type="checkbox"
                          checked={prepared}
                          disabled={busy || (!prepared && preparedFull)}
                          onChange={() => edit(j => setSpellPrepared(j, s.id, !prepared))}
                        />
                        prepared
                      </label>
                    </>
                  ) : null}
                  {s.freeFrom ? null : (
                    <RemoveButton name={s.name} busy={busy} onRemove={() => remove('known', s.id)} />
                  )}
                </SpellLine>
              )
            })}
          </LevelCard>
        )
      })}
    </>
  )

  if (!of) return body
  return (
    <section aria-label={`${of} spells`} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="m-0 font-bold text-normal">{of}</h2>
        {casting && sheet.casting_classes ? (
          <span className="font-mono text-smaller text-muted">
            {casting.ability} · DC {casting.dc} · {fmtMod(casting.attack)} to hit
          </span>
        ) : null}
      </div>
      {body}
    </section>
  )
}
