import { describe, expect, it } from 'vitest'

import {
  SCENE_EFFECTS_KEY,
  defaultEffect,
  describeEffect,
  effectFor,
  effectKey,
  parseSceneEffect,
  sceneEffectsOf,
  withSceneEffect,
  type SceneEffect,
} from './sceneEffect'

/** A character's effects per row (MYDND-319): read, edited, defaulted. */

const FROST_BEAM: SceneEffect = { delivery: 'beam', look: 'frost', color: '#8ad1f8' }

describe('reading scene_effects', () => {
  it('reads each valid entry by its row key', () => {
    const json = { name: 'Gibbs', [SCENE_EFFECTS_KEY]: { 'spell:Fire Bolt': { delivery: 'beam', look: 'frost', color: '#8AD1F8' } } }
    expect(sceneEffectsOf(json)).toEqual({ 'spell:Fire Bolt': FROST_BEAM })
  })

  // A reader degrades: a hand-edit must not take the sheet down with it.
  it('leaves out what a hand-edit broke, and reads nothing from a non-mapping', () => {
    const json = {
      [SCENE_EFFECTS_KEY]: {
        'spell:A': { delivery: 'teleport', look: 'fire' },
        'spell:B': { delivery: 'beam', look: 'glitter' },
        'spell:C': 'fire',
        'attack:Longbow': { delivery: 'beam', look: 'radiance' },
      },
    }
    expect(Object.keys(sceneEffectsOf(json))).toEqual(['attack:Longbow'])
    expect(sceneEffectsOf({ [SCENE_EFFECTS_KEY]: ['fire'] })).toEqual({})
    expect(sceneEffectsOf(null)).toEqual({})
  })

  it("takes the look's own colour where the colour is not #rrggbb", () => {
    expect(parseSceneEffect({ delivery: 'melee', look: 'fire', color: 'red' })).toEqual({ delivery: 'melee', look: 'fire', color: '#ec7500' })
  })
})

describe('editing scene_effects', () => {
  it('sets one row and keeps every other key, broken entries included', () => {
    const json = { name: 'Gibbs', classes: [], [SCENE_EFFECTS_KEY]: { 'spell:Broken': 'x' } }
    const next = withSceneEffect(json, 'spell:Fire Bolt', FROST_BEAM)
    expect(next).toEqual({
      name: 'Gibbs',
      classes: [],
      [SCENE_EFFECTS_KEY]: { 'spell:Broken': 'x', 'spell:Fire Bolt': FROST_BEAM },
    })
    expect(json[SCENE_EFFECTS_KEY]).toEqual({ 'spell:Broken': 'x' })
  })

  it('clears a row, and the whole key when it was the last', () => {
    const json = withSceneEffect({ name: 'Gibbs' }, 'attack:Longbow', FROST_BEAM)
    expect(withSceneEffect(json, 'attack:Longbow', null)).toEqual({ name: 'Gibbs' })
  })
})

describe('what a row plays', () => {
  it("is the row's assignment first", () => {
    expect(effectFor({ [effectKey('spell', 'Fire Bolt')]: FROST_BEAM }, 'spell', 'Fire Bolt')).toEqual(FROST_BEAM)
  })

  it("falls back to the nine bolts' look for a spell, and to nothing for an attack", () => {
    expect(effectFor({}, 'spell', 'Fire Bolt')).toEqual({ delivery: 'beam', look: 'fire', color: '#ec7500' })
    expect(effectFor({}, 'spell', 'Chill Touch')).toBeNull()
    expect(defaultEffect('attack', 'Fire Bolt')).toBeNull()
  })

  // Per character: one player's Fire Bolt is not another's.
  it('keys by kind and name, so a spell and a weapon of one name differ', () => {
    expect(effectKey('spell', ' Fire Bolt ')).toBe('spell:Fire Bolt')
    expect(effectFor({ 'attack:Fire Bolt': FROST_BEAM }, 'spell', 'Fire Bolt')?.look).toBe('fire')
  })

  it('says what it is', () => {
    expect(describeEffect(FROST_BEAM)).toBe('Frost, projectile or beam')
    expect(describeEffect(null)).toBe('No effect')
  })
})

describe('a clip on an effect (MYDND-325)', () => {
  const CLIP = 'JB2A_DnD5e/Library/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm'

  it('reads a video path, as a vault path', () => {
    expect(parseSceneEffect({ delivery: 'beam', look: 'fire', clip: `/${CLIP.split('/').join(String.fromCharCode(92))}` })).toEqual({
      delivery: 'beam',
      look: 'fire',
      color: '#ec7500',
      clip: CLIP,
    })
  })

  // A hand-edit that names a picture loses the clip, not the effect: the look still plays.
  it('drops a clip that is no video, and keeps the rest', () => {
    expect(parseSceneEffect({ delivery: 'beam', look: 'fire', clip: 'thumb.webp' })).toEqual({
      delivery: 'beam',
      look: 'fire',
      color: '#ec7500',
    })
    expect(parseSceneEffect({ delivery: 'beam', look: 'fire', clip: 7 })).not.toHaveProperty('clip')
  })

  it('writes the clip with the rest, and nothing for an effect without one', () => {
    const withClip = withSceneEffect({}, 'spell:Fireball', { delivery: 'on-target', look: 'fire', color: '#ec7500', clip: CLIP })
    expect(withClip).toEqual({
      scene_effects: { 'spell:Fireball': { delivery: 'on-target', look: 'fire', color: '#ec7500', clip: CLIP } },
    })
    expect(withSceneEffect(withClip, 'spell:Fireball', FROST_BEAM)).toEqual({
      scene_effects: { 'spell:Fireball': { delivery: 'beam', look: 'frost', color: '#8ad1f8' } },
    })
  })

  it('names the clip in what it says', () => {
    expect(describeEffect({ ...FROST_BEAM, clip: CLIP })).toBe(
      'Frost, projectile or beam, clip FireballExplosion 01 Orange 800x800',
    )
  })
})
