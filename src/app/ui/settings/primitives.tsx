// Shared layout primitives for the Settings page: `Section`, `SettingRow`,
// `Switch`, `Problem`, and `errorMessage`.

import type { ReactNode } from 'react'

export type SectionId = 'campaign' | 'rules' | 'ddb' | '5etools' | 'import'

export function Section({
  id,
  title,
  file,
  narrow,
  children,
}: {
  id: SectionId | (string & {})
  title: string
  /** Which file the section writes to — the board's promise, said per section. */
  file: string
  narrow: boolean
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      data-section={id}
      className={narrow ? 'bst-st-section bst-st-section--narrow' : 'bst-st-section'}
    >
      <div className="bst-st-head">
        <h2 className="bst-st-title">{title}</h2>
        <span className="bst-mono bst-st-filechip">{file}</span>
      </div>
      {children}
    </section>
  )
}

export function SettingRow({ name, description, children }: { name: string; description: ReactNode; children: ReactNode }) {
  return (
    <div className="bst-st-row">
      <span className="bst-st-row-text">
        <strong>{name}</strong>
        <span className="bst-note">{description}</span>
      </span>
      <span className="bst-st-row-control">{children}</span>
    </div>
  )
}

/** A checkbox drawn as the board's switch — still a checkbox to a test and to a screen reader. */
export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      className="bst-switch"
      onChange={e => onChange(e.target.checked)}
    />
  )
}

/**
 * A failed write, said out loud.
 *
 * `the-vault`'s rule is that a DB error is never swallowed and its context is
 * user-visible — "a phrase, not a code path". The same applies with more force
 * here: the failure is a note on the GM's own disk, and the fix is in Obsidian.
 */
export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="bst-st-problem">
      {children}
    </p>
  )
}

export const errorMessage = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))
