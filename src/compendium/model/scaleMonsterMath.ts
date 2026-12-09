// Pure dice, HP, and ability-score solvers for `scaleMonster.ts` (MYDND-301).
//
// Holds the ratio/interpolation arithmetic, dice-expression solver, hit-dice
// solver, and weapon-ability heuristic so `scaleMonster.ts` stays focused on
// the six-stage statblock pipeline.

import { ABILITY_INDEX, ABILITY_KEYS, CR_CON_MOD_RANGES, type AbilityKey } from './scaleMonsterTables'

const DICE_LADDER = [4, 6, 8, 10, 12, 20] as const

const WEP_THROWN_FINESSE = ['dagger', 'dart']
const WEP_FINESSE = ['dagger', 'dart', 'rapier', 'scimitar', 'shortsword', 'whip']
const WEP_THROWN = ['handaxe', 'javelin', 'light hammer', 'spear', 'trident', 'net']

export const rangeMean = (r: readonly [number, number]): number => (r[0] + r[1]) / 2

export function scaledToRatio(inVal: number, inTotal: number, outTotal: number): number {
  if (inTotal === 0) return Math.round(outTotal)
  return Math.round(inVal * (outTotal / inTotal))
}

export function interpAndTranslate(
  x: number,
  lh: readonly [number, number],
  mi: readonly [number, number],
): number {
  const offset = 0.1
  const l = lh[0] - offset
  const h = lh[1] + offset
  const m = mi[0] - offset
  const i = mi[1] + offset
  const delta = (x - l) / (h - l)
  return Math.round(delta * (i - m) + m)
}

export function calcNewAbility(origScore: number, modifier: number): number {
  const out = Math.max(1, (modifier + 5) * 2 + (origScore % 2))
  return out === 31 ? 30 : out
}

export function parsePlainInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  if (typeof v !== 'string') return null
  const m = /^\s*(\d+)\s*$/.exec(v)
  return m ? Number(m[1]) : null
}

export function parseSignedInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  if (typeof v !== 'string') return null
  const m = /^\s*([+-]?\s*\d+)/.exec(v)
  if (!m) return null
  const n = Number(m[1].replace(/\s+/g, ''))
  return Number.isFinite(n) ? n : null
}

export function getEnchantmentBonus(name: string | undefined): number {
  if (!name) return 0
  const m = /\+(\d+)/.exec(name)
  return m ? Number(m[1]) : 0
}

export function formatDiceExpr(numDice: number, faces: number, mod: number): string {
  const dicePart = faces === 1 ? String(Math.max(1, numDice)) : `${numDice}d${faces}`
  if (mod === 0) return dicePart
  return `${dicePart} ${mod > 0 ? '+' : '-'} ${Math.abs(mod)}`
}

export function diceExprAverage(numDice: number, faces: number, mod: number): number {
  const diceAvg = faces === 1 ? Math.max(1, numDice) : numDice * ((faces + 1) / 2)
  return diceAvg + mod
}

function nextDiceFaces(faces: number): number | null {
  const idx = DICE_LADDER.indexOf(faces as (typeof DICE_LADDER)[number])
  if (idx === -1 || idx + 1 >= DICE_LADDER.length) return null
  return DICE_LADDER[idx + 1]
}

function prevDiceFaces(faces: number): number | null {
  if (faces === 4) return 1
  const idx = DICE_LADDER.indexOf(faces as (typeof DICE_LADDER)[number])
  if (idx <= 0) return null
  return DICE_LADDER[idx - 1]
}

export function parseSimpleDice(raw: string): { numDice: number; faces: number; mod: number; hasMod: boolean } | null {
  const compact = raw.replace(/\s+/g, '')
  const m = /^(\d+)d(\d+)(?:([+-])(\d+))?$/i.exec(compact)
  if (!m) return null
  const numDice = Number(m[1])
  const faces = Number(m[2])
  if (numDice <= 0 || faces <= 0) return null
  const hasMod = m[3] != null && m[4] != null
  const mod = hasMod ? (m[3] === '-' ? -Number(m[4]) : Number(m[4])) : 0
  return { numDice, faces, mod, hasMod }
}

