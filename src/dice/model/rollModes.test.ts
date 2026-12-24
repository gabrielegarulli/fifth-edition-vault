import { describe, expect, it } from 'vitest'

import { applyPenalty, describeRollMode, rollModes, rollWithMode } from './rollModes'

const check = (ability: string) => ({ kind: 'check' as const, ability })
const save = (ability: string) => ({ kind: 'save' as const, ability })
const attack = { kind: 'attack' as const }

describe('rollModes (MYDND-45)', () => {
  it('puts a Poisoned character at disadvantage on checks and attacks, not saves', () => {
    const at = rollModes([], [], ['poisoned'])
    expect(at(check('DEX')).mode).toBe('disadvantage')
    expect(at(attack).mode).toBe('disadvantage')
    expect(at(save('CON')).mode).toBeNull()
    expect(at(check('DEX')).disadvantage).toEqual(['Poisoned'])
  })

  it('narrows Restrained to Dexterity saves', () => {
    const at = rollModes([], [], ['Restrained'])
    expect(at(save('DEX')).mode).toBe('disadvantage')
    expect(at(save('STR')).mode).toBeNull()
  })

  it('cancels advantage against disadvantage, and says both', () => {
    const at = rollModes([], [], ['poisoned', 'invisible'])
    const info = at(attack)
    expect(info.mode).toBeNull()
    expect(describeRollMode(info, 'attack rolls')).toMatch(/cancel.*Invisible, Poisoned/)
  })

  it('leaves out conditions that are not a mode', () => {
    // Exhaustion is a penalty, Stunned an automatic failure: neither is a roll mode.
    const at = rollModes([], [], ['exhaustion', 'stunned', 'grappled', 'bleeding'])
    for (const t of [check('STR'), save('DEX'), attack]) expect(at(t).mode).toBeNull()
  })

  it('reads an effect, gated on activation, and names its source', () => {
    const rage = {
      type: 'ability_check_advantage',
      ability: 'str',
      source: 'Rage',
      activation: 'activated',
      sourceKind: 'feature',
      sourceFeatureId: 'rage',
    }
    expect(rollModes([rage], [], [])(check('STR')).mode).toBeNull()
    const on = rollModes([rage], ['rage'], [])
    expect(on(check('STR'))).toEqual({ mode: 'advantage', advantage: ['Rage'], disadvantage: [], penalty: 0, penaltySource: null })
    expect(on(check('DEX')).mode).toBeNull()
  })

  it('ignores a save advantage narrowed to a condition, and an attack narrowed to a weapon', () => {
    const effects = [
      { type: 'saving_throw_advantage', condition: 'frightened', source: 'Brave' },
      { type: 'attack_roll_advantage', weapon: { property: 'heavy' }, source: 'Reckless' },
    ]
    const at = rollModes(effects, [], [])
    expect(at(save('WIS')).mode).toBeNull()
    expect(at(attack).mode).toBeNull()
  })

  // MYDND-118. The exporter's exact shape for War Caster's Concentration benefit.
  const warCaster = {
    type: 'saving_throw_advantage',
    ability: 'con',
    trigger: 'to maintain Concentration',
    source: 'War Caster',
  }
  const concentrationSave = { kind: 'save' as const, ability: 'CON', concentration: true }

  it("gives War Caster's advantage to the concentration save, and not to a plain Con save", () => {
    const at = rollModes([warCaster], [], [])
    expect(at(concentrationSave)).toEqual({ mode: 'advantage', advantage: ['War Caster'], disadvantage: [], penalty: 0, penaltySource: null })
    expect(at(save('CON')).mode).toBeNull()
    expect(at(save('WIS')).mode).toBeNull()
    expect(describeRollMode(at(concentrationSave), 'this concentration save')).toBe(
      'Advantage on this concentration save — War Caster',
    )
  })

  it('lets an unqualified Con save advantage reach the concentration save too', () => {
    const at = rollModes([{ type: 'saving_throw_advantage', ability: 'con', source: 'Blessing' }], [], [])
    expect(at(concentrationSave).mode).toBe('advantage')
  })

  it('ignores any other passive trigger, but honours an activated one (Actor)', () => {
    const passive = { type: 'ability_check_advantage', ability: 'cha', trigger: 'to convince others', source: 'X' }
    expect(rollModes([passive], [], [])(check('CHA')).mode).toBeNull()
    const actor = {
      ...passive,
      source: 'Actor',
      activation: 'activated',
      sourceKind: 'feat',
      sourceFeatureId: 'actor',
      benefitKey: 'impersonation',
    }
    expect(rollModes([actor], ['feat:actor:impersonation'], [])(check('CHA')).mode).toBe('advantage')
  })
})

