// Challenge Rating tables and helpers for on-the-fly monster scaling (MYDND-301).
//
// Values follow the 5e CR progression table (AC, HP, Attack Bonus, Damage per
// Round, Save DC, Proficiency Bonus, XP) and 5e.tools' smoothed CON / damage
// modifier estimates across CR 0 to 30.

/** All 34 standard Challenge Ratings from 0 to 30, in ascending slider order. */
export const CR_STEPS: readonly number[] = [
  0, 0.125, 0.25, 0.5,
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
]

const CR_STEP_SET = new Set<number>(CR_STEPS)

/** True when `cr` is one of the 34 standard CRs (`0`, `1/8`, `1/4`, `1/2`, `1`–`30`). */
export function isScalableCr(cr: number | null | undefined): cr is number {
  return typeof cr === 'number' && CR_STEP_SET.has(cr)
}

/** Standard notation for a numeric CR: `0.25` → `"1/4"`, `5` → `"5"`. */
export function crToString(cr: number): string {
  if (cr === 0.125) return '1/8'
  if (cr === 0.25) return '1/4'
  if (cr === 0.5) return '1/2'
  return String(cr)
}

/** Display name for a CR-scaled monster in encounters and roll labels. */
export function scaledMonsterName(baseName: string, cr: number): string {
  return `${baseName} (CR ${crToString(cr)})`
}

/** Proficiency bonus by CR: +2 (0–4), +3 (5–8), …, +9 (29–30). */
export function crToPb(cr: number): number {
  if (cr < 5) return 2
  return Math.floor((cr - 1) / 4) + 2
}

const CR_XP: Readonly<Record<string, number>> = {
  '0': 10,
  '0.125': 25,
  '0.25': 50,
  '0.5': 100,
  '1': 200,
  '2': 450,
  '3': 700,
  '4': 1100,
  '5': 1800,
  '6': 2300,
  '7': 2900,
  '8': 3900,
  '9': 5000,
  '10': 5900,
  '11': 7200,
  '12': 8400,
  '13': 10000,
  '14': 11500,
  '15': 13000,
  '16': 15000,
  '17': 18000,
  '18': 20000,
  '19': 22000,
  '20': 25000,
  '21': 33000,
  '22': 41000,
  '23': 50000,
  '24': 62000,
  '25': 75000,
  '26': 90000,
  '27': 105000,
  '28': 120000,
  '29': 135000,
  '30': 155000,
}

/** Standard XP value for a CR, or `null` when out of table range. */
export function crToXp(cr: number | null | undefined): number | null {
  if (typeof cr !== 'number') return null
  return CR_XP[String(cr)] ?? null
}

/** Expected HP band `[min, max]` per CR. */
export const CR_HP_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  '0': [1, 6],
  '0.125': [7, 35],
  '0.25': [36, 49],
  '0.5': [50, 70],
  '1': [71, 85],
  '2': [86, 100],
  '3': [101, 115],
  '4': [116, 130],
  '5': [131, 145],
  '6': [146, 160],
  '7': [161, 175],
  '8': [176, 190],
  '9': [191, 205],
  '10': [206, 220],
  '11': [221, 235],
  '12': [236, 250],
  '13': [251, 265],
  '14': [266, 280],
  '15': [281, 295],
  '16': [296, 310],
  '17': [311, 325],
  '18': [326, 340],
  '19': [341, 355],
  '20': [356, 400],
  '21': [401, 445],
  '22': [446, 490],
  '23': [491, 535],
  '24': [536, 580],
  '25': [581, 625],
  '26': [626, 670],
  '27': [671, 715],
  '28': [716, 760],
  '29': [761, 805],
  '30': [806, 850],
}

/** Expected damage-per-round band `[min, max]` per CR. */
export const CR_DPR_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  '0': [0, 1],
  '0.125': [2, 3],
  '0.25': [4, 5],
  '0.5': [6, 8],
  '1': [9, 14],
  '2': [15, 20],
  '3': [21, 26],
  '4': [27, 32],
  '5': [33, 38],
  '6': [39, 44],
  '7': [45, 50],
  '8': [51, 56],
  '9': [57, 62],
  '10': [63, 68],
  '11': [69, 74],
  '12': [75, 80],
  '13': [81, 86],
  '14': [87, 92],
  '15': [93, 98],
  '16': [99, 104],
  '17': [105, 110],
  '18': [111, 116],
  '19': [117, 122],
  '20': [123, 140],
  '21': [141, 158],
  '22': [159, 176],
  '23': [177, 194],
  '24': [195, 212],
  '25': [213, 230],
  '26': [231, 248],
  '27': [249, 266],
  '28': [267, 284],
  '29': [285, 302],
  '30': [303, 320],
}