export function getAbilBeingScaled(opts: {
  strMod: number
  dexMod: number
  modFromAbil: number | null
  name: string | undefined
  content: string
}): 'str' | 'dex' | null {
  const { strMod, dexMod, modFromAbil, name, content } = opts
  if (name == null || modFromAbil == null) return null

  const lower = content.toLowerCase()
  if (/\*(?:melee|ranged) spell attack/i.test(lower)) return null

  if (strMod === dexMod && strMod === modFromAbil) {
    const isMeleeOrRanged =
      /\*melee attack roll or ranged attack roll:\*/i.test(lower) ||
      /\*melee or ranged(?: weapon)? attack/i.test(lower)
    const isMelee = !isMeleeOrRanged && /\*melee(?: weapon)? attack/i.test(lower)
    const isRanged = !isMeleeOrRanged && /\*ranged(?: weapon)? attack/i.test(lower)
    const targetText = `${name.toLowerCase()} ${lower}`

    if (isMeleeOrRanged) {
      if (WEP_THROWN_FINESSE.some(w => targetText.includes(w))) return 'dex'
      if (WEP_FINESSE.some(w => targetText.includes(w))) return 'dex'
      if (WEP_THROWN.some(w => targetText.includes(w))) return 'str'
      return null
    }
    if (isMelee) {
      return WEP_FINESSE.some(w => targetText.includes(w)) ? 'dex' : 'str'
    }
    if (isRanged) {
      return WEP_THROWN.some(w => targetText.includes(w)) ? 'str' : 'dex'
    }
    return null
  }

  if (strMod === modFromAbil) return 'str'
  if (dexMod === modFromAbil) return 'dex'
  return null
}

export function detectCastingAbility(desc: string): AbilityKey | null {
  const m = /using\s+(Intelligence|Wisdom|Charisma)\s+as\s+the\s+spellcasting\s+ability/i.exec(desc)
  if (!m) return null
  const idx = ABILITY_INDEX[m[1].toLowerCase()]
  return idx != null ? ABILITY_KEYS[idx] : null
}

export function scaleDprVal(dprIn: number, crIn: number, dprTargetIn: number, dprTargetOut: number): number {
  const capped = crIn === 0 ? Math.min(dprIn, 0.63) : dprIn
  return scaledToRatio(capped, dprTargetIn, dprTargetOut)
}

export interface DiceScaleResult {
  numDiceOut: number
  facesOut: number
  modOut: number
}

export function solveDamageDice(opts: {
  numDice: number
  faces: number
  modOut: number
  dprAdjusted: number
  targetRange: readonly [number, number]
  allowModAdjust: boolean
}): DiceScaleResult {
  const { numDice, faces, dprAdjusted, targetRange, allowModAdjust } = opts
  const [minDpr, maxDpr] = targetRange
  const inRange = (v: number): boolean => v >= minDpr && v <= maxDpr

  let curNum = numDice
  let curFaces = faces
  let curMod = opts.modOut

  let best: DiceScaleResult = { numDiceOut: curNum, facesOut: curFaces, modOut: curMod }
  let bestDist = Math.abs(diceExprAverage(curNum, curFaces, curMod) - dprAdjusted)

  const record = (n: number, f: number, m: number): void => {
    const dist = Math.abs(diceExprAverage(n, f, m) - dprAdjusted)
    if (dist < bestDist) {
      bestDist = dist
      best = { numDiceOut: n, facesOut: f, modOut: m }
    }
  }

  const tryAdjustNumDice = (testFaces: number): number | null => {
    let n = numDice
    let avg = diceExprAverage(n, testFaces, curMod)
    const step = dprAdjusted < avg ? -1 : 1
    const dieAvg = testFaces === 1 ? 1 : (testFaces + 1) / 2
    while ((step === 1 || n > 1) && (step === 1 ? avg <= maxDpr : avg >= minDpr)) {
      n += step
      avg += step * dieAvg
      record(n, testFaces, curMod)
      if (inRange(diceExprAverage(n, testFaces, curMod))) return n
    }
    return null
  }

  const tryAdjustFaces = (): { n: number; f: number } | null => {
    if (faces === 1 || faces === 20) return null
    const baseAvg = diceExprAverage(curNum, faces, curMod)
    const dirs: readonly (1 | -1)[] = dprAdjusted < baseAvg ? [-1, 1] : [1, -1]
    for (const dir of dirs) {
      let f: number | null = faces
      while (dir === 1 ? f < 20 : f > 1) {
        f = dir === 1 ? nextDiceFaces(f) : prevDiceFaces(f)
        if (f === null) break
        record(curNum, f, curMod)
        if (inRange(diceExprAverage(curNum, f, curMod))) return { n: curNum, f }
        const matchedN = tryAdjustNumDice(f)
        if (matchedN !== null) return { n: matchedN, f }
      }
    }
    return null
  }

  const baseMod = opts.modOut
  for (let attempt = 0; attempt < 100; attempt++) {
    record(curNum, curFaces, curMod)
    if (inRange(diceExprAverage(curNum, curFaces, curMod))) {
      return { numDiceOut: curNum, facesOut: curFaces, modOut: curMod }
    }
    const matchedN = tryAdjustNumDice(curFaces)
    if (matchedN !== null) {
      curNum = matchedN
      continue
    }
    const matchedF = tryAdjustFaces()
    if (matchedF !== null) {
      curNum = matchedF.n
      curFaces = matchedF.f
      continue
    }
    if (!allowModAdjust) break
    const sign = attempt % 2 === 0 ? 1 : -1
    const step = Math.floor(attempt / 2) + 1
    const nextMod = baseMod + sign * step
    if (nextMod >= -5) curMod = nextMod
  }

  return best
}

