import { describe, expect, it } from 'vitest'

import { tokenDiameter } from './beam'
import {
  CLIP_FALLBACK_MS,
  CLIP_MAX_MS,
  RANGED_MARGIN_PX,
  atlasPlaysClips,
  clipBetween,
  clipEntries,
  clipGroups,
  clipName,
  clipOnArea,
  clipOnTarget,
  clipShownMs,
  clipTokenSize,
  isClipPath,
  rangedClipOf,
  rangedVariant,
  searchClips,
} from './clip'

const LIB = 'JB2A_DnD5e/Library'

/** Paths as the lore vault spells them (MYDND-325's survey of JB2A_DnD5e/Library). */
const PATHS = [
  `${LIB}/3rd_Level/Fireball/FireballBeam_01_Orange_05ft_600x400.webm`,
  `${LIB}/3rd_Level/Fireball/FireballBeam_01_Orange_90ft_4000x400.webm`,
  `${LIB}/3rd_Level/Fireball/FireballBeam_01_Orange_Thumb.webp`,
  `${LIB}/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm`,
  `${LIB}/3rd_Level/Fireball/FireballExplosion_01_Orange_Thumb.webp`,
  `${LIB}/Generic/Impact/Impact_01_Regular_Blue_400x400.webm`,
  `${LIB}/Cantrip/Fire_Bolt/FireBolt_01_Regular_Orange_30ft_1600x400.webm`,
  `${LIB}/Cantrip/Fire_Bolt/README.md`,
  'Elsewhere/NotTheLibrary.webm',
]

describe('the clip library (MYDND-325)', () => {
  const entries = clipEntries(LIB, PATHS)

  it('lists every video under the library, and nothing else', () => {
    expect(entries.map(e => e.name)).toEqual([
      'FireballBeam 01 Orange 05ft 600x400',
      'FireballBeam 01 Orange 90ft 4000x400',
      'FireballExplosion 01 Orange 800x800',
      'FireBolt 01 Regular Orange 30ft 1600x400',
      'Impact 01 Regular Blue 400x400',
    ])
  })

  it('gives each clip the longest still its name starts with, in its own folder', () => {
    const still = (name: string) => entries.find(e => e.name.startsWith(name))?.thumb
    // `FireballBeam_01_Orange_Thumb` also prefixes nothing of the explosion's: the explosion has its own.
    expect(still('FireballBeam 01 Orange 05ft')).toBe(`${LIB}/3rd_Level/Fireball/FireballBeam_01_Orange_Thumb.webp`)
    expect(still('FireballBeam 01 Orange 90ft')).toBe(`${LIB}/3rd_Level/Fireball/FireballBeam_01_Orange_Thumb.webp`)
    expect(still('FireballExplosion')).toBe(`${LIB}/3rd_Level/Fireball/FireballExplosion_01_Orange_Thumb.webp`)
    expect(still('Impact')).toBeNull()
  })

  it('groups by the first folder, and keeps the folder under the library', () => {
    expect(clipGroups(entries)).toEqual(['3rd_Level', 'Cantrip', 'Generic'])
    expect(entries.find(e => e.name.startsWith('Impact'))).toMatchObject({ group: 'Generic', folder: 'Generic/Impact' })
  })

  it('reads a library named with a trailing slash or backslashes the same', () => {
    expect(clipEntries('JB2A_DnD5e\\Library/', PATHS)).toEqual(entries)
  })

  it('finds by every word, in the folder or the name, any case', () => {
    expect(searchClips(entries, 'fire EXPLOSION').map(e => e.name)).toEqual(['FireballExplosion 01 Orange 800x800'])
    expect(searchClips(entries, 'fire_bolt').map(e => e.name)).toEqual(['FireBolt 01 Regular Orange 30ft 1600x400'])
    expect(searchClips(entries, 'fire', 'Cantrip')).toHaveLength(1)
    expect(searchClips(entries, '')).toHaveLength(entries.length)
    expect(searchClips(entries, 'fire frost')).toEqual([])
  })

  it('takes Atlas’ video formats as clips', () => {
    expect(['a.webm', 'a.MP4', 'a.m4v'].map(isClipPath)).toEqual([true, true, true])
    expect(['a.webp', 'a.gif', 'webm'].map(isClipPath)).toEqual([false, false, false])
    expect(clipName('x/Shield_01_Regular_Blue_Loop_400x400.webm')).toBe('Shield 01 Regular Blue Loop 400x400')
  })
})

describe('which Atlas plays a clip', () => {
  it('is 0.22.0 or later, betas of 0.22 included', () => {
    expect(atlasPlaysClips('0.22.0')).toBe(true)
    expect(atlasPlaysClips('0.22.2-beta.0')).toBe(true)
    expect(atlasPlaysClips('1.0.0')).toBe(true)
  })

  // The lore vault ran 0.21.4-beta.0 when this was written: a picture, not a video.
  it('is not 0.21.4, nor anything unreadable', () => {
    expect(atlasPlaysClips('0.21.4-beta.0')).toBe(false)
    expect(atlasPlaysClips('0.9.0')).toBe(false)
    expect(atlasPlaysClips(undefined)).toBe(false)
    expect(atlasPlaysClips('latest')).toBe(false)
  })
})

describe('how long a clip stays', () => {
  it('is its own length, within bounds', () => {
    expect(clipShownMs(1.25)).toBe(1250)
    expect(clipShownMs(60)).toBe(CLIP_MAX_MS)
    expect(clipShownMs(0.01)).toBe(300)
  })

  it('is the fallback where its length could not be read', () => {
    expect(clipShownMs(null)).toBe(CLIP_FALLBACK_MS)
    expect(clipShownMs(Number.NaN)).toBe(CLIP_FALLBACK_MS)
    expect(clipShownMs(0)).toBe(CLIP_FALLBACK_MS)
  })
})

