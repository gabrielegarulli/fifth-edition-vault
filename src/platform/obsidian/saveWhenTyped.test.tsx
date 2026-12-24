// When a settings text box saves (MYDND-460). A `ui` suite for the DOM: the
// real blur, and the real removal, are the app's (`e2e/settingTab.spec.ts`).
import type { TextComponent } from 'obsidian'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { saveWhenTyped } from './saveWhenTyped'

function box() {
  const inputEl = document.createElement('input')
  document.body.append(inputEl)
  const text = {
    inputEl,
    onChange: (heard: (value: string) => unknown) => inputEl.addEventListener('input', () => heard(inputEl.value)),
  }
  const save = vi.fn(() => Promise.resolve())
  saveWhenTyped(text as unknown as TextComponent, save)
  const type = (value: string) => {
    inputEl.value = value
    inputEl.dispatchEvent(new Event('input'))
  }
  return { inputEl, save, type }
}

afterEach(() => document.body.replaceChildren())

describe('saveWhenTyped', () => {
  it('saves the last value once, on leaving the box', () => {
    const { inputEl, save, type } = box()
    for (const value of ['c', 'ca', 'cam']) type(value)
    expect(save).not.toHaveBeenCalled()
    inputEl.dispatchEvent(new Event('blur'))
    inputEl.dispatchEvent(new Event('blur'))
    expect(save.mock.calls).toEqual([['cam']])
  })

  it('saves on Enter, and on no other key', () => {
    const { inputEl, save, type } = box()
    type('cam')
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(save).not.toHaveBeenCalled()
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(save.mock.calls).toEqual([['cam']])
    inputEl.dispatchEvent(new Event('blur'))
    expect(save.mock.calls).toEqual([['cam']])
  })

  it('saves what is typed when the box is taken away with no blur', async () => {
    const { inputEl, save, type } = box()
    type('cam')
    inputEl.remove()
    await vi.waitFor(() => expect(save.mock.calls).toEqual([['cam']]))
  })

  it('saves an emptied box, which is how a folder goes back to its default', () => {
    const { inputEl, save, type } = box()
    type('')
    inputEl.dispatchEvent(new Event('blur'))
    expect(save.mock.calls).toEqual([['']])
  })

  it('saves nothing when nothing was typed', () => {
    const { inputEl, save } = box()
    inputEl.dispatchEvent(new Event('blur'))
    expect(save).not.toHaveBeenCalled()
  })
})