export function solveHpDice(opts: {
  numHd: number
  hdFaces: number
  modPerHd: number
  crIn: number
  crOut: number
  targetHpOut: number
  targetRange: readonly [number, number]
}): { numHdOut: number; hpModOut: number } | null {
  const { numHd, hdFaces, modPerHd, crIn, crOut, targetHpOut, targetRange } = opts
  const hdAvg = (hdFaces + 1) / 2
  const conIn = CR_CON_MOD_RANGES[String(crIn)]
  const conOut = CR_CON_MOD_RANGES[String(crOut)]
  const hpModTarget =
    conOut[0] === conOut[1] ? conOut[0] : interpAndTranslate(modPerHd, conIn, conOut)

  const avgOf = (n: number, m: number): number => n * (hdAvg + m)
  const inRange = (v: number): boolean => v >= targetRange[0] && v <= targetRange[1]

  const numHdOut = numHd
  let hpModOut = hpModTarget
  let best: { numHdOut: number; hpModOut: number } | null = null
  let bestDist = Infinity

  const record = (n: number, m: number): void => {
    const a = avgOf(n, m)
    if (a < 1) return
    const d = Math.abs(a - targetHpOut)
    if (d < bestDist) {
      bestDist = d
      best = { numHdOut: n, hpModOut: m }
    }
  }

  for (let iter = 0; iter < 100; iter++) {
    const curAvg = avgOf(numHdOut, hpModOut)
    record(numHdOut, hpModOut)
    if (inRange(curAvg)) return { numHdOut, hpModOut }

    const perDie = hdAvg + hpModOut
    if (perDie > 0) {
      let n = numHdOut
      if (curAvg > targetRange[1]) {
        while (n > 1) {
          n -= 1
          record(n, hpModOut)
          if (inRange(avgOf(n, hpModOut))) return { numHdOut: n, hpModOut }
          if (avgOf(n, hpModOut) < targetRange[0]) break
        }
      } else {
        while (avgOf(n, hpModOut) < targetRange[0]) {
          n += 1
          record(n, hpModOut)
          if (inRange(avgOf(n, hpModOut))) return { numHdOut: n, hpModOut }
          if (n > 500) break
        }
      }
    }

    const sign = iter % 2 === 0 ? 1 : -1
    const nextMod = hpModTarget + Math.ceil((iter + 1) / 2) * sign
    if (nextMod >= -5 && hdAvg + nextMod > 0) hpModOut = nextMod
  }

  return best
}

export function pickMostFrequent(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let bestVal = values[0]
  let bestCount = 0
  for (const [val, count] of counts) {
    if (count > bestCount) {
      bestCount = count
      bestVal = val
    }
  }
  return bestVal
}
