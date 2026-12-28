// A Vault character's own spells, which it can add, remove and prepare.

import { useEffect, useMemo, useState } from 'react'
import { Notice } from 'obsidian'

import { useCompendium, useSpellIndex } from '../../../compendium/host'
import type { ClassFence, SubclassFence } from '../../../compendium'
import {
  type VaultCharacterJson,
  addPickerLists,
  casterCaps,
  castingClasses,
  classSpellExtras,
  slotTable,
  type SpellOwner,
  spellOwner,
  type StoredSpell,
} from '../../../characterModel'
import { ReadFailed, useDetails } from '../../../platform/host'
import { useCharacters } from '../context'

import type { SpellPanelProps, Loaded } from './types'
import { ClassSpells } from './classSpells'
import { SheetSpells } from './sheetSpells'
import { reasonOf, reported } from '../../../platform'

// A Vault character's own spells, which it can add, remove and prepare.
// One file of the sheet's spell panel (MYDND-197); index.ts says what the panel is.

export function VaultSpells(props: SpellPanelProps) {
  const { notePath, generation } = props
  const { characters } = useCharacters()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const key = `${notePath}:${generation}`

  // Re-read on every generation: a write here comes back as a vault change, and
  // that is what redraws the list — no copy of it is kept in React (ADR 0003).
  useEffect(() => {
    let cancelled = false
    async function run() {
      try {
        const json = await characters.readVaultCharacter(notePath)
        if (!cancelled) setLoaded({ key, json, error: null })
      } catch (err) {
        if (!cancelled) setLoaded({ key, json: null, error: reported('SEB624', reasonOf(err), err) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [characters, notePath, key])

  // The last answer stays up while the next generation is read, so a write does
  // not flash the read-only list in between.
  if (!loaded) return <SheetSpells {...props} />
  if (!loaded.json) {
    return (
      <>
        <p className="text-smaller text-error">Spells cannot be edited: {loaded.error}</p>
        <SheetSpells {...props} />
      </>
    )
  }
  return <VaultSpellEditor {...props} json={loaded.json} />
}

/**
 * One section per casting class (MYDND-401), because that is how the 2024 rules
 * prepare spells: each class from its own list, off its own ability, up to its
 * own caps and its own highest rank. With one casting class there is one
 * section and no heading, as there always was.
 */
function VaultSpellEditor(props: SpellPanelProps & { json: VaultCharacterJson }) {
  const { sheet, notePath, json } = props
  const compendium = useCompendium()
  const { characters, saveVaultCharacter, rebuildVaultCharacter } = useCharacters()
  const index = useSpellIndex()
  const [writing, setWriting] = useState(false)

  const classes = castingClasses(json)
  const classIds = classes.map(c => c.id).filter((id): id is string => !!id)
  const { details, loading, error } = useDetails(compendium.classes, classIds)
  const fences = useMemo(() => {
    const out = new Map<string, ClassFence | null>()
    for (const [id, d] of details) out.set(id, d?.fence ?? null)
    return out
  }, [details])
  // An Eldritch Knight's caps are on its subclass's note (MYDND-182).
  const subclassIds = classes.map(c => c.subclass?.id).filter((id): id is string => !!id)
  const { details: subDetails, loading: subLoading, error: subError } = useDetails(compendium.subclasses, subclassIds)
  const subclassFences = useMemo(() => {
    const out = new Map<string, SubclassFence | null>()
    for (const [id, d] of subDetails) out.set(id, (d?.fence as SubclassFence | undefined) ?? null)
    return out
  }, [subDetails])
  const casters = useMemo(() => casterCaps(json, fences, subclassFences), [json, fences, subclassFences])

  // Which class each stored spell is: what it says, or the class whose list has it.
  const owners = classes.map((c): SpellOwner => ({ id: c.id ?? '', list: addPickerLists([c], casters)[0] ?? '' }))
  const ownerOf = (s: StoredSpell): string | null => spellOwner(s, owners, x => index?.find(x.name, x.id)?.classes)

  const busy = props.busy || writing

  /**
   * One edit: read the note fresh, change its `spells`, save. Read here rather
   * than from `json` above so an edit never writes back a list another write has
   * since changed. `saveVaultCharacter` puts its own failure on screen.
   */
  const edit = (change: (j: VaultCharacterJson) => VaultCharacterJson): void => {
    if (busy) return
    setWriting(true)
    void (async () => {
      try {
        const current = await characters.readVaultCharacter(notePath)
        await saveVaultCharacter(change(current), notePath, current)
      } catch (err) {
        new Notice(reported('ED5RZH', `Could not change ${notePath}'s spells: ${reasonOf(err)}`, err))
      } finally {
        setWriting(false)
      }
    })()
  }

  const multiclass = classes.length > 1
  const stale = !slotTable(sheet)
    ? 'This sheet was projected before it counted spell slots.'
    : multiclass && !sheet.casting_classes
      ? 'This sheet was projected before it kept a DC for each class.'
      : null
  const sections = classes.length > 0 ? classes : [null]

  return (
    <>
      {[error, subError].map(e => (e ? <ReadFailed key={e} error={e} /> : null))}
      {stale ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-smaller text-warning">{stale}</span>
          <button type="button" disabled={busy} onClick={() => void rebuildVaultCharacter(notePath)}>
            Rebuild sheet
          </button>
        </div>
      ) : null}
      {sections.map((cls, i) => (
        <ClassSpells
          key={cls?.id ?? i}
          {...props}
          busy={busy}
          edit={edit}
          cls={cls}
          caster={casters.find(k => k.id === (cls?.id ?? null)) ?? null}
          // An Eldritch Knight adds Wizard spells, not Fighter ones (MYDND-279).
          list={owners[i]?.list || null}
          subclassFence={cls?.subclass?.id ? (subclassFences.get(cls.subclass.id) ?? null) : null}
          loading={loading || subLoading}
          extras={
            multiclass && cls?.id
              ? classSpellExtras(sheet, classes, cls.id)
              : { bonusCantrips: sheet.bonus_cantrips ?? 0, lists: sheet.spell_list_classes ?? [] }
          }
          ownerOf={multiclass ? ownerOf : null}
        />
      ))}
    </>
  )
}
