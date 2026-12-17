// The homebrew monster builder's fields (MYDND-341): identity, CR benchmark
// hints, combat & speeds, 6-score ability grid, saves/skills/defences, and the
// five statblock entry lists with a lightweight attack-snippet helper.

import { useId } from 'react'
import { abilityMod, fmtMod } from '@vault/derive/dnd5e.js'

import { crToPb, crToXp, humanise, isScalableCr, parseCr, SKILL_TO_ABILITY } from '../../compendium'
import {
  attackSnippet,
  crBenchmark,
  MONSTER_ABILITY_SHORT,
  MONSTER_ALIGNMENTS,
  MONSTER_CRS,
  MONSTER_SAVE_KEYS,
  MONSTER_SIZES,
  MONSTER_SKILL_KEYS,
  MONSTER_TYPES,
  suggestedInitiative,
  suggestedPassive,
  type MonsterBonusForm,
  type MonsterEntryForm,
  type MonsterForm,
} from '../model/monster'
import { CheckField, SelectField, TextArea, TextField } from './fields'

const whole = (s: string): number | null => (/^-?\d+$/.test(s.trim()) ? Number(s.trim()) : null)

const SAVE_INDEX: Readonly<Record<string, number>> = {
  strength: 0,
  dexterity: 1,
  constitution: 2,
  intelligence: 3,
  wisdom: 4,
  charisma: 5,
}

const ABIL_INDEX: Readonly<Record<string, number>> = { str: 0, dex: 1, con: 2, int: 3, wis: 4, cha: 5 }