describe('where a clip goes and how large', () => {
  const scale = { cell: 70, feetPerCell: 5 }

  // Atlas draws ringless art to its ring's edge: (cell − 2s)(2n − 1) + 2s, s = 4 at 70px.
  it('sizes the token so its ringless art is the width asked for', () => {
    expect(clipTokenSize(70, 70)).toBe(1)
    expect(clipTokenSize(4 + 62 * 3 + 4, 70)).toBe(2)
    expect(clipTokenSize(10, 70)).toBe(0.75)
  })

  it('inverts tokenDiameter across Atlas sizes 0.75 to 4 (MYDND-327)', () => {
    for (const cell of [70, 140]) {
      for (const size of [0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4]) {
        expect(clipTokenSize(tokenDiameter(size, cell), cell), `size ${size} @ ${cell}`).toBe(size)
      }
      // Small (0.875) rounds to clipTokenSize's 0.01 precision.
      expect(clipTokenSize(tokenDiameter(0.875, cell), cell)).toBe(0.88)
    }
  })

  it('lands on the target, turned along the blow, one and a half footprints across', () => {
    const placed = clipOnTarget({ from: { x: 0, y: 0 }, at: { x: 0, y: 350 }, radius: 70, scale })
    expect(placed).toMatchObject({ x: 0, y: 350, rotation: 90 })
    expect(placed.size).toBe(clipTokenSize(210, 70))
  })

  it('is never under a square, for a Tiny target', () => {
    expect(clipOnTarget({ from: { x: 0, y: 0 }, at: { x: -70, y: 0 }, radius: 10, scale })).toMatchObject({
      size: 1,
      rotation: 180,
    })
  })

  it('fills a circle from its centre, and a line along its length from its middle', () => {
    const circle = clipOnArea({ shape: 'circle', points: [{ x: 100, y: 100 }, { x: 380, y: 100 }] }, scale)
    expect(circle).toEqual({ x: 100, y: 100, size: clipTokenSize(560, 70), rotation: 0 })
    const line = clipOnArea({ shape: 'line', points: [{ x: 0, y: 0 }, { x: 0, y: -700 }], width: 70 }, scale)
    expect(line).toEqual({ x: 0, y: -350, size: clipTokenSize(700, 70), rotation: 270 })
  })
})

describe('a ranged clip flies from caster to target (MYDND-328)', () => {
  const scale = { cell: 70, feetPerCell: 5 }
  const DIR = `${LIB}/Cantrip/Eldritch_Blast`
  const blast = (variant: string) => `${DIR}/EldritchBlast_01_Regular_Purple_${variant}.webm`
  const FIVE = [blast('05ft_600x400'), blast('15ft_1000x400'), blast('30ft_1600x400'), blast('60ft_2800x400'), blast('90ft_4000x400')]

  it('reads its distance and frame off its name, and nothing off a burst', () => {
    expect(rangedClipOf(blast('30ft_1600x400'))).toEqual({ feet: 30, width: 1600, height: 400 })
    expect(rangedClipOf(`${LIB}/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm`)).toBeNull()
    expect(rangedClipOf(`${LIB}/Generic/Impact/Impact_01_Regular_Blue_400x400.webm`)).toBeNull()
    // No room for the bolt between JB2A's margins: not a frame it can be.
    expect(rangedClipOf(`${DIR}/Odd_05ft_300x400.webm`)).toBeNull()
  })

  it('picks the variant nearest the shot, whichever one the row stores', () => {
    expect(rangedVariant(blast('05ft_600x400'), FIVE, 23)).toBe(blast('30ft_1600x400'))
    expect(rangedVariant(blast('90ft_4000x400'), FIVE, 17)).toBe(blast('15ft_1000x400'))
    expect(rangedVariant(blast('30ft_1600x400'), FIVE, 120)).toBe(blast('90ft_4000x400'))
    // Halfway between 15 and 30: the longer.
    expect(rangedVariant(blast('05ft_600x400'), FIVE, 22.5)).toBe(blast('30ft_1600x400'))
  })

  it('takes no sibling of another colour, extension or folder', () => {
    const others = [
      `${DIR}/EldritchBlast_01_Regular_Green_30ft_1600x400.webm`,
      blast('30ft_1600x400').replace('.webm', '.mp4'),
      `${LIB}/Elsewhere/EldritchBlast_01_Regular_Purple_30ft_1600x400.webm`,
    ]
    expect(rangedVariant(blast('05ft_600x400'), others, 30)).toBe(blast('05ft_600x400'))
    expect(rangedVariant(`${DIR}/Impact_400x400.webm`, FIVE, 30)).toBe(`${DIR}/Impact_400x400.webm`)
  })

  it('puts the bolt’s start on the caster and its end on the target', () => {
    const clip = { feet: 30, width: 1600, height: 400 }
    // 420 px apart: the 1200 px between the margins becomes 420, so the frame is 560 across.
    const placed = clipBetween({ from: { x: 0, y: 0 }, to: { x: 0, y: 420 }, clip, scale })
    expect(placed).toEqual({ x: 0, y: 210, size: clipTokenSize(560, 70), rotation: 90 })
    const scaleBack = 420 / (clip.width - 2 * RANGED_MARGIN_PX)
    expect(RANGED_MARGIN_PX * scaleBack).toBe(70)
  })
})

