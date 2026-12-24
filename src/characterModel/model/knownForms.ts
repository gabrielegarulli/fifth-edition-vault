// A Druid's known forms: which Beasts it has learned, in its own choices.

import type { VaultCharacterJson } from './vaultCharacter/fence'

/**
 * The ` ```vault-character ` key a Druid's known forms are kept under
 * (MYDND-408): the Beasts it has learned for Wild Shape, by their notes.
 *
 * In the character's choices and not its vitals, because learning a form is one:
 * it stays until a Long Rest changes it. D&D Beyond has nowhere to say it, so a
 * Re-convert keeps it (`reconvert.ts`).
 */
export const KNOWN_FORMS_KEY = 'known_forms'

/** A Beast form the Druid knows, by its bestiary note. */
export interface KnownForm {
  id: string
  name: string
}

const formOf = (entry: unknown): KnownForm | null => {
  const { id, name } = (entry ?? {}) as { id?: unknown; name?: unknown }
  if (typeof id !== 'string' || !id) return null
  return { id, name: typeof name === 'string' && name ? name : id }
}

/** The forms the character knows, each once. An entry nothing can read is skipped. */
export function knownFormsOf(json: VaultCharacterJson | null | undefined): KnownForm[] {
  const held = json?.[KNOWN_FORMS_KEY]
  const forms = new Map<string, KnownForm>()
  for (const entry of Array.isArray(held) ? (held as unknown[]) : []) {
    const form = formOf(entry)
    if (form && !forms.has(form.id)) forms.set(form.id, form)
  }
  return [...forms.values()]
}

/**
 * The choices with one form learned, or forgotten. Pure.
 *
 * Worked out from the note's own list, inside the write, so two quick clicks
 * keep both. An entry nothing can read is left as the player wrote it, and a
 * key holding something other than a list is refused (ADR 0003: a writer
 * refuses): writing over it would lose what could still be repaired by hand.
 */
export function withKnownForm(json: VaultCharacterJson, form: KnownForm, known: boolean): VaultCharacterJson {
  const held = json[KNOWN_FORMS_KEY]
  if (held !== undefined && held !== null && !Array.isArray(held)) {
    throw new Error(`\`${KNOWN_FORMS_KEY}\` in the vault-character block is not a list, so nothing was changed.`)
  }
  const others = ((held ?? []) as unknown[]).filter(entry => formOf(entry)?.id !== form.id)
  return { ...json, [KNOWN_FORMS_KEY]: known ? [...others, { id: form.id, name: form.name }] : others }
}
