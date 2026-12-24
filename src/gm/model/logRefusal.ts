/**
 * The sentence a GM surface shows when a line did not reach the activity log.
 *
 * The log's `append` throws rather than writing over a broken day
 * (`FenceUnreadableError`, MYDND-369), and its message is already a sentence
 * meant for the UI. Every caller shows it; none swallows it (MYDND-387). The
 * Log page's note box and the shop's settle line both say it this way, so a
 * line that went missing is named by its text.
 */
export function logRefusal(text: string, error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error)
  return `Could not write "${text}" to the log: ${reason}`
}
