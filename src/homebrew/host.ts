// The homebrew domain's host surface (MYDND-233): the builder page, its
// provider, and the plugin's host for it. Imported by the plugin's
// `app/obsidian/hostProviders.tsx` and nothing the web build reaches (ADR 0014,
// `web/noBuilders.test.ts`). Rules: scripts/eslint-domain-order.mjs.

export { obsidianHomebrewHost, obsidianImportedNotes } from './obsidian/host'
export { HomebrewProvider } from './ui/context'
export { NoteBuilderPage } from './ui/NoteBuilderPage'
