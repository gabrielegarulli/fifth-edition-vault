/**
 * The report code (MYDND-443): six letters and digits that name **the place in
 * the source** a failure was reported from. It is written at that place as a
 * literal, so a search of the source for it lands on the line, whatever the
 * version, the edition or the minifier. A hash of the message or of the stack
 * would do none of the three.
 *
 * To add one, make up six characters nobody uses. `src/reportCodes.test.ts`
 * refuses a taken or malformed code and offers a free one. **A code is never
 * reused or moved to another place**: old reports still name it.
 */

/** No 0, O, 1, I or L, which are misread from a screenshot; a letter and a digit at least. */
export const REPORT_CODE = /^(?=.*[2-9])(?=.*[A-Z])[2-9A-HJKMNP-Z]{6}$/

/** What went wrong, in the error's own words. */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * `message` with its report code at the end, for a notice or an alert; the
 * whole error goes to the console under the same code.
 */
export function reported(code: string, message: string, error?: unknown): string {
  console.error(`[my-dnd-vault] ${code} ${message}`, ...(error === undefined ? [] : [error]))
  return `${message}${/[.!?…]$/.test(message) ? '' : '.'} Report code ${code}.`
}