describe('Advantage on Initiative (MYDND-265)', () => {
  const initiative = { kind: 'check' as const, ability: 'DEX', initiative: true }
  const feral = [{ type: 'initiative_advantage', source: 'Feral Instinct' }]

  it('reaches the Initiative roll and nothing else', () => {
    const at = rollModes(feral, [], [])
    expect(at(initiative)).toMatchObject({ mode: 'advantage', advantage: ['Feral Instinct'] })
    expect(at(check('DEX')).mode).toBeNull()
    expect(at(save('DEX')).mode).toBeNull()
    expect(at(attack).mode).toBeNull()
  })

  it('is a Dexterity check, so what reaches one reaches Initiative too', () => {
    const at = rollModes([{ type: 'ability_check_advantage', ability: 'dex', source: 'X' }], [], ['poisoned'])
    expect(at(initiative).mode).toBeNull()
    expect(describeRollMode(at(initiative), 'initiative')).toMatch(/cancel/)
  })
})

describe('conditions on Initiative (MYDND-393)', () => {
  const initiative = { kind: 'check' as const, ability: 'DEX', initiative: true }

  it('gives an Invisible character Advantage on Initiative, beside its attacks, and on no other check', () => {
    const at = rollModes([], [], ['invisible'])
    expect(at(initiative)).toMatchObject({ mode: 'advantage', advantage: ['Invisible'] })
    expect(at(attack).mode).toBe('advantage')
    expect(at(check('DEX')).mode).toBeNull()
  })

  it.each(['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'])(
    'puts a %s character at Disadvantage on Initiative and names it, on no other roll',
    condition => {
      const at = rollModes([], [], [condition.toLowerCase()])
      expect(at(initiative)).toMatchObject({ mode: 'disadvantage', disadvantage: [condition] })
      expect(at(check('DEX')).mode).toBeNull()
      expect(at(save('DEX')).mode).toBeNull()
      expect(at(attack).mode).toBeNull()
    },
  )

  it('names Stunned and Incapacitated both when both are declared, as one disadvantage', () => {
    const info = rollModes([], [], ['stunned', 'incapacitated'])(initiative)
    expect(info).toMatchObject({ mode: 'disadvantage', disadvantage: ['Stunned', 'Incapacitated'] })
    expect(describeRollMode(info, 'initiative')).toBe('Disadvantage on initiative — Stunned, Incapacitated')
  })

  it('cancels Invisible against Stunned on Initiative', () => {
    const info = rollModes([], [], ['invisible', 'stunned'])(initiative)
    expect(info.mode).toBeNull()
    expect(describeRollMode(info, 'initiative')).toMatch(/cancel.*Invisible, Stunned/)
  })
})


// MYDND-278: a skill's own effect, and a line's own disadvantage.
describe('what one Initiative roll carries itself (MYDND-404)', () => {
  const surprised = { kind: 'check', ability: 'DEX', initiative: true, disadvantage: ['Surprised'] } as const

  it('is Disadvantage for a surprised combatant, and cancels with Feral Instinct', () => {
    expect(rollModes([], [], [])(surprised)).toMatchObject({ mode: 'disadvantage', disadvantage: ['Surprised'] })
    const feral = rollModes([{ type: 'initiative_advantage', source: 'Feral Instinct' }], [], [])
    expect(feral(surprised)).toMatchObject({ mode: null, advantage: ['Feral Instinct'], disadvantage: ['Surprised'] })
  })

  it('is Advantage from a stat block', () => {
    expect(
      rollModes([], [], [])({ kind: 'check', ability: 'DEX', initiative: true, advantage: ['Stat block'] }),
    ).toMatchObject({ mode: 'advantage', advantage: ['Stat block'] })
  })

  it('becomes the modifier and the key for a roll with no chip', () => {
    const at = rollModes([], [], ['Invisible'], 2)
    expect(rollWithMode(3, at({ kind: 'check', ability: 'DEX', initiative: true }))).toEqual({
      expr: '-1',
      modifiers: { shiftKey: true, altKey: false },
    })
    expect(rollWithMode(3, rollModes([], [], [])(surprised))).toEqual({
      expr: '+3',
      modifiers: { shiftKey: false, altKey: true },
    })
  })
})

describe('an effect narrowed to a skill', () => {
  const stealthy = [{ type: 'ability_check_disadvantage', ability: 'dex', skill: 'stealth', source: 'Chain Mail' }]

  it('reaches that skill’s check and no other Dexterity check', () => {
    const at = rollModes(stealthy, [], [])
    expect(at({ kind: 'check', ability: 'DEX', skill: 'Stealth' }).mode).toBe('disadvantage')
    expect(at({ kind: 'check', ability: 'DEX', skill: 'Acrobatics' }).mode).toBeNull()
    expect(at(check('DEX')).mode).toBeNull()
  })

  it('cancels against a skill advantage from another item', () => {
    const at = rollModes([...stealthy, { type: 'ability_check_advantage', ability: 'dex', skill: 'stealth', source: 'Boots' }], [], [])
    expect(at({ kind: 'check', ability: 'DEX', skill: 'Stealth' })).toEqual({
      mode: null,
      advantage: ['Boots'],
      disadvantage: ['Chain Mail'],
      penalty: 0,
      penaltySource: null,
    })
  })
})

