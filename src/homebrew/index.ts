// The homebrew domain's pure surface (MYDND-233): what other domains import
// from model/ and store/, the builder settings and the imported notes' write.
// The builders' own model is reached only from inside the domain (MYDND-385).
// Nothing here reaches React or obsidian. Rules:
// scripts/eslint-domain-order.mjs; the decision is docs/adr/0014.

export {
  BUILDER_KINDS,
  BUILDER_LABEL,
  type BuilderDefaults,
  type BuilderKind,
  type BuilderSettings,
  mergeBuilderSettings,
} from './model/kinds'
export { createImportedNotes } from './store/imported'
