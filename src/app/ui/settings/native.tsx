// The plugin's own settings rows, drawn into the settings modal (MYDND-357).
import { createContext, useContext, useEffect, useRef } from 'react'

/**
 * The groups of the Obsidian settings tab the modal shows, by where the
 * modal's nav puts them. `srdNotes` and `updates` exist in the SRD edition
 * only; a section the host does not list is not drawn.
 */
export type NativeSection = 'characters' | 'atlas' | 'sync' | 'folders' | 'tokens' | 'srdNotes' | 'updates'

/**
 * Draws one section of the settings tab into an element: the same rows, with
 * the same setters, Obsidian's settings tab draws (`SettingTab.ts`). So a
 * `data.json` value has one editor in two places rather than two editors,
 * which is how two would come to disagree (`state-layer.md`). `redraw` is
 * called when the rows themselves change, as after a sign-in.
 */
export interface NativeSettings {
  sections: readonly NativeSection[]
  draw(el: HTMLElement, section: NativeSection, redraw: () => void): void
}

export const NativeSettingsContext = createContext<NativeSettings | null>(null)

/** The plugin's rows for a section, or `null` where the host has none (the web build). */
export function useNativeSettings(): NativeSettings | null {
  return useContext(NativeSettingsContext)
}

/** One section's rows, drawn by the plugin into a box React leaves alone. */
export function NativeRows({ section }: { section: NativeSection }) {
  const native = useNativeSettings()
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el || !native) return
    const draw = () => {
      el.replaceChildren()
      native.draw(el, section, draw)
      nameNativeControls(el)
    }
    draw()
    return () => el.replaceChildren()
  }, [native, section])
  if (!native?.sections.includes(section)) return null
  return <div ref={box} className="settings-modal__native" />
}

const CONTROLS = 'input:not([type="hidden"]), select, textarea, button'

/**
 * Obsidian's `Setting` draws a row's name beside its control without tying the
 * two together, so a text field or a toggle has no accessible name: axe's
 * `label` under the real app (`e2e/a11y.spec.ts`). Each unnamed control in a
 * row takes the row's name. One already named (a button's text, an
 * `aria-label` the row set) is left alone.
 */
export function nameNativeControls(root: HTMLElement): void {
  for (const row of root.querySelectorAll<HTMLElement>('.setting-item')) {
    const name = row.querySelector('.setting-item-name')?.textContent?.trim()
    if (!name) continue
    for (const control of row.querySelectorAll<HTMLElement>(`.setting-item-control :is(${CONTROLS})`)) {
      if (hasName(control)) continue
      control.setAttribute('aria-label', name)
    }
  }
}

function hasName(control: HTMLElement): boolean {
  if (control.getAttribute('aria-label')?.trim() || control.getAttribute('aria-labelledby')) return true
  // A label with text. Obsidian's toggle wraps its checkbox in an empty
  // `<label class="checkbox-container">`, which names nothing.
  const labels = (control as HTMLInputElement).labels
  if (labels && [...labels].some(l => (l.textContent?.trim() ?? '') !== '')) return true
  return control.tagName === 'BUTTON' && (control.textContent?.trim() ?? '') !== ''
}
