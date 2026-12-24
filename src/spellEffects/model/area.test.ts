import { describe, expect, it } from 'vitest'

import {
  followsCaster,
  areaEffectFor,
  areaGeometry,
  defaultAreaLook,
  describeArea,
  isPersistentDuration,
  parseSpellArea,
  pointInArea,
  tokensInPlacedArea,
} from './area'
import type { RawToken, SceneScale } from './beam'

const SCALE: SceneScale = { cell: 140, feetPerCell: 5 }

describe('parsing area spells from note prose (MYDND-322)', () => {
  it('reads Fireball as a 20 ft Sphere with a DEX save for half damage', () => {
    const note = [
      '---',
      'title: Fireball',
      'range: 150 feet',
      '---',
      'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
    ].join('\n')
    expect(parseSpellArea(note, '150 feet')).toEqual({
      shape: 'circle',
      kind: 'Sphere',
      sizeFeet: 20,
      origin: 'point',
      save: 'DEX',
      halfOnSave: true,
      pushFeet: null,
      pushIgnoresSize: true,
      conditions: [],
    })
  })

  it('reads Thunderwave as a self-origin 15 ft Cube with CON save, half damage and a 10 ft push', () => {
    const note =
      'Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you. On a successful save, a creature takes half as much damage only.'
    expect(parseSpellArea(note, '15 feet')).toEqual({
      shape: 'square',
      kind: 'Cube',
      sizeFeet: 15,
      origin: 'caster',
      save: 'CON',
      halfOnSave: true,
      pushFeet: 10,
      pushIgnoresSize: true,
      conditions: [],
    })
  })

  // The vault's own wording, which caps neither (MYDND-398).
  it('pushes any size on Gust of Wind and Pulse Wave, and only Large or smaller where the note says so', () => {
    const gust =
      'A Line of strong wind 60 feet long and 10 feet wide blasts from you in a direction you choose for the duration. Each creature in the Line must succeed on a Strength saving throw or be pushed 15 feet away from you in a direction following the Line.'
    expect(parseSpellArea(gust, '60 feet')).toMatchObject({
      shape: 'line',
      sizeFeet: 60,
      widthFeet: 10,
      save: 'STR',
      pushFeet: 15,
      pushIgnoresSize: true,
    })
    const pulse =
      'You create intense pressure, unleash it in a 30-foot cone, and decide whether the pressure pulls or pushes creatures and objects. Each creature in that cone must make a Constitution saving throw. And every creature that fails the save is either pulled 15 feet toward you or pushed 15 feet away from you, depending on the choice you made for the spell.'
    expect(parseSpellArea(pulse, 'Self')).toMatchObject({ shape: 'cone', save: 'CON', pushFeet: 15, pushIgnoresSize: true })
    const shriek = 'Each Large or smaller creature you choose within the 15-foot Emanation is pushed 5 feet away from you.'
    expect(parseSpellArea(shriek, 'Self')).toMatchObject({ pushFeet: 5, pushIgnoresSize: false })
  })

  it('reads Burning Hands as a 15 ft Cone originating from the caster', () => {
    const note =
      'A thin sheet of flames shoots forth from you. Each creature in a 15-foot Cone makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellArea(note, '15 feet')).toMatchObject({
      shape: 'cone',
      kind: 'Cone',
      sizeFeet: 15,
      origin: 'caster',
      save: 'DEX',
      halfOnSave: true,
    })
  })

  it('reads Lightning Bolt and older line phrasings with length and width', () => {
    const bolt =
      'A stroke of lightning forming a 100-foot-long, 5-foot-wide Line blasts out from you in a direction you choose. Each creature in the Line makes a Dexterity saving throw, taking 8d6 Lightning damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellArea(bolt, '100 feet')).toMatchObject({
      shape: 'line',
      kind: 'Line',
      sizeFeet: 100,
      widthFeet: 5,
      origin: 'caster',
      save: 'DEX',
      halfOnSave: true,
    })

    const scorcher =
      'A line of roaring flame 30 feet long and 5 feet wide emanates from you in a direction you choose. Each creature in the line must make a Dexterity saving throw, taking 3d8 fire damage on a failed save, or half as much damage on a successful one.'
    expect(parseSpellArea(scorcher, '30 feet')).toMatchObject({
      shape: 'line',
      sizeFeet: 30,
      widthFeet: 5,
      origin: 'caster',
      save: 'DEX',
      halfOnSave: true,
    })
  })

  it('reads Emanation and Cylinder spells', () => {
    const emanation =
      'Tendrils of dark energy erupt from you. Each creature in a 10-foot Emanation makes a Strength saving throw, taking 2d6 Necrotic damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellArea(emanation, 'Self')).toMatchObject({
      shape: 'circle',
      kind: 'Emanation',
      sizeFeet: 10,
      origin: 'emanation',
      save: 'STR',
      halfOnSave: true,
    })

    const cylinder =
      'Hail hammers to the ground in a 20-foot-radius, 40-foot-high Cylinder centered on a point within range. Each creature in the Cylinder makes a Dexterity saving throw, taking 2d8 Bludgeoning damage and 4d6 Cold damage on a failed save or half as much damage on a successful one.'
    expect(parseSpellArea(cylinder, '300 feet')).toMatchObject({
      shape: 'circle',
      kind: 'Cylinder',
      sizeFeet: 20,
      origin: 'point',
      save: 'DEX',
      halfOnSave: true,
    })
  })

  it('reads a point-placed Cube without half damage', () => {
    const note =
      'You create a twisting pattern of colors in a 30-foot Cube within range. Each creature in the area must make a Wisdom saving throw.'
    expect(parseSpellArea(note, '120 feet')).toMatchObject({
      shape: 'square',
      kind: 'Cube',
      sizeFeet: 30,
      origin: 'point',
      save: 'WIS',
      halfOnSave: false,
    })
  })

  it('returns null for non-area spells', () => {
    expect(parseSpellArea('Make a ranged spell attack against the target. On a hit, the target takes 1d10 Fire damage.')).toBeNull()
    expect(parseSpellArea('Three glowing darts of magical force strike creatures you can see.')).toBeNull()
    expect(parseSpellArea('# Fireball')).toBeNull()
  })

  it('formats readable descriptions and distinguishes persistent durations', () => {
    const fireball = parseSpellArea('20-foot-radius Sphere, Dexterity saving throw')!
    const bolt = parseSpellArea('100-foot-long, 5-foot-wide Line, Dexterity saving throw')!
    expect(describeArea(fireball)).toBe('20 ft Sphere')
    expect(describeArea(bolt)).toBe('100 × 5 ft Line')
    expect(isPersistentDuration('Instantaneous')).toBe(false)
    expect(isPersistentDuration(null)).toBe(false)
    expect(isPersistentDuration('Concentration, up to 1 minute')).toBe(true)
    expect(isPersistentDuration('10 minutes')).toBe(true)
  })
})

