import type { TextComponent } from 'obsidian'

import { watchDetach } from './watchDetach'

/**
 * Saves a settings text box when its typing is finished, not on each key
 * (MYDND-460): on Enter, on leaving the box, or when the box goes with the
 * settings around it.
 *
 * A folder saved per key re-read every open pane at `c`, `ca`, `cam`, folders
 * that do not exist. The last case is not an extra: Escape in the settings
 * modal, and a press on its scrim, take the box away with no `blur`, and a
 * value typed and then lost is worse than one saved too often. The watch runs only while
 * something is unsaved, so a screen of twenty boxes observes nothing.
 *
 * Nothing typed means nothing saved, so tabbing through the boxes writes
 * nothing. `setValue` in code is not typing either: Obsidian calls `onChange`
 * for the user's input alone.
 */
export function saveWhenTyped(text: TextComponent, save: (value: string) => Promise<void>): TextComponent {
  let typed: string | null = null
  let stopWatching: (() => void) | null = null

  const finish = (): void => {
    stopWatching?.()
    stopWatching = null
    if (typed === null) return
    const value = typed
    typed = null
    void save(value)
  }

  text.onChange(value => {
    typed = value
    stopWatching ??= watchDetach(text.inputEl, finish)
  })
  text.inputEl.addEventListener('blur', finish)
  text.inputEl.addEventListener('keydown', event => {
    if (event.key === 'Enter') finish()
  })
  return text
}
