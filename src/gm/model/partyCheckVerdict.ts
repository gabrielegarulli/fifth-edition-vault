// The Party check's verdict bands, shared by its two verdicts: the one without
// healing (`partyCheck.ts`) and the one with it (`partyCheckHeal.ts`).

export type Verdict = 'Trivial' | 'Easy' | 'Moderate' | 'Hard' | 'Deadly'

export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x))

/**
 * The verdict for the share of the party's HP a fight costs. Both verdicts read
 * these bands, so "Hard" means the same thing with healing as without it.
 *
 * | Damage taken      | Verdict  |
 * | ----------------- | -------- |
 * | under 12 %        | Trivial  |
 * | 12 % to under 30 %  | Easy     |
 * | 30 % to under 55 %  | Moderate |
 * | 55 % to under 90 %  | Hard     |
 * | 90 % and over     | Deadly   |
 */
export const verdictFor = (fraction: number): Verdict =>
  fraction < 0.12 ? 'Trivial' : fraction < 0.3 ? 'Easy' : fraction < 0.55 ? 'Moderate' : fraction < 0.9 ? 'Hard' : 'Deadly'