describe('area looks and defaults', () => {
  it('picks an Atlas look from damage types and lets character assignment override it', () => {
    expect(defaultAreaLook(['fire'])).toMatchObject({ look: 'fire' })
    expect(defaultAreaLook(['cold'])).toMatchObject({ look: 'frost' })
    expect(defaultAreaLook(['thunder'])).toMatchObject({ look: 'lightning' })
    expect(defaultAreaLook(['necrotic'])).toMatchObject({ look: 'shadow' })
    expect(defaultAreaLook([])).toMatchObject({ look: 'mist' })

    const assigned = { 'spell:Fireball': { delivery: 'on-target' as const, look: 'shadow' as const, color: '#6b21a8' } }
    expect(areaEffectFor(assigned, 'Fireball', ['fire'])).toEqual({ look: 'shadow', color: '#6b21a8' })
    expect(areaEffectFor({}, 'Fireball', ['fire'])).toMatchObject({ look: 'fire' })
  })
})

describe('area geometry and token containment', () => {
  const anchor = { x: 0, y: 0 }

  it('places a point Sphere with exact pixel radius and finds tokens inside it', () => {
    const fireball = parseSpellArea('20-foot-radius Sphere, Dexterity saving throw')!
    // 20 ft = 4 cells = 560 px
    const placed = areaGeometry({ area: fireball, anchor, cursor: { x: 700, y: 0 }, casterRadius: 70, scale: SCALE })
    expect(placed).toEqual({
      shape: 'circle',
      points: [
        { x: 700, y: 0 },
        { x: 1260, y: 0 },
      ],
    })
    expect(pointInArea({ x: 700, y: 560 }, placed)).toBe(true)
    expect(pointInArea({ x: 700, y: 561 }, placed)).toBe(false)
  })

  it('anchors Thunderwave at the caster edge so the caster is outside and enemies ahead are inside', () => {
    const tw = parseSpellArea('15-foot Cube originating from you, Constitution saving throw', '15 feet')!
    // Caster radius = 70 px, 15 ft = 3 cells = 420 px, aiming east
    const placed = areaGeometry({ area: tw, anchor, cursor: { x: 500, y: 0 }, casterRadius: 70, scale: SCALE })
    expect(placed).toEqual({
      shape: 'square',
      points: [
        { x: 70, y: 0 },
        { x: 490, y: 0 },
      ],
    })
    expect(pointInArea({ x: 0, y: 0 }, placed)).toBe(false)
    expect(pointInArea({ x: 140, y: 140 }, placed)).toBe(true)
    expect(pointInArea({ x: 140, y: 280 }, placed)).toBe(false)
  })

  it('places an Emanation around the caster adding the caster footprint radius', () => {
    const aura = parseSpellArea('10-foot Emanation, Wisdom saving throw', 'Self')!
    // 10 ft = 280 px + casterRadius 70 px = 350 px
    const placed = areaGeometry({ area: aura, anchor, cursor: anchor, casterRadius: 70, scale: SCALE })
    expect(placed).toEqual({
      shape: 'circle',
      points: [
        { x: 0, y: 0 },
        { x: 350, y: 0 },
      ],
    })
  })

  it('evaluates a 5e Cone (53.1 deg: half-width = 0.5 * distance)', () => {
    const bh = parseSpellArea('15-foot Cone, Dexterity saving throw', '15 feet')!
    const placed = areaGeometry({ area: bh, anchor, cursor: { x: 400, y: 0 }, casterRadius: 70, scale: SCALE })
    // origin = (70, 0), end = (490, 0), length = 420
    expect(pointInArea({ x: 270, y: 90 }, placed)).toBe(true) // along = 200, across = 90 <= 100
    expect(pointInArea({ x: 270, y: 110 }, placed)).toBe(false) // along = 200, across = 110 > 100
    expect(pointInArea({ x: 0, y: 0 }, placed)).toBe(false) // behind apex
    expect(pointInArea({ x: 500, y: 0 }, placed)).toBe(false) // beyond tip
  })

  it('evaluates a Line with length and width', () => {
    const lb = parseSpellArea('100-foot-long, 5-foot-wide Line, Dexterity saving throw')!
    const placed = areaGeometry({ area: lb, anchor, cursor: { x: 500, y: 0 }, casterRadius: 70, scale: SCALE })
    expect(placed.width).toBe(140)
    expect(pointInArea({ x: 700, y: 70 }, placed)).toBe(true)
    expect(pointInArea({ x: 700, y: 71 }, placed)).toBe(false)
  })

  it('catches a Large token whose footprint cell overlaps the area, respects floors, and numbers duplicates', () => {
    const fireball = parseSpellArea('20-foot-radius Sphere, Dexterity saving throw')!
    const placed = areaGeometry({ area: fireball, anchor, cursor: { x: 0, y: 0 }, casterRadius: 70, scale: SCALE })
    // Radius is 560 px. Large token (size 1.5 -> 2x2) centred at (600, 0) has cells at (530, +-70) and (670, +-70).
    // hypot(530, 70) = 534.6 <= 560 -> caught!
    const tokens: Record<string, RawToken> = {
      caster: { name: 'Ilse', x: 0, y: 0, level: 'f1' },
      g1: { name: 'Goblin', instanceNumber: 1, x: 140, y: 0, level: 'f1' },
      g2: { name: 'Goblin', instanceNumber: 2, x: 280, y: 0, level: 'f1' },
      ogre: { name: 'Ogre', size: 1.5, x: 600, y: 0, level: 'f1' },
      far: { name: 'Dragon', x: 1400, y: 0, level: 'f1' },
      upstairs: { name: 'Bat', x: 140, y: 0, level: 'f2' },
      off: { name: 'Ghost', x: 140, y: 0, offMap: true, level: 'f1' },
    }

    const included = tokensInPlacedArea({
      tokens,
      floors: [{ id: 'f1' }, { id: 'f2' }],
      placed,
      scale: SCALE,
      casterId: 'caster',
      excludeCaster: false,
      floor: 'f1',
    })
    expect(included.map(t => t.label)).toEqual(['Ilse', 'Goblin 1', 'Goblin 2', 'Ogre'])

    const selfExcluded = tokensInPlacedArea({
      tokens,
      floors: [{ id: 'f1' }, { id: 'f2' }],
      placed,
      scale: SCALE,
      casterId: 'caster',
      excludeCaster: true,
      floor: 'f1',
    })
    expect(selfExcluded.map(t => t.label)).toEqual(['Goblin 1', 'Goblin 2', 'Ogre'])
  })
})

describe('an Emanation that moves with its caster (MYDND-409)', () => {
  const area = (note: string) => parseSpellArea(note, 'Self')!
  const GUARDIANS = area('Protective spirits flit around you in a 15-foot Emanation for the duration.')

  it('does where the spell lasts, and not where it is over at once', () => {
    expect(followsCaster(GUARDIANS, 'Concentration, up to 10 minutes')).toBe(true)
    expect(followsCaster(GUARDIANS, 'Instantaneous')).toBe(false)
    expect(followsCaster(GUARDIANS, null)).toBe(false)
  })

  it('does not where its note holds it in place', () => {
    expect(followsCaster(area('A 10-foot Emanation springs into existence around you and remains stationary for the duration.'), '8 hours')).toBe(false)
    expect(followsCaster(area('An immobile, shimmering barrier appears in a 10-foot Emanation around you.'), '1 minute')).toBe(false)
  })

  it('is an Emanation alone', () => {
    expect(followsCaster(area('Fog fills a 20-foot-radius Sphere centered on you.'), '1 hour')).toBe(false)
  })
})
