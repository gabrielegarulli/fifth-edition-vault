// When the campaign's rules move a sheet's numbers, every character's
// frontmatter `ac` follows (MYDND-348).

/** The two campaign rules that change what a sheet projects: AC, and a Vault character's attacks. */
export interface SheetNumberRules {
  loadoutSystem?: boolean | null
  armourMasteries?: boolean | null
}

/**
 * The rules a sheet's numbers depend on, as one comparable string. Quirk costs,
 * pricing and the books in play change no number on a sheet, so changing them
 * re-syncs nothing.
 */
export function sheetRulesKey(rules: SheetNumberRules): string {
  return `loadout:${rules.loadoutSystem ? 1 : 0} armour-masteries:${rules.armourMasteries ? 1 : 0}`
}

export interface SheetRulesWatch {
  /**
   * Compare the rules with the last ones seen and, if they moved, re-sync.
   * Checks queue behind a running re-sync, so two quick flips re-sync twice in
   * order and never interleave their writes.
   */
  check(): Promise<void>
}

/**
 * Remembers the rules as they are now, and re-syncs whenever a later `check`
 * finds them different.
 *
 * Why a watch and not a call beside the switch: the switch writes the campaign
 * note, and the rules are read back off Obsidian's metadata cache, which has
 * not caught up when the write resolves. A watch fed by the cache's `changed`
 * event reads them once they have, and also catches the same rule changed by
 * hand in Properties, by a Sync pull, or by choosing another campaign.
 */
export function createSheetRulesWatch(key: () => string, resync: () => Promise<void>): SheetRulesWatch {
  let last = key()
  let queue: Promise<void> = Promise.resolve()
  return {
    check() {
      const run = queue.then(async () => {
        const now = key()
        if (now === last) return
        last = now
        await resync()
      })
      // A failed re-sync rejects its own check and never blocks the next one.
      queue = run.catch(() => {})
      return run
    },
  }
}

/**
 * Re-sync each note in turn, and carry on past one that fails: a note that
 * cannot be read is no reason to leave the rest showing the old AC. Answers
 * the paths that failed.
 */
export async function resyncEach(
  paths: readonly string[],
  syncSheet: (path: string) => Promise<void>,
  onError: (path: string, cause: unknown) => void = () => {},
): Promise<string[]> {
  const failed: string[] = []
  for (const path of paths) {
    try {
      await syncSheet(path)
    } catch (cause) {
      failed.push(path)
      onError(path, cause)
    }
  }
  return failed
}