describe('an attack line’s own disadvantage', () => {
  it('joins the sheet’s mode, and names its source', () => {
    const at = rollModes([], [], [])
    expect(at({ kind: 'attack', disadvantage: ['Unproficient armour (Plate)'] })).toEqual({
      mode: 'disadvantage',
      advantage: [],
      disadvantage: ['Unproficient armour (Plate)'],
      penalty: 0,
      penaltySource: null,
    })
    expect(at(attack).mode).toBeNull()
  })
})

describe('Exhaustion is −2 per level on every d20 Test (MYDND-310)', () => {
  it('reaches checks, initiative, skills, saves, the concentration save and attacks', () => {
    const at = rollModes([], [], [], 3)
    const targets = [
      check('STR'),
      { kind: 'check' as const, ability: 'DEX', initiative: true },
      { kind: 'check' as const, ability: 'DEX', skill: 'Stealth' },
      save('WIS'),
      { kind: 'save' as const, ability: 'CON', concentration: true },
      attack,
    ]
    for (const t of targets) {
      expect(at(t).penalty).toBe(-6)
      expect(at(t).penaltySource).toBe('Exhaustion 3')
      // A penalty is not a mode: it never pre-selects disadvantage.
      expect(at(t).mode).toBeNull()
    }
  })

  it('is nothing at 0, and clamps a hand-edited level to 6', () => {
    expect(rollModes([], [], [], 0)(attack)).toMatchObject({ penalty: 0, penaltySource: null })
    expect(rollModes([], [], [])(attack).penalty).toBe(0)
    expect(rollModes([], [], [], 40)(attack)).toMatchObject({ penalty: -12, penaltySource: 'Exhaustion 6' })
    expect(rollModes([], [], [], Number.NaN)(attack).penalty).toBe(0)
  })

  it('names the penalty beside a mode, and alone', () => {
    const both = rollModes([], [], ['poisoned'], 2)(check('DEX'))
    expect(describeRollMode(both, 'Dexterity checks')).toBe(
      'Disadvantage on Dexterity checks — Poisoned. -4 to Dexterity checks — Exhaustion 2',
    )
    expect(describeRollMode(rollModes([], [], [], 1)(save('STR')), 'Strength saves')).toBe(
      '-2 to Strength saves — Exhaustion 1',
    )
  })

  it('shifts a shown modifier, and leaves anything else alone', () => {
    expect(applyPenalty('+7', -4)).toBe('+3')
    expect(applyPenalty('+1', -4)).toBe('-3')
    expect(applyPenalty('-2', -2)).toBe('-4')
    expect(applyPenalty('−2', -2)).toBe('-4')
    expect(applyPenalty('3', -2)).toBe('+1')
    expect(applyPenalty('+7', 0)).toBe('+7')
    expect(applyPenalty('1d8+3', -2)).toBeNull()
    expect(applyPenalty('DC 15', -2)).toBeNull()
  })
})

// MYDND-438: Innate Sorcery's "Advantage on the attack rolls of Sorcerer spells you cast".
describe('Advantage on a class’s spell attacks', () => {
  const sorcery = {
    type: 'spell_attack_advantage',
    classes: ['Sorcerer'],
    source: 'Innate Sorcery',
    activation: 'activated',
    sourceKind: 'feature',
    sourceFeatureId: 'innate-sorcery',
  }
  const spell = (name: string | null) => ({ kind: 'attack' as const, spell: { class: name } })

  it('reaches that class’s spell attacks, and no weapon, other class or feat’s spell', () => {
    const at = rollModes([sorcery], ['innate-sorcery'], [])
    expect(at(spell('Sorcerer'))).toMatchObject({ mode: 'advantage', advantage: ['Innate Sorcery'] })
    for (const t of [attack, spell('Warlock'), spell(null)]) expect(at(t).mode).toBeNull()
  })

  it('does nothing until it is switched on', () => {
    expect(rollModes([sorcery], [], [])(spell('Sorcerer')).mode).toBeNull()
  })

  it('reaches every spell attack where it names no class', () => {
    const at = rollModes([{ type: 'spell_attack_advantage', source: 'Boon' }], [], [])
    expect(at(spell(null)).mode).toBe('advantage')
    expect(at(attack).mode).toBeNull()
  })

  it('leaves what reaches every attack reaching a spell’s', () => {
    expect(rollModes([], [], ['poisoned'])(spell('Sorcerer')).mode).toBe('disadvantage')
    expect(rollModes([sorcery], ['innate-sorcery'], ['poisoned'])(spell('Sorcerer')).mode).toBeNull()
  })
})

// MYDND-438: the target carries the name, "Sleight of Hand", and the effect its key.
describe('a skill of more than one word', () => {
  it('is matched by its key, sleight_of_hand', () => {
    const at = rollModes([{ type: 'ability_check_advantage', ability: 'dex', skill: 'sleight_of_hand', source: 'Gloves' }], [], [])
    expect(at({ kind: 'check', ability: 'DEX', skill: 'Sleight of Hand' }).mode).toBe('advantage')
    expect(at({ kind: 'check', ability: 'DEX', skill: 'Stealth' }).mode).toBeNull()
  })
})
