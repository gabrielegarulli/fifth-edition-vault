// What a cast says when its spell could not be concentrated on.

import { Notice } from 'obsidian'

/** The cast is paid for either way; only Concentration did not start (MYDND-501). */
export function noticeNoConcentration(spell: string): void {
  new Notice(`Concentration on ${spell} did not start: an Incapacitated character cannot concentrate.`)
}
