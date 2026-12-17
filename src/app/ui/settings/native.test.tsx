// The settings modal's native rows and the names it gives their controls (MYDND-357).
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { NativeRows, NativeSettingsContext, type NativeSettings } from './native'

/** A row as Obsidian's `Setting` draws it: the name beside the control, untied. */
function row(name: string, control: string): string {
  return `<div class="setting-item"><div class="setting-item-info"><div class="setting-item-name">${name}</div></div><div class="setting-item-control">${control}</div></div>`
}

function mount(html: string) {
  const native: NativeSettings = {
    sections: ['characters'],
    draw: el => {
      el.append(...new DOMParser().parseFromString(html, 'text/html').body.childNodes)
    },
  }
  return render(
    <NativeSettingsContext.Provider value={native}>
      <NativeRows section="characters" />
    </NativeSettingsContext.Provider>,
  )
}

// MYDND-357: `e2e/a11y.spec.ts` found the D&D Beyond rows' text fields and
// toggle with no name under the real app.
describe('NativeRows names the controls Obsidian leaves unnamed', () => {
  it('gives a text field, a toggle and a dropdown their row’s name', () => {
    const { getByRole } = mount(
      row('Relay URL', '<input type="text">') +
        // As Obsidian 1.13 draws a toggle: an empty <label> round the checkbox.
        row('Use the relay', '<label class="checkbox-container is-enabled" tabindex="0"><input type="checkbox" tabindex="-1"></label>') +
        row('Token folder', '<select><option>a</option></select>'),
    )
    expect(getByRole('textbox', { name: 'Relay URL' })).toBeDefined()
    expect(getByRole('checkbox', { name: 'Use the relay' })).toBeDefined()
    expect(getByRole('combobox', { name: 'Token folder' })).toBeDefined()
  })

  it('leaves a control that already has a name alone', () => {
    const { getByRole } = mount(
      row('Sign in', '<button type="button">Sign in with email</button>') +
        row('Folder', '<input type="text" aria-label="Folder path">') +
        row('Email', '<label>Address <input type="text"></label>'),
    )
    expect(getByRole('button', { name: 'Sign in with email' }).getAttribute('aria-label')).toBeNull()
    expect(getByRole('textbox', { name: 'Folder path' })).toBeDefined()
    expect(getByRole('textbox', { name: 'Address' }).getAttribute('aria-label')).toBeNull()
  })
})