/** Typical CON modifier range `[min, max]` per CR. */
export const CR_CON_MOD_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  '0': [-1, 2],
  '0.125': [-1, 1],
  '0.25': [0, 2],
  '0.5': [0, 2],
  '1': [0, 2],
  '2': [0, 3],
  '3': [1, 3],
  '4': [1, 4],
  '5': [2, 4],
  '6': [2, 5],
  '7': [1, 5],
  '8': [1, 5],
  '9': [2, 5],
  '10': [2, 5],
  '11': [2, 6],
  '12': [1, 5],
  '13': [3, 6],
  '14': [3, 6],
  '15': [3, 6],
  '16': [4, 7],
  '17': [3, 7],
  '18': [1, 7],
  '19': [4, 6],
  '20': [5, 9],
  '21': [3, 8],
  '22': [4, 9],
  '23': [5, 9],
  '24': [5, 9],
  '25': [7, 9],
  '26': [7, 9],
  '27': [7, 9],
  '28': [7, 9],
  '29': [7, 9],
  '30': [10, 10],
}

/** Typical attack damage ability modifier range `[min, max]` per CR. */
export const CR_DAMAGE_MOD_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  '0': [-1, 2],
  '0.125': [0, 2],
  '0.25': [0, 3],
  '0.5': [0, 3],
  '1': [0, 3],
  '2': [1, 4],
  '3': [1, 4],
  '4': [2, 4],
  '5': [2, 5],
  '6': [2, 5],
  '7': [2, 5],
  '8': [2, 5],
  '9': [2, 6],
  '10': [3, 6],
  '11': [3, 6],
  '12': [3, 6],
  '13': [3, 7],
  '14': [3, 7],
  '15': [3, 7],
  '16': [4, 8],
  '17': [4, 8],
  '18': [4, 8],
  '19': [5, 8],
  '20': [6, 9],
  '21': [6, 9],
  '22': [6, 10],
  '23': [6, 10],
  '24': [6, 11],
  '25': [7, 11],
  '26': [7, 11],
  '27': [7, 11],
  '28': [8, 11],
  '29': [8, 11],
  '30': [9, 11],
}

/** Expected attack bonus by CR. */
export function crToIdealAtk(cr: number): number {
  if (cr <= 2) return 3
  if (cr === 3) return 4
  if (cr === 4) return 5
  if (cr <= 7) return 6
  if (cr <= 10) return 7
  if (cr <= 15) return 8
  if (cr === 16) return 9
  if (cr <= 20) return 10
  if (cr <= 23) return 11
  if (cr <= 26) return 12
  if (cr <= 29) return 13
  return 14
}

/** Expected save DC by CR. */
export function crToIdealDc(cr: number): number {
  if (cr <= 3) return 13
  if (cr === 4) return 14
  if (cr <= 7) return 15
  if (cr <= 10) return 16
  if (cr <= 12) return 17
  if (cr <= 16) return 18
  if (cr <= 20) return 19
  if (cr <= 23) return 20
  if (cr <= 26) return 21
  if (cr <= 29) return 22
  return 23
}

/** Expected AC by CR. */
export function crToIdealAc(cr: number): number {
  if (cr <= 3) return 13
  if (cr === 4) return 14
  if (cr <= 7) return 15
  if (cr <= 9) return 16
  if (cr <= 12) return 17
  if (cr <= 16) return 18
  return 19
}

export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'

export const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']

export const ABILITY_INDEX: Readonly<Record<string, number>> = {
  str: 0, strength: 0,
  dex: 1, dexterity: 1,
  con: 2, constitution: 2,
  int: 3, intelligence: 3,
  wis: 4, wisdom: 4,
  cha: 5, charisma: 5,
}

export const SKILL_TO_ABILITY: Readonly<Record<string, AbilityKey>> = {
  athletics: 'str',
  acrobatics: 'dex',
  'sleight of hand': 'dex',
  stealth: 'dex',
  arcana: 'int',
  history: 'int',
  investigation: 'int',
  nature: 'int',
  religion: 'int',
  'animal handling': 'wis',
  insight: 'wis',
  medicine: 'wis',
  perception: 'wis',
  survival: 'wis',
  deception: 'cha',
  intimidation: 'cha',
  performance: 'cha',
  persuasion: 'cha',
}