export function MonsterFields({ form, set }: { form: MonsterForm; set: (patch: Partial<MonsterForm>) => void }) {
  const typeListId = useId()
  const alignListId = useId()
  const bench = crBenchmark(form.cr)
  const crNum = parseCr(form.cr)
  const pb = isScalableCr(crNum) ? crToPb(crNum) : 2

  const handleCrChange = (nextCr: string) => {
    const prevStd = crToXp(parseCr(form.cr))
    const nextStd = crToXp(parseCr(nextCr))
    const patch: Partial<MonsterForm> = { cr: nextCr }
    // Update XP automatically when it was blank or still matched the previous CR's table XP.
    if (form.xp.trim() === '' || (prevStd !== null && form.xp.trim() === String(prevStd))) {
      patch.xp = nextStd === null ? '' : String(nextStd)
    }
    set(patch)
  }

  const handleStatChange = (index: number, value: string) => {
    const nextStats: MonsterForm['stats'] = [...form.stats]
    const prevDex = form.stats[1]
    const prevWis = form.stats[4]
    nextStats[index] = value
    const patch: Partial<MonsterForm> = { stats: nextStats }

    // Auto-suggest Initiative from DEX until the GM edits it to something else.
    if (index === 1) {
      const prevAuto = suggestedInitiative(prevDex)
      if (form.initiative.trim() === '' || form.initiative.trim() === prevAuto) {
        patch.initiative = suggestedInitiative(value)
      }
    }
    // Auto-suggest Passive Perception from WIS (when Perception skill isn't overriding it).
    if (index === 4) {
      const prevAuto = suggestedPassive(prevWis, form.skillsaves)
      if (form.passive.trim() === '' || form.passive.trim() === prevAuto) {
        patch.passive = suggestedPassive(value, form.skillsaves)
      }
    }
    set(patch)
  }

  const handleSkillsChange = (nextSkills: MonsterBonusForm[]) => {
    const patch: Partial<MonsterForm> = { skillsaves: nextSkills }
    const prevAuto = suggestedPassive(form.stats[4], form.skillsaves)
    if (form.passive.trim() === '' || form.passive.trim() === prevAuto) {
      patch.passive = suggestedPassive(form.stats[4], nextSkills)
    }
    set(patch)
  }

  const defaultSaveBonus = (key: string): string => {
    const idx = SAVE_INDEX[key]
    const score = idx !== undefined ? whole(form.stats[idx]) : null
    const mod = score !== null && score >= 1 && score <= 30 ? abilityMod(score) : 0
    return String(mod + pb)
  }

  const defaultSkillBonus = (key: string): string => {
    const abil = SKILL_TO_ABILITY[key]
    const idx = abil ? ABIL_INDEX[abil] : undefined
    const score = idx !== undefined ? whole(form.stats[idx]) : null
    const mod = score !== null && score >= 1 && score <= 30 ? abilityMod(score) : 0
    return String(mod + pb)
  }

  const initPlaceholder = suggestedInitiative(form.stats[1]) || '+0 (10)'
  const passivePlaceholder = suggestedPassive(form.stats[4], form.skillsaves) || '10'

  return (
    <>
      <div className="bst-nb-grid">
        <SelectField label="Size" value={form.size} options={MONSTER_SIZES} onChange={size => set({ size })} />
        <TextField label="Creature type" value={form.creatureType} list={typeListId} placeholder="beast" onChange={creatureType => set({ creatureType })} />
        <datalist id={typeListId}>
          {MONSTER_TYPES.map(t => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <TextField label="Alignment" value={form.alignment} list={alignListId} placeholder="Unaligned" onChange={alignment => set({ alignment })} />
        <datalist id={alignListId}>
          {MONSTER_ALIGNMENTS.map(a => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </div>

      <div className="bst-nb-grid">
        <SelectField
          label="Challenge Rating"
          value={form.cr}
          options={MONSTER_CRS.map(c => ({ value: c, label: c === '—' ? '— (No CR)' : `CR ${c}` }))}
          onChange={handleCrChange}
        />
        <TextField label="XP" value={form.xp} inputMode="numeric" placeholder="200" onChange={xp => set({ xp })} />
        <div className="bst-nb-row bst-nb-row--end">
          <CheckField label="Spellcasting" checked={form.spellcasting} onChange={spellcasting => set({ spellcasting })} />
        </div>
      </div>

      {bench ? (
        <p className="bst-nb-hint bst-nb-bench">
          DMG CR {form.cr} guide: PB +{bench.pb} · AC {bench.ac} · HP {bench.hp[0]}–{bench.hp[1]} · Atk +{bench.atk} · DC {bench.dc} · DPR {bench.dpr[0]}–{bench.dpr[1]}
        </p>
      ) : null}

      <fieldset className="bst-nb-fieldset bst-nb-box">
        <legend className="bst-nb-h">Combat &amp; movement</legend>
        <div className="bst-nb-grid">
          <TextField label="Armor Class" value={form.ac} inputMode="numeric" placeholder="13" onChange={ac => set({ ac })} />
          <TextField label="AC note (optional)" value={form.acNote} placeholder="natural armor" onChange={acNote => set({ acNote })} />
          <TextField label="Hit Points" value={form.hp} inputMode="numeric" placeholder="22" onChange={hp => set({ hp })} />
          <TextField label="Hit dice (optional)" value={form.hitDice} mono placeholder="4d8 + 4" onChange={hitDice => set({ hitDice })} />
          <TextField label="Initiative" value={form.initiative} mono placeholder={initPlaceholder} onChange={initiative => set({ initiative })} />
        </div>
        <div className="bst-nb-grid">
          <TextField label="Walk (ft.)" value={form.walkSpeed} inputMode="numeric" placeholder="30" onChange={walkSpeed => set({ walkSpeed })} />
          <TextField
            label="Fly (ft.)"
            value={form.flySpeed}
            inputMode="numeric"
            onChange={flySpeed => set(flySpeed.trim() === '' ? { flySpeed, hover: false } : { flySpeed })}
          />
          <TextField label="Swim (ft.)" value={form.swimSpeed} inputMode="numeric" onChange={swimSpeed => set({ swimSpeed })} />
          <TextField label="Climb (ft.)" value={form.climbSpeed} inputMode="numeric" onChange={climbSpeed => set({ climbSpeed })} />
          <TextField label="Burrow (ft.)" value={form.burrowSpeed} inputMode="numeric" onChange={burrowSpeed => set({ burrowSpeed })} />
        </div>
        {form.flySpeed.trim() !== '' ? (
          <CheckField label="Hover (fly speed)" checked={form.hover} onChange={hover => set({ hover })} />
        ) : null}
      </fieldset>

      <fieldset className="bst-nb-fieldset bst-nb-box">
        <legend className="bst-nb-h">Ability scores</legend>
        <div className="bst-nb-abilities">
          {MONSTER_ABILITY_SHORT.map((short, i) => (
            <AbilityInput key={short} label={short} value={form.stats[i]} onChange={v => handleStatChange(i, v)} />
          ))}
        </div>
      </fieldset>

      <fieldset className="bst-nb-fieldset bst-nb-box">
        <legend className="bst-nb-h">Proficiencies, senses &amp; defences</legend>
        <BonusList
          title="Saving throws"
          noun="Save"
          addLabel="+ Saving throw"
          rows={form.saves}
          options={MONSTER_SAVE_KEYS}
          defaultBonus={defaultSaveBonus}
          onChange={saves => set({ saves })}
        />
        <BonusList
          title="Skills"
          noun="Skill"
          addLabel="+ Skill"
          rows={form.skillsaves}
          options={MONSTER_SKILL_KEYS}
          defaultBonus={defaultSkillBonus}
          preferredFirst="perception"
          onChange={handleSkillsChange}
        />
        <div className="bst-nb-grid">
          <TextField label="Damage resistances" value={form.resistances} placeholder="Fire, Cold" onChange={resistances => set({ resistances })} />
          <TextField label="Damage immunities" value={form.immunities} placeholder="Poison" onChange={immunities => set({ immunities })} />
          <TextField label="Damage vulnerabilities" value={form.vulnerabilities} placeholder="Radiant" onChange={vulnerabilities => set({ vulnerabilities })} />
          <TextField
            label="Condition immunities"
            value={form.conditionImmunities}
            placeholder="Charmed, Frightened"
            onChange={conditionImmunities => set({ conditionImmunities })}
          />
        </div>
        <div className="bst-nb-grid">
          <TextField label="Senses" value={form.senses} placeholder="Darkvision 60 ft." onChange={senses => set({ senses })} />
          <TextField label="Passive Perception" value={form.passive} inputMode="numeric" placeholder={passivePlaceholder} onChange={passive => set({ passive })} />
          <TextField label="Languages" value={form.languages} placeholder="Common, Draconic" onChange={languages => set({ languages })} />
        </div>
        <TextField
          label="Token art (optional)"
          value={form.image}
          mono
          placeholder="Homebrew/Bestiary/images/ember-moth.webp"
          hint="Vault image path. Set from the Bestiary after saving; Edit preserves it."
          onChange={image => set({ image })}
        />
      </fieldset>

      <EntryList
        id="bst-nb-m-traits"
        title="Traits"
        noun="Trait"
        items={form.traits}
        onChange={traits => set({ traits })}
      />

      <EntryList
        id="bst-nb-m-actions"
        title="Actions"
        noun="Action"
        items={form.actions}
        onChange={actions => set({ actions })}
        attackTemplate={() => attackSnippet(form)}
        hint="Attack lines like *Melee Attack Roll:* +5, reach 5 ft. *Hit:* 6 (1d6 + 3) Slashing damage. turn into roll chips automatically."
      />

      <EntryList
        id="bst-nb-m-bonus"
        title="Bonus actions"
        noun="Bonus action"
        items={form.bonusActions}
        onChange={bonusActions => set({ bonusActions })}
      />

      <EntryList
        id="bst-nb-m-reactions"
        title="Reactions"
        noun="Reaction"
        items={form.reactions}
        onChange={reactions => set({ reactions })}
      />

      <EntryList
        id="bst-nb-m-legendary"
        title="Legendary actions"
        noun="Legendary action"
        items={form.legendaryActions}
        onChange={legendaryActions => set({ legendaryActions })}
        hint="Adding any legendary action marks the monster as legendary on its Bestiary card."
        before={
          form.legendaryActions.length > 0 || form.legendaryDescription.trim() !== '' ? (
            <TextArea
              label="Legendary actions introduction (optional)"
              rows={2}
              value={form.legendaryDescription}
              onChange={legendaryDescription => set({ legendaryDescription })}
              hint="Shown above the legendary actions list."
            />
          ) : null
        }
      />
    </>
  )
}

function AbilityInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId()
  const score = whole(value)
  const mod = score !== null && score >= 1 && score <= 30 ? fmtMod(abilityMod(score)) : '—'
  return (
    <div className="bst-nb-ability">
      <label className="bst-field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="bst-plain bst-input bst-nb-input bst-nb-ability-input"
        inputMode="numeric"
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <span className="bst-nb-hint bst-nb-mono" aria-label={`${label} modifier ${mod}`}>
        {mod}
      </span>
    </div>
  )
}

function BonusList({
  title,
  noun,
  addLabel,
  rows,
  options,
  defaultBonus,
  preferredFirst,
  onChange,
}: {
  title: string
  noun: string
  addLabel: string
  rows: MonsterBonusForm[]
  options: readonly string[]
  defaultBonus: (key: string) => string
  preferredFirst?: string
  onChange: (rows: MonsterBonusForm[]) => void
}) {
  const taken = new Set(rows.map(r => r.key.toLowerCase()))
  const nextKey =
    (preferredFirst && !taken.has(preferredFirst) ? preferredFirst : options.find(o => !taken.has(o))) ?? options[0]

  const patch = (i: number, p: Partial<MonsterBonusForm>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))

  return (
    <div className="bst-nb-section">
      <div className="bst-nb-row bst-nb-row--wrap">
        <span className="bst-field-label">{title}</span>
        <span className="bst-nb-spacer" />
        <button
          type="button"
          className="bst-plain bst-btn-secondary bst-btn-sm"
          disabled={rows.length >= options.length}
          onClick={() => onChange([...rows, { key: nextKey, bonus: defaultBonus(nextKey) }])}
        >
          {addLabel}
        </button>
      </div>
      {rows.map((row, i) => (
        <BonusRow
          key={`${row.key}-${i}`}
          noun={noun}
          row={row}
          options={options}
          onChange={p => patch(i, p)}
          onRemove={() => onChange(rows.filter((_, j) => j !== i))}
        />
      ))}
    </div>
  )
}

function BonusRow({
  noun,
  row,
  options,
  onChange,
  onRemove,
}: {
  noun: string
  row: MonsterBonusForm
  options: readonly string[]
  onChange: (patch: Partial<MonsterBonusForm>) => void
  onRemove: () => void
}) {
  const selectId = useId()
  const bonusId = useId()
  const label = humanise(row.key) || noun
  return (
    <div className="bst-nb-row bst-nb-row--wrap">
      <label className="sr-only" htmlFor={selectId}>
        {noun} stat
      </label>
      <select
        id={selectId}
        className="bst-plain bst-select bst-nb-input bst-nb-grow"
        value={row.key}
        onChange={e => onChange({ key: e.target.value })}
      >
        {options.map(opt => (
          <option key={opt} value={opt}>
            {humanise(opt)}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor={bonusId}>
        {label} bonus
      </label>
      <input
        id={bonusId}
        className="bst-plain bst-input bst-nb-input bst-nb-mono bst-nb-bonus"
        value={row.bonus}
        placeholder="+5"
        onChange={e => onChange({ bonus: e.target.value })}
      />
      <button type="button" className="bst-plain bst-btn-ghost bst-btn-sm" aria-label={`Remove ${label} ${noun.toLowerCase()}`} onClick={onRemove}>
        ✕
      </button>
    </div>
  )
}

function EntryList({
  id,
  title,
  noun,
  items,
  onChange,
  attackTemplate,
  hint,
  before,
}: {
  id: string
  title: string
  noun: string
  items: MonsterEntryForm[]
  onChange: (items: MonsterEntryForm[]) => void
  attackTemplate?: () => string
  hint?: string
  before?: React.ReactNode
}) {
  const move = (i: number, by: -1 | 1) => {
    const next = [...items]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    onChange(next)
  }
  const patch = (i: number, p: Partial<MonsterEntryForm>) => onChange(items.map((item, j) => (j === i ? { ...item, ...p } : item)))

  return (
    <section className="bst-nb-section" aria-labelledby={id}>
      <div className="bst-nb-row bst-nb-row--wrap">
        <h2 id={id} className="bst-nb-h">
          {title}
        </h2>
        <span className="bst-nb-hint">{items.length}</span>
      </div>
      {before}
      {items.map((item, i) => {
        const name = item.name.trim() || `${noun} ${i + 1}`
        return (
          <section key={i} className="bst-nb-card" aria-label={name}>
            <div className="bst-nb-row bst-nb-row--end">
              <div className="bst-nb-grow">
                <TextField label={`${noun} name`} value={item.name} onChange={v => patch(i, { name: v })} />
              </div>
              <button type="button" className="bst-plain bst-btn-ghost bst-btn-sm" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                type="button"
                className="bst-plain bst-btn-ghost bst-btn-sm"
                aria-label={`Move ${name} down`}
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="bst-plain bst-btn-ghost bst-btn-sm"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
            <TextArea label="Description" rows={3} value={item.desc} onChange={desc => patch(i, { desc })} />
            {attackTemplate ? (
              <div className="bst-nb-row">
                <button
                  type="button"
                  className="bst-plain bst-btn-secondary bst-btn-sm"
                  onClick={() => {
                    const snippet = attackTemplate()
                    patch(i, { desc: item.desc.trim() ? `${item.desc.trimEnd()}\n${snippet}` : snippet })
                  }}
                >
                  Insert attack
                </button>
              </div>
            ) : null}
          </section>
        )
      })}
      <button type="button" className="bst-plain bst-btn-secondary bst-btn-sm bst-nb-self-start" onClick={() => onChange([...items, { name: '', desc: '' }])}>
        + {noun}
      </button>
      {hint ? <p className="bst-nb-hint">{hint}</p> : null}
    </section>
  )
}
